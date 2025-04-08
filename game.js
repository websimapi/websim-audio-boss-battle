// --- Imports ---
import * as THREE from 'three';
import * as CONFIG from './config.js';
import * as PLAYER from './player.js';
import * as BOSS from './boss.js';
import * as BULLET from './bullet.js';
import * as AUDIO from './audio.js';
import * as UI from './ui.js';
import * as UTILS from './utils.js';
import * as MP from './multiplayer.js';

// --- Game State Object ---
// Centralized state management
export const state = {
    // Core THREE objects
    scene: null,
    camera: null,
    renderer: null,
    ambientLight: null,
    bossLight: null,

    // Game Objects
    player: null,
    boss: null,
    bullets: [],
    otherPlayersGroup: null, // New addition for multiplayer

    // Audio
    audioContext: null,
    analyser: null,
    source: null,
    dataArray: null,
    audioData: { // Store smoothed and raw audio data
        average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0,
        smoothedIntensity: 0, smoothedBass: 0, smoothedTreble: 0, smoothedLowMid: 0, smoothedHighMid: 0,
    },

    // Game Flow
    gameRunning: false,
    animationFrameId: null,
    startTime: 0,
    elapsedTime: 0,
    lastFrameTime: 0,
    lastAudioSyncTime: 0, // New addition for multiplayer

    // Player State
    playerHealth: CONFIG.defaultSettings.startHealth,
    maxHealth: CONFIG.defaultSettings.startHealth, // Dynamically updated from settings
    lastRegenTime: 0,

    // Input State
    keys: {}, // Keyboard state
    mousePosition: new THREE.Vector2(), // Mouse position in NDC
    mouseTargetWorldPosition: new THREE.Vector3(), // Target world position for player

    // Difficulty & Patterns
    difficultyFactor: 0, // Calculated dynamically (0 to ~1.5+)
    lastBulletSpawnTime: 0,
    lastPatternChangeTime: 0,
    currentBulletPattern: CONFIG.availablePatterns.find(p => p.enabled)?.name || 'randomSpread', // Start with first enabled
    spiralAngle: 0, // State for spiral pattern
    wallDirection: 1, // State for wall pattern

    // Effects State
    cameraShakeIntensity: 0,
    cameraShakeDuration: 0,
    cameraShakeStartTime: 0,

    // Settings (initialized with defaults, updated from UI)
    settings: { ...CONFIG.defaultSettings },

    // Replay State
    replayMode: false,      // Are we currently watching a replay?
    replayData: [],         // Array to store {t, x, y, health} player state
    replayIndex: 0,         // Current index being read in replayData
    gameSeed: 0,            // Seed used for the last/current game run
    spectatorMode: false,   // New addition for multiplayer
};

// Store original camera position for shake reset
export const originalCameraPos = new THREE.Vector3();

// --- Initialization ---
function init() {
    console.log("Initializing game...");
    UI.cacheUIElements(); // Get references to all UI elements
    MP.cacheMPElements(); // Cache multiplayer UI elements

    // Basic Scene Setup
    state.scene = new THREE.Scene();
    const aspect = UI.uiElements.gameContainer.clientWidth / UI.uiElements.gameContainer.clientHeight || 1;
    const frustumSize = 12;
    state.camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2, frustumSize * aspect / 2,
        frustumSize / 2, frustumSize / -2,
        0.1, 1000
    );
    state.camera.position.z = 10;
    originalCameraPos.copy(state.camera.position); // Store initial position

    // Renderer Setup
    state.renderer = new THREE.WebGLRenderer({
        canvas: UI.uiElements.canvas,
        antialias: true,
        alpha: true // Allow transparent background for CSS styles
    });
    state.renderer.setClearColor(0x000000, 0); // Transparent clear color
    state.renderer.setSize(UI.uiElements.gameContainer.clientWidth, UI.uiElements.gameContainer.clientHeight);

    // Lighting
    state.ambientLight = new THREE.AmbientLight(0x404060, 1); // Dim ambient light
    state.scene.add(state.ambientLight);
    state.bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5); // Boss glow light (initially off)
    state.scene.add(state.bossLight);

    // Create Game Objects
    state.player = PLAYER.createPlayer(state.scene);
    state.boss = BOSS.createBoss(state.scene);

    // Initial Positioning (relative to camera)
    resetObjectPositions(); // Set initial positions based on camera view

    // Set initial mouse target away from player default
    state.mouseTargetWorldPosition.set(0, state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5, 0);

    // Event Listeners
    window.addEventListener('resize', onWindowResize, false);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    UI.uiElements.gameContainer.addEventListener('mousemove', handleMouseMove, false);
    UI.uiElements.gameContainer.addEventListener('mouseleave', handleMouseLeave, false);
    UI.setupUIEventListeners(); // Setup listeners for UI elements (buttons, sliders, etc.)
    MP.setupMPEventListeners(); // Setup multiplayer event listeners

    // Initial state update
    onWindowResize(); // Call once to set initial size and positions
    UI.showOverlay("Upload an audio file, adjust settings, and press Start!"); // Show initial overlay
    UI.hideReplayControls(); // Ensure replay controls are hidden initially

    console.log("Initialization complete.");
}

// --- Game Loop ---
function gameLoop(timestamp) {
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

// --- Game State Management Functions ---

// Function to start a new game
export function startGame() {
    // Set replayMode false explicitly for a new game
    state.replayMode = false;

    const { audioPlayer } = UI.uiElements;
    if (!audioPlayer || !audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA) {
        console.error("Audio not ready.");
        UI.showOverlay("Audio not loaded. Please upload a file.");
        return;
    }
     // Double-check audio context (might be needed if setup failed silently)
    if (!state.audioContext || !state.source || !state.analyser) {
         console.warn("Audio context not ready, attempting setup again...");
         const setupSuccess = AUDIO.setupAudioContext(audioPlayer, UI.uiElements.startButton, UI.uiElements.overlayMessage);
         if (!setupSuccess) {
            UI.showOverlay("Audio context failed. Try reloading or a different file.");
            return;
         }
         state.audioContext = setupSuccess.audioContext;
         state.analyser = setupSuccess.analyser;
         state.source = setupSuccess.source;
         state.dataArray = setupSuccess.dataArray;
         console.log("Audio context initialized now, proceeding.");
    }

     // Ensure audio context is running (important for user interaction requirements)
    if (state.audioContext.state === 'suspended') {
        console.log("AudioContext is suspended, attempting to resume...");
        state.audioContext.resume().then(() => {
            console.log("AudioContext resumed successfully.");
            proceedWithStart();
        }).catch(e => {
            console.error("Error resuming AudioContext:", e);
            alert("Could not start audio playback automatically. Please click the screen or button again.");
            // Don't necessarily stop the game here, let the user retry starting
        });
    } else {
        proceedWithStart();
    }
}

// Function to start a replay
export function startReplay() {
    console.log("Attempting to start replay...");
    if (!state.replayData || state.replayData.length === 0) {
        console.error("Cannot start replay: No replay data found.");
        UI.showOverlay("No replay data available for the last run.");
        return;
    }
    if (!state.gameSeed) {
         console.error("Cannot start replay: No game seed found for the last run.");
         UI.showOverlay("Game seed missing, cannot guarantee accurate replay.");
         return;
    }

    state.replayMode = true; // Set replay mode flag
    console.log("Replay Mode Activated. Using seed:", state.gameSeed);
    proceedWithStart(); // Use the same start logic
}

function proceedWithStart() {
    console.log("Proceeding with game start...", state.replayMode ? "(Replay Mode)" : "(Normal Mode)");

    // Generate and set seed only for a normal game start
    if (!state.replayMode) {
        state.gameSeed = Date.now(); // Use timestamp as a simple seed
        UTILS.setSeed(state.gameSeed);
        console.log("New Game Seed:", state.gameSeed);
    } else {
        // For replay, use the stored seed
        UTILS.setSeed(state.gameSeed);
    }

    readAndApplySettings(); // Apply settings from UI just before start

    if (CONFIG.getEnabledPatternNames().length === 0) {
         console.error("Cannot start game: No bullet patterns selected.");
         UI.showOverlay("Please enable at least one bullet pattern in the settings.");
         return; // Prevent starting
    }

    console.log("Starting game with settings:", state.settings);
    resetGameState(); // Reset all game variables to initial state (handles replay mode internally)
    UI.hideOverlay(); // Hide the start menu/overlay
    if (state.replayMode) {
        UI.showReplayControls(); // Show replay controls overlay
    } else {
        UI.hideReplayControls(); // Ensure replay controls are hidden for normal game
    }
    onWindowResize(); // Ensure layout is correct

    state.gameRunning = true;
    state.startTime = performance.now();
    state.lastRegenTime = state.startTime; // Start regen timer
    state.lastFrameTime = 0; // Reset last frame time for deltaTime calculation

    // Play Audio
    const { audioPlayer } = UI.uiElements;
    if (audioPlayer) {
        audioPlayer.currentTime = 0; // Ensure starting from the beginning
        audioPlayer.play().then(() => {
            console.log("Audio playback started.");
            // Start the game loop *after* audio starts playing
            if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
            state.animationFrameId = requestAnimationFrame(gameLoop);
        }).catch(e => {
            console.error("Error playing audio:", e);
            alert(`Could not start audio playback: ${e.message}. Please try again.`);
            stopGame("Audio Playback Error"); // Stop if audio fails to play
        });
    } else {
        console.error("Audio player not found, cannot start game loop.");
        stopGame("Audio Player Missing");
    }
}

export function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = state.gameRunning;
    const wasReplay = state.replayMode; // Remember if it was a replay

    if (!wasRunning && state.animationFrameId === null) {
        console.log("stopGame called but game already stopped.");
        return; // Avoid stopping multiple times
    }

    state.gameRunning = false; // Set flag to stop the loop
    state.replayMode = false; // Always turn off replay mode when stopping
    state.spectatorMode = false; // Turn off spectator mode

    // Stop the animation loop
    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = null;
        console.log("Animation frame cancelled.");
    }

    // Pause and reset audio
    const { audioPlayer } = UI.uiElements;
    if (audioPlayer) {
        if (!audioPlayer.paused) {
            audioPlayer.pause();
            console.log("Audio paused.");
        }
        audioPlayer.currentTime = 0; // Reset to beginning for next playthrough
        console.log("Audio player time reset to 0.");
    } else {
        console.warn("Audio player not found during stopGame.");
    }

    // If in multiplayer mode, stop the multiplayer game
    if (MP.mpState.gameStarted) {
        MP.stopMPGame(reason);
        return; // MP.stopMPGame handles the UI updates
    }

    // Display Overlay with message
    let message = reason;
    let showReplayOption = false;
    if (wasRunning && !wasReplay && state.startTime > 0 && (reason === "Player defeated" || reason === "Song Finished")) {
        const finalTime = ((performance.now() - state.startTime) / 1000).toFixed(2);
        message = `${reason}! You survived for ${finalTime} seconds. Try again or watch the replay!`;
        showReplayOption = true; // Allow showing replay button
    } else if (reason === "Replay Finished" || reason === "Replay Exited") {
         message = `${reason}. Return to settings or start a new game.`;
         showReplayOption = true; // Allow watching the same replay again
    } else if (reason === "Audio Playback Error" || reason === "Audio Resume Failed") {
        message = `${reason}. Please check the audio file or browser permissions.`;
    } else if (reason === "Player defeated" || reason === "Song Finished") {
        // Handle cases where game ended but wasn't running properly or was a replay stopping early
        message = `${reason}! Try again!`;
        showReplayOption = state.replayData && state.replayData.length > 0; // Allow replay if data exists
    }
     else {
         message = `${reason}. Upload audio, adjust settings, and click Start.`;
    }
    UI.showOverlay(message, showReplayOption); // Pass flag to UI function
    UI.hideReplayControls(); // Ensure replay controls are hidden

    // Reset visuals immediately (health bar, vignette)
    UI.updateHealthVisuals(); // Reset vignette based on current (likely 0) health
    // Full game state reset happens in resetGameState() before next start
    console.log("Game stopped.");
}

export function resetGameState() {
    console.log("Resetting game state...");

    // Reset Timing and State Flags
    state.gameRunning = false; // Ensure stopped
    state.startTime = 0;
    state.elapsedTime = 0;
    state.lastFrameTime = 0; // Critical for deltaTime on restart
    state.lastRegenTime = 0;
    state.difficultyFactor = 0;
    state.lastBulletSpawnTime = 0;
    state.lastPatternChangeTime = 0;

    // Reset Replay Index *always* when resetting state
    state.replayIndex = 0;

    // Clear replay data only if NOT starting a replay
    if (!state.replayMode) {
        state.replayData = [];
        console.log("Replay data cleared.");
        // We keep state.gameSeed from the previous run until a new game starts
    } else {
        console.log("Keeping existing replay data for replay mode.");
    }

    // Reset Player
    state.playerHealth = state.maxHealth; // Use current maxHealth from settings
    if (state.player) {
        // Reset position based on replay data if in replay mode and data exists
        if (state.replayMode && state.replayData && state.replayData.length > 0) {
            state.player.position.x = state.replayData[0].x;
            state.player.position.y = state.replayData[0].y;
            state.replayIndex = 0; // Reset replay index
        } else {
             // Default start position
             state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
             state.player.position.x = 0; // Center horizontally initially
        }
    }
    // Place boss near the top
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0; // Center horizontally initially
    }
    // Update boss light position
    if (state.bossLight && state.boss) {
         state.bossLight.position.copy(state.boss.position).setZ(2);
    }

    // Reset Bullets
    BULLET.cleanupBullets(); // Use the dedicated cleanup function

    // Reset Lighting
    if (state.bossLight) {
        state.bossLight.intensity = 0; // Turn off boss light
    }
    if (state.ambientLight) {
        state.ambientLight.intensity = 1.0; // Reset ambient light intensity
        state.ambientLight.color.setHex(0x404060); // Reset ambient light color
    }

    // Reset Effects State
    state.cameraShakeDuration = 0;
    state.cameraShakeIntensity = 0;
    state.cameraShakeStartTime = 0;
    if (state.camera) state.camera.position.copy(originalCameraPos); // Reset camera position immediately

    // Reset Pattern State
    state.currentBulletPattern = CONFIG.getEnabledPatternNames()[0] || 'randomSpread'; // Reset to first enabled
    state.spiralAngle = 0;
    state.wallDirection = UTILS.seededRandom() > 0.5 ? 1 : -1; // Use seeded random for initial wall direction

    // Reset Input State
    Object.keys(state.keys).forEach(key => state.keys[key] = false);
    state.mousePosition.set(0, 0);

    // Reset Audio Player Position (should already be handled by stopGame, but good practice)
    const { audioPlayer } = UI.uiElements;
    if (audioPlayer && audioPlayer.readyState > 0) { // Check readyState before setting currentTime
        try {
            audioPlayer.currentTime = 0;
        } catch (e) {
             console.warn("Could not reset audio currentTime:", e.message);
        }
    }

    // Reset UI Display (Stats)
    UI.updateGameStatsUI(); // Update displays to show 0 time, initial health etc.
    UI.updateHealthVisuals(); // Reset vignette effect

    console.log("Game state reset complete.");
}

function readAndApplySettings() {
    // Settings are already updated in state.settings via UI event handlers
    // We just need to ensure maxHealth is correct
    state.maxHealth = state.settings.startHealth;
    // Log applied settings for debugging
    console.log("Applying settings:", state.settings);
    console.log("Enabled patterns:", CONFIG.getEnabledPatternNames());
}

// --- Collision Handling ---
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

// Centralized damage application to modify state
export function applyDamage(amount, source) {
    // Ignore damage during replay or if already dead
    if (state.replayMode || !state.player || state.playerHealth <= 0) return;

    // Store old health for multiplayer syncing
    const oldHealth = state.playerHealth;
    
    state.playerHealth -= amount;
    state.playerHealth = Math.max(0, state.playerHealth); // Clamp health at 0

    // Trigger visual/audio feedback
    PLAYER.handlePlayerHit(); // Flash player color
    
    // Apply camera shake
    const shakeIntensity = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_INTENSITY : CONFIG.CAMERA_SHAKE_BULLET_INTENSITY;
    const shakeDuration = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_DURATION : CONFIG.CAMERA_SHAKE_BULLET_DURATION;
    UTILS.shakeCamera(shakeIntensity, shakeDuration);
    
    // Multiplayer sync - broadcast hit event if playing multiplayer
    if (MP.mpState.room && !MP.mpState.room.presence[MP.mpState.room.clientId]?.isSpectating) {
        // Update health in presence
        MP.mpState.room.updatePresence({
            health: state.playerHealth,
            dead: state.playerHealth <= 0
        });
        
        // Broadcast hit event for visual effects
        MP.mpState.room.send({
            type: 'bulletHit',
            position: {
                x: state.player.position.x,
                y: state.player.position.y
            },
            intensity: shakeIntensity,
            duration: shakeDuration,
            damage: amount,
            source: source,
            echo: true // Send to all players including self
        });
    }

    // Game over check is now handled reliably in the main game loop
}

// --- Event Handlers ---
function handleKeyDown(event) {
    // Ignore keyboard input during replay
    if (state.replayMode) return;
    if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
     // Ignore keyboard input during replay
     if (state.replayMode) return;
     if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
    // Ignore mouse input during replay
    if (state.replayMode) return;
    if (state.settings.controlScheme === 'mouse' && state.gameRunning && state.camera && state.player) {
        const rect = UI.uiElements.gameContainer.getBoundingClientRect();
        // Avoid calculations if rect is invalid
        if (!rect.width || !rect.height) return;

        // Convert mouse coordinates from screen space to NDC (-1 to +1)
        state.mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        state.mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        // Convert NDC to World Coordinates
        // We need to unproject from the camera's perspective
        const targetPosNDC = new THREE.Vector3(state.mousePosition.x, state.mousePosition.y, 0.5); // z=0.5 is mid-way in clip space
        targetPosNDC.unproject(state.camera);

        // Clamp target position within game boundaries (similar to player clamping)
        const aspect = state.renderer.domElement.width / state.renderer.domElement.height;
        // Use camera properties directly for boundaries
        const playerRadius = CONFIG.PLAYER_RADIUS;
        const minX = state.camera.left + playerRadius;
        const maxX = state.camera.right - playerRadius;
        const minY = state.camera.bottom + playerRadius;
        const maxY = state.camera.top - playerRadius;

        state.mouseTargetWorldPosition.x = Math.max(minX, Math.min(maxX, targetPosNDC.x));
        state.mouseTargetWorldPosition.y = Math.max(minY, Math.min(maxY, targetPosNDC.y));
        // Check if player exists before accessing its position
        if (state.player) {
            state.mouseTargetWorldPosition.z = state.player.position.z; // Keep player's z-depth
        } else {
            state.mouseTargetWorldPosition.z = 0; // Default z if player doesn't exist yet
        }
    }
}

function handleMouseLeave() {
    // Ignore mouse input during replay
    if (state.replayMode) return;
    // Temporarily commented out to test if this interferes with lerp movement
    /*
     if (state.settings.controlScheme === 'mouse' && state.player) {
        state.mouseTargetWorldPosition.copy(state.player.position);
    }
    */
}

function onWindowResize() {
    const container = UI.uiElements.gameContainer;
    if (!container || !state.renderer || !state.camera) return;

    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    if (!containerWidth || !containerHeight) return; // Avoid resizing if container has no dimensions

    state.renderer.setSize(containerWidth, containerHeight);

    // Update Orthographic Camera parameters
    const aspect = containerWidth / containerHeight;
    const frustumSize = 12; // Keep consistent frustum size
    state.camera.left = frustumSize * aspect / -2;
    state.camera.right = frustumSize * aspect / 2;
    state.camera.top = frustumSize / 2;
    state.camera.bottom = frustumSize / -2;
    state.camera.updateProjectionMatrix(); // Apply changes

    // Reposition objects relative to the new camera view boundaries
    resetObjectPositions();

    // Update original camera pos used for shake reset
    originalCameraPos.set(state.camera.position.x, state.camera.position.y, state.camera.position.z);
    console.log("Window resized, camera updated.");
}

function resetObjectPositions() {
    if (!state.camera) return;
     // Place player near the bottom
    if (state.player) {
        // Reset position based on replay data if in replay mode and data exists
        if (state.replayMode && state.replayData && state.replayData.length > 0) {
            state.player.position.x = state.replayData[0].x;
            state.player.position.y = state.replayData[0].y;
            state.replayIndex = 0; // Reset replay index
        } else {
             // Default start position
             state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
             state.player.position.x = 0; // Center horizontally initially
        }
    }
    // Place boss near the top
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0; // Center horizontally initially
    }
    // Update boss light position
    if (state.bossLight && state.boss) {
         state.bossLight.position.copy(state.boss.position).setZ(2);
    }
}

// Render other players in multiplayer mode
function renderOtherPlayers() {
    if (!MP.mpState.room || !state.scene) return;
    
    // Ensure we have the otherPlayersGroup
    if (!state.otherPlayersGroup) {
        state.otherPlayersGroup = new THREE.Group();
        state.scene.add(state.otherPlayersGroup);
    }
    
    // Keep track of rendered players to remove those who left
    const currentPlayerIds = new Set();
    
    // Render each player
    Object.entries(MP.mpState.room.presence).forEach(([clientId, playerData]) => {
        // Skip self
        if (clientId === MP.mpState.room.clientId) return;
        
        // Skip if no position data
        if (!playerData.position) return;
        
        currentPlayerIds.add(clientId);
        
        // Check if this player already has a mesh
        let playerMesh = state.otherPlayersGroup.children.find(child => child.userData.clientId === clientId);
        
        if (!playerMesh) {
            // Create new player mesh
            const playerGeometry = new THREE.CircleGeometry(CONFIG.PLAYER_RADIUS, 16);
            const playerMaterial = new THREE.MeshBasicMaterial({
                color: playerData.isSpectating ? 0xaaaaaa : 0x00ff00,
                transparent: true,
                opacity: playerData.isSpectating ? 0.4 : 0.8
            });
            
            playerMesh = new THREE.Mesh(playerGeometry, playerMaterial);
            playerMesh.userData.clientId = clientId;
            
            // Add player name
            const playerInfo = MP.mpState.room.peers[clientId];
            if (playerInfo) {
                const nameCanvas = document.createElement('canvas');
                nameCanvas.width = 128;
                nameCanvas.height = 32;
                const ctx = nameCanvas.getContext('2d');
                ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
                ctx.fillRect(0, 0, 128, 32);
                ctx.font = '14px Arial';
                ctx.fillStyle = 'white';
                ctx.textAlign = 'center';
                ctx.fillText(playerInfo.username || 'Player', 64, 20);
                
                const nameTexture = new THREE.CanvasTexture(nameCanvas);
                const nameMaterial = new THREE.SpriteMaterial({ map: nameTexture, transparent: true });
                const nameSprite = new THREE.Sprite(nameMaterial);
                nameSprite.position.y = CONFIG.PLAYER_RADIUS * 1.5;
                nameSprite.scale.set(1, 0.25, 1);
                playerMesh.add(nameSprite);
            }
            
            state.otherPlayersGroup.add(playerMesh);
        }
        
        // Update player position and state
        playerMesh.position.set(playerData.position.x, playerData.position.y, 0);
        
        // Update color based on health
        if (playerMesh.material instanceof THREE.MeshBasicMaterial) {
            // Apply transparency if spectating
            playerMesh.material.transparent = true;
            playerMesh.material.opacity = playerData.isSpectating ? 0.4 : 0.8;
            
            // Update color based on state
            if (playerData.isSpectating) {
                playerMesh.material.color.set(0xaaaaaa);
            } else if (playerData.dead) {
                playerMesh.material.color.set(0xff0000);
            } else {
                // Color based on health
                const healthPercent = Math.max(0, Math.min(1, (playerData.health || 100) / state.settings.startHealth));
                const color = new THREE.Color().setHSL(healthPercent * 0.3, 1, 0.5); // Red to green
                playerMesh.material.color.copy(color);
            }
        }
    });
    
    // Remove players who left
    for (let i = state.otherPlayersGroup.children.length - 1; i >= 0; i--) {
        const playerMesh = state.otherPlayersGroup.children[i];
        if (!currentPlayerIds.has(playerMesh.userData.clientId)) {
            // Clean up resources
            if (playerMesh.material) playerMesh.material.dispose();
            if (playerMesh.geometry) playerMesh.geometry.dispose();
            
            // Remove any child sprites (name tags)
            playerMesh.children.forEach(child => {
                if (child instanceof THREE.Sprite && child.material) {
                    if (child.material.map) child.material.map.dispose();
                    child.material.dispose();
                }
            });
            
            state.otherPlayersGroup.remove(playerMesh);
        }
    }
}

// --- Start the application ---
init();