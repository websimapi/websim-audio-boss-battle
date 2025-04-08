// --- Game Loop ---
export function gameLoop(timestamp) {
    if (!state.gameRunning) return; // Stop loop if game isn't running

    state.animationFrameId = requestAnimationFrame(gameLoop); // Continue the loop

    // --- Time Calculation ---
    const currentTime = performance.now();
    const deltaTime = (state.lastFrameTime > 0) ? Math.min((currentTime - state.lastFrameTime) / 1000, 0.1) : 0.016; // Cap delta time
    state.lastFrameTime = currentTime;
    state.elapsedTime = (state.startTime > 0) ? (currentTime - state.startTime) / 1000 : 0;

    // --- Difficulty Calculation ---
    const effectiveElapsedTime = state.elapsedTime * state.settings.baseDifficulty;
    const timeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / CONFIG.MAX_DIFFICULTY_TIME, CONFIG.DIFFICULTY_POWER_SCALE));
    state.difficultyFactor = timeDifficulty * (1 + (state.settings.baseDifficulty -1)*0.5) ; // Example combination
    state.difficultyFactor = Math.max(0, Math.min(2.0, state.difficultyFactor)); // Clamp difficulty factor (e.g., 0 to 2.0)

    // --- Audio Analysis ---
    const audioDataRaw = AUDIO.getAudioIntensity(state.analyser, state.dataArray, state.audioContext);
    const smoothingFactor = Math.min(1.0, deltaTime * 15); // Smoothing factor based on deltaTime
    state.audioData.smoothedIntensity = THREE.MathUtils.lerp(state.audioData.smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
    state.audioData.smoothedBass = THREE.MathUtils.lerp(state.audioData.smoothedBass, audioDataRaw.bass, smoothingFactor);
    state.audioData.smoothedTreble = THREE.MathUtils.lerp(state.audioData.smoothedTreble, audioDataRaw.treble, smoothingFactor);
    state.audioData.smoothedLowMid = THREE.MathUtils.lerp(state.audioData.smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
    state.audioData.smoothedHighMid = THREE.MathUtils.lerp(state.audioData.smoothedHighMid, audioDataRaw.highMid, smoothingFactor);
    state.audioData.average = audioDataRaw.average;
    state.audioData.bass = audioDataRaw.bass;
    state.audioData.lowMid = audioDataRaw.lowMid;
    state.audioData.highMid = audioDataRaw.highMid;
    state.audioData.treble = audioDataRaw.treble;
    state.audioData.overallIntensity = audioDataRaw.overallIntensity;

    // --- Game Logic Updates ---
    // Player position update (handles replay mode internally)
    PLAYER.updatePlayer(deltaTime, state.player, state.camera, state.renderer, state.mouseTargetWorldPosition);
    BOSS.updateBoss(deltaTime, state.elapsedTime, state.boss, state.camera, state.renderer, state.bossLight);
    BULLET.updateBullets(deltaTime, state.elapsedTime);

    // --- Replay Data Handling ---
    if (state.replayMode) {
        // Find the correct segment in replay data based on elapsed time
        if (state.replayData && state.replayData.length > 0) {
             // Ensure replayIndex is valid before starting the loop
             if (state.replayIndex < 0 || state.replayIndex >= state.replayData.length - 1) {
                 state.replayIndex = 0;
             }
             // Advance replay index
            while (state.replayIndex < state.replayData.length - 2 && state.elapsedTime >= state.replayData[state.replayIndex + 1].t) {
                state.replayIndex++;
            }

            // Update player health based on the *start* of the current replay segment
            // This reflects the health *at* that point in recorded time.
            const dataPoint1 = state.replayData[state.replayIndex];
            if (dataPoint1 && typeof dataPoint1.health === 'number') {
                state.playerHealth = dataPoint1.health;
                // Ensure health doesn't exceed max (just in case replay data is weird)
                state.playerHealth = Math.min(state.playerHealth, state.maxHealth);
            } else if (state.replayData.length > 0 && typeof state.replayData[0].health === 'number') {
                // Fallback for the very beginning or if data point is missing health
                state.playerHealth = state.replayData[0].health;
                state.playerHealth = Math.min(state.playerHealth, state.maxHealth);
            } else {
                 // Absolute fallback if no health data found at all
                 state.playerHealth = state.maxHealth;
            }
        } else {
            // No replay data, set to max health? Or should this not happen?
            state.playerHealth = state.maxHealth;
        }
    } else {
        // Record Player State (if not in replay mode and player exists)
        if (state.player) {
            state.replayData.push({
                t: state.elapsedTime,
                x: state.player.position.x,
                y: state.player.position.y,
                health: state.playerHealth // Record health along with position
            });
        }
        // Handle regeneration only in normal mode
        PLAYER.handleRegeneration(currentTime);

        // Collision Detection only in normal mode
        if (!state.replayMode && !state.spectatorMode) {
            checkCollisions();
        }
    }

    // --- Visual Updates (Run in both modes) ---
    UI.updateGameStatsUI(); // Update health display, time, etc.
    UI.updateHealthVisuals(); // Update vignette based on current state.playerHealth
    UI.updateEnvironmentVisuals(deltaTime); // Update background, lights
    UTILS.applyCameraShake(currentTime); // Apply camera shake effect (internally skips if replayMode)

    // --- Multiplayer Updates ---
    if (MP.mpState.room && MP.mpState.gameStarted) {
        // If host, periodically sync audio time
        if (MP.mpState.isHost && UI.uiElements.audioPlayer) {
            const now = Date.now();
            if (!state.lastAudioSyncTime || now - state.lastAudioSyncTime > 5000) { // Every 5 seconds
                MP.mpState.room.send({
                    type: 'audioSync',
                    position: UI.uiElements.audioPlayer.currentTime,
                    echo: false // Don't send to self
                });
                state.lastAudioSyncTime = now;
            }
        }
        
        // Render other players
        renderOtherPlayers();
    }

    // --- Rendering ---
    state.renderer.render(state.scene, state.camera);

    // --- Game Over / Replay End Checks ---
    if (state.replayMode) {
        // Check replay end conditions
        const replayEnded = state.replayIndex >= state.replayData.length - 2; // Reached near end of data
        const audioEnded = UI.uiElements.audioPlayer?.ended ?? false;
        // End replay slightly before audio ends or data ends to avoid sudden jumps
        const timeThreshold = (state.replayData && state.replayData.length > 0)
                               ? state.replayData[state.replayData.length - 1].t - 0.1
                               : Infinity;
        if ((replayEnded || audioEnded || state.elapsedTime >= timeThreshold) && state.gameRunning) {
            stopGame("Replay Finished");
            return;
        }
    } else {
        // Check normal game over conditions
        if (state.playerHealth <= 0 && state.gameRunning) {
            stopGame("Player defeated"); // Stop game if health is zero
            return; // Exit loop immediately
        }
        if (UI.uiElements.audioPlayer?.ended && state.gameRunning) {
            stopGame("Song Finished"); // Stop game if audio finished
            return; // Exit loop immediately
        }
    }
}

function checkCollisions() {
    // Collision checks are skipped if state.replayMode is true inside the functions
    // checkBulletCollisions and checkBossCollision

    // Check Bullet -> Player Collisions
    const bulletDamage = BULLET.checkBulletCollisions(); // Returns damage amount or 0
    if (bulletDamage > 0) {
        applyDamage(bulletDamage, 'bullet');
        // No immediate return needed, let the game loop check health
    }

    // Check Boss -> Player Collisions (only if player still alive)
    if (state.playerHealth > 0) {
        PLAYER.checkBossCollision(state.player, state.boss); // Handles damage internally via applyDamage
    }
}