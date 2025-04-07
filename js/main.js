// --- Imports ---
import * as THREE from 'three';
import * as Config from './config.js';
import * as Audio from './audio.js';
import * as Scene from './scene.js';
import * as Player from './player.js';
import * as Boss from './boss.js';
import * as Bullets from './bullets.js';
import * as UI from './ui.js';
// Import the new modules (even if just for side effects or future use)
import * as BulletPatterns from './bulletPatterns.js';
import * as BulletShaders from './bulletShaders.js';
// import * as Utils from './utils.js'; // If utils are added

// --- Game State ---
const gameState = {
    gameRunning: false,
    startTime: 0,
    lastFrameTime: 0,
    elapsedTime: 0,
    difficultyFactor: 0, // Dynamic difficulty based on time/performance
    playerDefeated: false, // Flag for game over condition
    audioData: { // Store smoothed audio data for sharing
        average: 0, 
        bass: 0, 
        lowMid: 0, 
        highMid: 0, 
        treble: 0, 
        overallIntensity: 0,
        smoothedIntensity: 0, 
        smoothedBass: 0,
        smoothedLowMid: 0, 
        smoothedHighMid: 0, 
        smoothedTreble: 0, 
    },
};

let animationFrameId;

// --- Initialization ---
function init() {
    console.log("Initializing game...");

    // Create core objects
    Player.createPlayer();
    Boss.createBoss();

    // Setup scene, camera, renderer, lights
    Scene.initScene(Player.player, Boss.boss);

    // Setup UI elements and initial state
    UI.populatePatternList();
    Config.updateSettingsDisplay(); // Set initial numeric display values
    UI.showOverlay("Upload an audio file, adjust settings, and press Start!");
    Config.setSettingsEnabled(true); // Ensure settings are enabled initially

    // Add Event Listeners
    Config.audioUpload.addEventListener('change', (event) => Audio.handleAudioUpload(event, gameState));
    Config.startButton.addEventListener('click', startGame);
    document.addEventListener('keydown', Player.handleKeyDown);
    document.addEventListener('keyup', Player.handleKeyUp);
    Config.gameContainer.addEventListener('mousemove', Player.handleMouseMove, false);
    Config.gameContainer.addEventListener('mouseleave', Player.handleMouseLeave, false);

    // Settings listeners
    Config.difficultySlider.addEventListener('input', (e) => {
        Config.settings.baseDifficulty = parseFloat(e.target.value);
        Config.difficultyValueSpan.textContent = Config.settings.baseDifficulty.toFixed(1);
    });
    Config.bulletDensitySlider.addEventListener('input', (e) => {
        Config.settings.bulletDensity = parseFloat(e.target.value);
        Config.bulletDensityValueSpan.textContent = Config.settings.bulletDensity.toFixed(1);
    });
    Config.patternComplexitySlider.addEventListener('input', (e) => {
        Config.settings.patternComplexity = parseFloat(e.target.value);
        Config.patternComplexityValueSpan.textContent = Config.settings.patternComplexity.toFixed(1);
    });
    Config.startHealthSlider.addEventListener('input', (e) => {
        Config.settings.startHealth = parseInt(e.target.value);
        Config.startHealthValueSpan.textContent = Config.settings.startHealth;
        // Optionally update MAX_HEALTH immediately if game not running,
        // otherwise it will be updated on resetGameState.
        if (!gameState.gameRunning) Player.MAX_HEALTH = Config.settings.startHealth;
    });
    Config.regenRateSlider.addEventListener('input', (e) => {
        Config.settings.regenMultiplier = parseFloat(e.target.value);
        Config.regenRateValueSpan.textContent = Config.settings.regenMultiplier.toFixed(1);
    });
    Config.controlSchemeRadios.forEach(radio => {
        radio.addEventListener('change', (event) => {
            Config.settings.controlScheme = event.target.value;
            console.log("Control Scheme changed to:", Config.settings.controlScheme);
             if (Config.settings.controlScheme !== 'wasd') {
                 // If switching away from WASD, clear key state
                 Player.handleKeyUp({ key: 'w' }); // Simulate key up for relevant keys
                 Player.handleKeyUp({ key: 'a' });
                 Player.handleKeyUp({ key: 's' });
                 Player.handleKeyUp({ key: 'arrowup' });
                 Player.handleKeyUp({ key: 'arrowleft' });
                 Player.handleKeyUp({ key: 'arrowdown' });
                 Player.handleKeyUp({ key: 'arrowright' });
            }
        });
    });
    Config.patternListElement?.addEventListener('change', UI.handlePatternSelectionChange);

    console.log("Initialization complete.");
}

// --- Game Start/Stop ---
function resetGameState() {
    console.log("Resetting game state...");

    gameState.gameRunning = false;
    gameState.startTime = 0;
    gameState.lastFrameTime = 0;
    gameState.elapsedTime = 0;
    gameState.difficultyFactor = 0;
    gameState.playerDefeated = false;
     // Reset smoothed audio data
    gameState.audioData.smoothedIntensity = 0;
    gameState.audioData.smoothedBass = 0;
    gameState.audioData.smoothedLowMid = 0;
    gameState.audioData.smoothedHighMid = 0;
    gameState.audioData.smoothedTreble = 0;


    Player.resetPlayerState(); // Resets health, position, input state
    Boss.resetBossState(); // Resets position, scale, appearance
    Bullets.resetBulletState(); // Clears bullets, resets pattern state

    // Reset camera (shake might leave it offset)
    Scene.camera.position.copy(Scene.originalCameraPos);
    Scene.shakeCamera(0, 0); // Explicitly stop any active shake


    // Reset audio player position
    if (Config.audioPlayer) {
        Config.audioPlayer.currentTime = 0;
        console.log("Audio player time reset to 0 in resetGameState.");
    } else {
        console.warn("Audio player not found during resetGameState.");
    }

    // Reset UI displays
    UI.updateStatsDisplay(0, 0, Player.MAX_HEALTH);
    UI.updateHealthVisuals(Player.MAX_HEALTH, Player.MAX_HEALTH); // Reset vignette

    console.log("Game state reset complete.");
}

function startGame() {
    console.log("Attempting to start game...");
    // --- Pre-Start Checks ---
    if (!Config.audioPlayer || !Config.audioPlayer.src || Config.audioPlayer.readyState < Config.audioPlayer.HAVE_METADATA) {
        console.error("Audio not ready.");
        UI.showOverlay("Audio not loaded. Please upload a file.");
        return;
    }
    if (!Audio.audioContext || !Audio.source || !Audio.analyser) {
        console.error("Audio context not ready, attempting setup...");
        if (!Audio.setupAudioContext()) { // Try setting up again
            UI.showOverlay("Audio context failed. Try reloading or a different file.");
            return; // Exit if setup failed
        }
        console.log("Audio context initialized successfully on start attempt.");
        // No need for "try again" message, proceed directly
    }

    // Attempt to resume audio context if suspended (important for browser interaction policy)
    if (Audio.audioContext.state === 'suspended') {
        Audio.audioContext.resume().catch(e => {
            console.error("Error resuming AudioContext:", e);
            alert("Could not resume audio playback. Browser interaction might be required (e.g., click anywhere).");
            return; // Stop start process if resume failed
        });
        // It might take a moment to resume, maybe add a small delay or check state again?
        // For simplicity, we proceed, hoping it resumes quickly.
    }

    // Read and apply settings from the UI
    Config.readSettings();
    Config.setSettingsEnabled(false); // Disable settings during gameplay

    // Validate pattern selection (should be redundant if button is enabled, but safe check)
     if (!UI.validatePatternSelection() || Config.settings.enabledPatternNames.length === 0) {
         console.error("Cannot start game: No valid bullet patterns selected.");
         UI.showOverlay("Please enable at least one bullet pattern in the settings.");
         Config.setSettingsEnabled(true); // Re-enable settings
         return;
    }

    console.log("Starting game with control scheme:", Config.settings.controlScheme);

    // Reset game state variables and objects
    resetGameState(); // Includes setting player health, clearing bullets etc.

    // Hide overlay, show game container
    UI.hideOverlay();
    Scene.onWindowResize(Player.player, Boss.boss); // Ensure layout is correct

    // Set game state flags
    gameState.gameRunning = true;
    gameState.startTime = performance.now();
    gameState.lastFrameTime = gameState.startTime; // Initialize last frame time

    // Play audio (already reset to 0 in resetGameState)
    Config.audioPlayer.play().then(() => {
        console.log("Audio playback started.");
        // Start the game loop
        if (animationFrameId) cancelAnimationFrame(animationFrameId); // Clear previous loop if any
        animationFrameId = requestAnimationFrame(gameLoop);
    }).catch(e => {
        console.error("Error playing audio:", e);
        alert(`Could not start audio playback: ${e.message}. Please try again.`);
        stopGame("Audio Playback Error"); // Stop game if audio fails to play
    });
}

function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    if (!gameState.gameRunning) {
        console.log("Stop game called, but game is not running.");
        // Ensure UI is in the correct state even if called redundantly
        UI.showOverlay(reason + ". Upload audio, adjust settings, and click Start.");
        Config.setSettingsEnabled(true);
        // Make sure audio is paused and reset
        if (Config.audioPlayer) {
             if (!Config.audioPlayer.paused) Config.audioPlayer.pause();
             Config.audioPlayer.currentTime = 0;
        }
        return; // Exit if not running
    }

    const finalTime = gameState.elapsedTime; // Use stored elapsed time

    // Stop game logic
    gameState.gameRunning = false;
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    // Pause and reset audio
    if (Config.audioPlayer) {
        if (!Config.audioPlayer.paused) {
            Config.audioPlayer.pause();
            console.log("Audio paused in stopGame.");
        }
        Config.audioPlayer.currentTime = 0;
        console.log("Audio player time reset to 0 in stopGame.");
    } else {
        console.warn("Audio player not found during stopGame.");
    }

    // Show overlay with reason and stats
    let message = `${reason}!`;
    if (finalTime > 0) {
        message += ` You survived for ${finalTime.toFixed(2)} seconds.`;
    }
    message += " Upload new audio or try again!";
    UI.showOverlay(message);

    // Re-enable settings UI
    Config.setSettingsEnabled(true);

    // Reset visual stats (health is reset on next start via resetGameState)
    // updateStatsDisplay(0, 0, Player.playerHealth); // Show final health before reset? Optional.
    UI.updateHealthVisuals(0, Player.MAX_HEALTH); // Ensure vignette is fully visible or reset

    console.log("Game stopped.");
}

// --- Main Game Loop ---
function gameLoop(timestamp) {
    if (!gameState.gameRunning) {
         // If loop is somehow called while not running, cancel it.
         if (animationFrameId) cancelAnimationFrame(animationFrameId);
         animationFrameId = null;
         return;
    }

    // Request next frame immediately
    animationFrameId = requestAnimationFrame(gameLoop);

    // --- Delta Time Calculation ---
    const currentTime = performance.now();
    // Ensure deltaTime is non-negative and reasonable
    const deltaTime = gameState.lastFrameTime > 0 ? Math.max(0, (currentTime - gameState.lastFrameTime) / 1000) : (1/60); // Default to 60fps if first frame
    gameState.lastFrameTime = currentTime;
    gameState.elapsedTime = (currentTime - gameState.startTime) / 1000;

    // --- Difficulty Calculation ---
    const timeDifficulty = Math.min(1.0, Math.pow(gameState.elapsedTime / Config.MAX_DIFFICULTY_TIME, Config.DIFFICULTY_POWER_SCALE));
    // Factor in base difficulty setting
    const effectiveElapsedTime = gameState.elapsedTime * Config.settings.baseDifficulty;
    const scaledTimeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / Config.MAX_DIFFICULTY_TIME, Config.DIFFICULTY_POWER_SCALE));
    gameState.difficultyFactor = scaledTimeDifficulty;
    // Optional: Clamp max difficulty factor if needed
    // gameState.difficultyFactor = Math.max(0, Math.min(1.5, gameState.difficultyFactor));

    // --- Audio Analysis ---
    const audioDataRaw = Audio.getAudioIntensity();
    // Smooth the audio data values for less jittery effects
    const smoothingFactor = Math.min(1.0, deltaTime * 18); // Slightly faster smoothing
    gameState.audioData.smoothedIntensity = THREE.MathUtils.lerp(gameState.audioData.smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
    gameState.audioData.smoothedBass = THREE.MathUtils.lerp(gameState.audioData.smoothedBass, audioDataRaw.bass, smoothingFactor);
    gameState.audioData.smoothedTreble = THREE.MathUtils.lerp(gameState.audioData.smoothedTreble, audioDataRaw.treble, smoothingFactor);
    gameState.audioData.smoothedLowMid = THREE.MathUtils.lerp(gameState.audioData.smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
    gameState.audioData.smoothedHighMid = THREE.MathUtils.lerp(gameState.audioData.smoothedHighMid, audioDataRaw.highMid, smoothingFactor);
    // Keep raw values accessible if needed
    gameState.audioData.average = audioDataRaw.average;
    gameState.audioData.bass = audioDataRaw.bass;
    gameState.audioData.lowMid = audioDataRaw.lowMid;
    gameState.audioData.highMid = audioDataRaw.highMid;
    gameState.audioData.treble = audioDataRaw.treble;
    gameState.audioData.overallIntensity = audioDataRaw.overallIntensity;

    // --- Update Game Objects ---
    Player.updatePlayer(deltaTime, gameState);
    Boss.updateBoss(gameState.audioData, gameState.elapsedTime, deltaTime, gameState.difficultyFactor, gameState);
    Bullets.updateBullets(Boss.boss, gameState.audioData, gameState.elapsedTime, deltaTime, gameState.difficultyFactor, gameState);

    // --- Collision Detection ---
    const collidedBulletIndices = Player.checkPlayerCollisions(Bullets.bullets, Boss.boss, gameState);
    if (collidedBulletIndices.length > 0) {
        Bullets.removeCollidedBullets(collidedBulletIndices); // Tell bullet manager to remove hit bullets
    }

    // --- Updates based on state ---
    Player.handleRegeneration(currentTime, gameState); // Handle player health regeneration
    Scene.updateEnvironment(gameState.audioData, gameState.elapsedTime, deltaTime, gameState.difficultyFactor); // Update background/lighting
    Scene.applyCameraShake(currentTime); // Apply any active camera shake

    // --- UI Update ---
    UI.updateStatsDisplay(gameState.elapsedTime, gameState.audioData.overallIntensity, Player.playerHealth);
    // Health visuals (vignette) are updated within applyDamage and handleRegeneration

    // --- Render Scene ---
    if(Scene.renderer && Scene.scene && Scene.camera) {
        Scene.renderer.render(Scene.scene, Scene.camera);
    }

    // --- Check End Conditions ---
    if (gameState.playerDefeated) { // Check flag set by applyDamage
        stopGame("Player defeated");
        return; // Exit loop immediately
    }
    if (Config.audioPlayer.ended) {
        stopGame("Song Finished");
        return; // Exit loop immediately
    }
}

// --- Start the application ---
init();