// --- Imports ---
import * as THREE from 'three';
import * as CONFIG from './config.js';
import * as PLAYER from './player.js';
import * as BOSS from './boss.js';
import * as BULLET from './bullet.js';
import * as AUDIO from './audio.js';
import * as UI from './ui.js';
import * as UTILS from './utils.js';
import * as DB from './db.js';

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

    // Enhanced Replay Data
    bulletReplayEvents: [],  // Array to store all bullet events (spawn, remove, collision)
    nextBulletEventIndex: 0, // Current index in bullet events
    replayActiveBullets: [], // Active bullets during replay

    // Audio data recording for replay
    recordedAudioData: [],   // Array to store audio data snapshots for replay
};

// Store original camera position for shake reset
export const originalCameraPos = new THREE.Vector3();

// --- Initialization ---
function init() {
    console.log("Initializing game...");
    UI.cacheUIElements(); // Get references to all UI elements
    
    // Initialize database connection
    DB.initDatabase();
    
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

    // Initial state update
    onWindowResize(); // Call once to set initial size and positions
    UI.showOverlay("Upload an audio file, adjust settings, and press Start!"); // Show initial overlay
    UI.hideReplayControls(); // Ensure replay controls are hidden initially

    console.log("Initialization complete.");
}

// --- Game Loop ---
function gameLoop(timestamp) {
    if (!state.gameRunning) return;

    state.animationFrameId = requestAnimationFrame(gameLoop);

    // --- Time Calculation ---
    const currentTime = performance.now();
    const deltaTime = (state.lastFrameTime > 0) ? Math.min((currentTime - state.lastFrameTime) / 1000, 0.1) : 0.016;
    state.lastFrameTime = currentTime;
    state.elapsedTime = (state.startTime > 0) ? (currentTime - state.startTime) / 1000 : 0;

    // --- Difficulty Calculation ---
    const effectiveElapsedTime = state.elapsedTime * state.settings.baseDifficulty;
    const timeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / CONFIG.MAX_DIFFICULTY_TIME, CONFIG.DIFFICULTY_POWER_SCALE));
    state.difficultyFactor = timeDifficulty * (1 + (state.settings.baseDifficulty -1)*0.5);
    state.difficultyFactor = Math.max(0, Math.min(2.0, state.difficultyFactor));

    // --- Audio Analysis ---
    if (!state.replayMode) {
        // Get fresh audio data in normal mode
        const audioDataRaw = AUDIO.getAudioIntensity(state.analyser, state.dataArray, state.audioContext);
        const smoothingFactor = Math.min(1.0, deltaTime * 15);
        
        // Update smoothed audio values
        state.audioData.smoothedIntensity = THREE.MathUtils.lerp(state.audioData.smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
        state.audioData.smoothedBass = THREE.MathUtils.lerp(state.audioData.smoothedBass, audioDataRaw.bass, smoothingFactor);
        state.audioData.smoothedTreble = THREE.MathUtils.lerp(state.audioData.smoothedTreble, audioDataRaw.treble, smoothingFactor);
        state.audioData.smoothedLowMid = THREE.MathUtils.lerp(state.audioData.smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
        state.audioData.smoothedHighMid = THREE.MathUtils.lerp(state.audioData.smoothedHighMid, audioDataRaw.highMid, smoothingFactor);
        
        // Store raw audio values
        state.audioData.average = audioDataRaw.average;
        state.audioData.bass = audioDataRaw.bass;
        state.audioData.lowMid = audioDataRaw.lowMid;
        state.audioData.highMid = audioDataRaw.highMid;
        state.audioData.treble = audioDataRaw.treble;
        state.audioData.overallIntensity = audioDataRaw.overallIntensity;
        
        // Record audio data for replay
        state.recordedAudioData.push({
            t: state.elapsedTime,
            raw: { ...audioDataRaw },
            smoothed: {
                intensity: state.audioData.smoothedIntensity,
                bass: state.audioData.smoothedBass,
                treble: state.audioData.smoothedTreble,
                lowMid: state.audioData.smoothedLowMid,
                highMid: state.audioData.smoothedHighMid
            }
        });
    } else {
        // In replay mode, use recorded audio data
        updateAudioFromReplayData(state.elapsedTime);
    }

    // --- Game Logic Updates ---
    PLAYER.updatePlayer(deltaTime, state.player, state.camera, state.renderer, state.mouseTargetWorldPosition);
    BOSS.updateBoss(deltaTime, state.elapsedTime, state.boss, state.camera, state.renderer, state.bossLight);
    
    // Update bullets based on mode
    if (state.replayMode) {
        BULLET.updateReplayBullets(deltaTime, state.elapsedTime);
    } else {
        BULLET.updateBullets(deltaTime, state.elapsedTime);
    }

    // --- Replay Data Handling ---
    if (state.replayMode) {
        // Update player position and health from replay data
        if (state.replayData && state.replayData.length > 0) {
            // Ensure index is valid
            if (state.replayIndex < 0) state.replayIndex = 0;
            
            // Advance replay index
            while (state.replayIndex < state.replayData.length - 2 && 
                   state.elapsedTime >= state.replayData[state.replayIndex + 1].t) {
                state.replayIndex++;
            }

            // Apply health from recorded data
            const currentPoint = state.replayData[state.replayIndex];
            if (currentPoint) {
                state.playerHealth = currentPoint.health;
                state.playerHealth = Math.min(state.playerHealth, state.maxHealth);
            }
        }
    } else {
        // Record player state for replay
        if (state.player) {
            state.replayData.push({
                t: state.elapsedTime,
                x: state.player.position.x,
                y: state.player.position.y,
                health: state.playerHealth
            });
        }
        
        // Handle regeneration only in normal mode
        PLAYER.handleRegeneration(currentTime);
    }

    // --- Check collisions ---
    checkCollisions();

    // --- Visual Updates ---
    UI.updateGameStatsUI();
    UI.updateHealthVisuals();
    UI.updateEnvironmentVisuals(deltaTime);
    UTILS.applyCameraShake(currentTime);

    // --- Rendering ---
    state.renderer.render(state.scene, state.camera);

    // --- Game Over / Replay End Checks ---
    if (state.replayMode) {
        // Check replay end conditions
        const replayEnded = state.replayIndex >= state.replayData.length - 2;
        const audioEnded = UI.uiElements.audioPlayer?.ended ?? false;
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
            stopGame("Player defeated");
            return;
        }
        if (UI.uiElements.audioPlayer?.ended && state.gameRunning) {
            stopGame("Song Finished");
            return;
        }
    }
}

// Use recorded audio data during replay
function updateAudioFromReplayData(currentTime) {
    if (!state.recordedAudioData || state.recordedAudioData.length === 0) {
        // If no recorded data, generate some fallback values
        state.audioData = state.audioData || {};
        state.audioData.smoothedIntensity = 0.3 + (Math.sin(currentTime * 0.2) * 0.1);
        state.audioData.smoothedBass = 0.3 + (Math.sin(currentTime * 0.3) * 0.15);
        state.audioData.smoothedTreble = 0.3 + (Math.sin(currentTime * 0.4) * 0.1);
        state.audioData.smoothedLowMid = 0.3 + (Math.sin(currentTime * 0.25) * 0.1);
        state.audioData.smoothedHighMid = 0.3 + (Math.sin(currentTime * 0.35) * 0.1);
        
        // Same for raw values
        state.audioData.average = 0.3 + (Math.sin(currentTime * 0.2) * 0.1);
        state.audioData.bass = 0.3 + (Math.sin(currentTime * 0.3) * 0.15);
        state.audioData.lowMid = 0.3 + (Math.sin(currentTime * 0.25) * 0.1);
        state.audioData.highMid = 0.3 + (Math.sin(currentTime * 0.35) * 0.1);
        state.audioData.treble = 0.3 + (Math.sin(currentTime * 0.4) * 0.1);
        state.audioData.overallIntensity = 0.3 + (Math.sin(currentTime * 0.3) * 0.15);
        return;
    }
    
    // Find the right data point
    let index = 0;
    while (index < state.recordedAudioData.length - 1 && 
           state.recordedAudioData[index + 1].t <= currentTime) {
        index++;
    }
    
    // Get the current and next audio data points
    const current = state.recordedAudioData[index];
    const next = index < state.recordedAudioData.length - 1 ? state.recordedAudioData[index + 1] : null;
    
    if (!current) return;
    
    // If we have a next point, interpolate between them
    if (next) {
        const alpha = (currentTime - current.t) / (next.t - current.t);
        
        // Interpolate smoothed values
        state.audioData.smoothedIntensity = THREE.MathUtils.lerp(current.smoothed.intensity, next.smoothed.intensity, alpha);
        state.audioData.smoothedBass = THREE.MathUtils.lerp(current.smoothed.bass, next.smoothed.bass, alpha);
        state.audioData.smoothedTreble = THREE.MathUtils.lerp(current.smoothed.treble, next.smoothed.treble, alpha);
        state.audioData.smoothedLowMid = THREE.MathUtils.lerp(current.smoothed.lowMid, next.smoothed.lowMid, alpha);
        state.audioData.smoothedHighMid = THREE.MathUtils.lerp(current.smoothed.highMid, next.smoothed.highMid, alpha);
        
        // Interpolate raw values
        state.audioData.average = THREE.MathUtils.lerp(current.raw.average, next.raw.average, alpha);
        state.audioData.bass = THREE.MathUtils.lerp(current.raw.bass, next.raw.bass, alpha);
        state.audioData.lowMid = THREE.MathUtils.lerp(current.raw.lowMid, next.raw.lowMid, alpha);
        state.audioData.highMid = THREE.MathUtils.lerp(current.raw.highMid, next.raw.highMid, alpha);
        state.audioData.treble = THREE.MathUtils.lerp(current.raw.treble, next.raw.treble, alpha);
        state.audioData.overallIntensity = THREE.MathUtils.lerp(current.raw.overallIntensity, next.raw.overallIntensity, alpha);
    } else {
        // If no next point, use current directly
        state.audioData.smoothedIntensity = current.smoothed.intensity;
        state.audioData.smoothedBass = current.smoothed.bass;
        state.audioData.smoothedTreble = current.smoothed.treble;
        state.audioData.smoothedLowMid = current.smoothed.lowMid;
        state.audioData.smoothedHighMid = current.smoothed.highMid;
        
        state.audioData.average = current.raw.average;
        state.audioData.bass = current.raw.bass;
        state.audioData.lowMid = current.raw.lowMid;
        state.audioData.highMid = current.raw.highMid;
        state.audioData.treble = current.raw.treble;
        state.audioData.overallIntensity = current.raw.overallIntensity;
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

// Load and play a shared replay from the database
export async function loadSharedReplay(replayData) {
    try {
        console.log("Loading shared replay:", replayData.id);
        
        // First, let's validate that we have all required data
        if (!replayData.audioUrl || !replayData.playerData || !replayData.bulletEvents || !replayData.gameSeed) {
            throw new Error("Shared replay data is incomplete");
        }
        
        // Load the audio from the URL
        const { audioPlayer } = UI.uiElements;
        if (!audioPlayer) {
            throw new Error("Audio player not found");
        }
        
        // Set up a promise to wait for audio to load
        const audioLoadPromise = new Promise((resolve, reject) => {
            audioPlayer.onloadedmetadata = () => resolve();
            audioPlayer.onerror = () => reject(new Error("Failed to load audio file"));
            
            // Set a timeout in case loading hangs
            setTimeout(() => reject(new Error("Audio loading timed out")), 30000);
        });
        
        // Set the audio source
        audioPlayer.src = replayData.audioUrl;
        
        // Wait for audio to load
        await audioLoadPromise;
        
        // Set up audio context
        const audioSetupResult = AUDIO.setupAudioContext(audioPlayer, UI.uiElements.startButton, UI.uiElements.overlayMessage);
        if (!audioSetupResult) {
            throw new Error("Failed to set up audio context");
        }
        
        // Update state with audio context
        state.audioContext = audioSetupResult.audioContext;
        state.analyser = audioSetupResult.analyser;
        state.source = audioSetupResult.source;
        state.dataArray = audioSetupResult.dataArray;
        
        // Apply settings from the replay
        if (replayData.settings) {
            state.settings = { ...replayData.settings };
        }
        
        // Set replay data
        state.replayData = replayData.playerData;
        state.bulletReplayEvents = replayData.bulletEvents;
        state.recordedAudioData = replayData.audioData;
        state.gameSeed = replayData.gameSeed;
        
        // Start replay mode
        state.replayMode = true;
        
        // Now use the existing replay start function
        proceedWithStart();
        
        return true;
    } catch (error) {
        console.error("Error loading shared replay:", error);
        UI.showOverlay(`Error loading replay: ${error.message}`);
        return false;
    }
}

function proceedWithStart() {
    console.log("Proceeding with game start...", state.replayMode ? "(Replay Mode)" : "(Normal Mode)");

    // Add explicit cleanup of any leftover bullets
    BULLET.cleanupBullets();

    // Make sure arrays are empty
    if (state.replayMode) {
        state.bullets = [];
    } else {
        state.bullets = [];
        state.replayActiveBullets = [];
    }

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
    
    // Complete bullet cleanup before changing replay mode
    BULLET.cleanupBullets();
    
    state.replayMode = false; // Turn off replay mode after cleanup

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

    // Display Overlay with message
    let message = reason;
    let showReplayOption = false;
    let showShareOption = false;
    
    if (wasRunning && !wasReplay && state.startTime > 0 && (reason === "Player defeated" || reason === "Song Finished")) {
        const finalTime = ((performance.now() - state.startTime) / 1000).toFixed(2);
        message = `${reason}! You survived for ${finalTime} seconds. Try again or watch the replay!`;
        showReplayOption = true; // Allow showing replay button
        showShareOption = true; // Allow sharing the replay
    } else if (reason === "Replay Finished" || reason === "Replay Exited") {
         message = `${reason}. Return to settings or start a new game.`;
         showReplayOption = true; // Allow watching the same replay again
    } else if (reason === "Audio Playback Error" || reason === "Audio Resume Failed") {
        message = `${reason}. Please check the audio file or browser permissions.`;
    } else if (reason === "Player defeated" || reason === "Song Finished") {
        // Handle cases where game ended but wasn't running properly or was a replay stopping early
        message = `${reason}! Try again!`;
        showReplayOption = state.replayData && state.replayData.length > 0; // Allow replay if data exists
        showShareOption = showReplayOption; // Allow sharing if replay data exists
    }
     else {
         message = `${reason}. Upload audio, adjust settings, and click Start.`;
    }
    
    UI.showOverlay(message, showReplayOption, showShareOption); // Pass flag to UI function
    UI.hideReplayControls(); // Ensure replay controls are hidden

    // Reset visuals immediately (health bar, vignette)
    UI.updateHealthVisuals(); // Reset vignette based on current (likely 0) health
    // Full game state reset happens in resetGameState() before next start
    console.log("Game stopped.");
}

export function resetGameState() {
    console.log("Resetting game state...");

    // Reset Timing and State Flags
    state.gameRunning = false;
    state.startTime = 0;
    state.elapsedTime = 0;
    state.lastFrameTime = 0;
    state.lastRegenTime = 0;
    state.difficultyFactor = 0;
    state.lastBulletSpawnTime = 0;
    state.lastPatternChangeTime = 0;

    // Reset Replay Indices
    state.replayIndex = 0;
    state.nextBulletEventIndex = 0;

    // Ensure a thorough bullet cleanup regardless of mode
    BULLET.cleanupBullets();

    // Make sure the bullets array is completely empty
    state.bullets = [];
    state.replayActiveBullets = [];

    // Clear replay data only if NOT starting a replay
    if (!state.replayMode) {
        state.replayData = [];
        state.bulletReplayEvents = [];
        state.recordedAudioData = [];
        console.log("Replay data cleared.");
    } else {
        console.log("Keeping existing replay data for replay mode.");
    }

    // Reset Player
    state.playerHealth = state.maxHealth;
    if (state.player) {
        // Reset position based on replay data if in replay mode and data exists
        if (state.replayMode && state.replayData && state.replayData.length > 0) {
            state.player.position.x = state.replayData[0].x;
            state.player.position.y = state.replayData[0].y;
            state.replayIndex = 0;
        } else {
            // Default start position
            state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
            state.player.position.x = 0;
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
    // BULLET.cleanupBullets(); // Use the dedicated cleanup function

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
    // Always check bullet collisions (now handles replay mode internally)
    const bulletDamage = BULLET.checkBulletCollisions();
    if (bulletDamage > 0 && !state.replayMode) {
        applyDamage(bulletDamage, 'bullet');
    }

    // Check Boss -> Player Collisions (only if player still alive and not in replay)
    if (state.playerHealth > 0 && !state.replayMode) {
        PLAYER.checkBossCollision(state.player, state.boss);
    }
}

// Centralized damage application to modify state
export function applyDamage(amount, source) {
    // Ignore damage during replay or if already dead
    if (state.replayMode || !state.player || state.playerHealth <= 0) return;

    state.playerHealth -= amount;
    state.playerHealth = Math.max(0, state.playerHealth); // Clamp health at 0

    // Trigger visual/audio feedback
    PLAYER.handlePlayerHit(); // Flash player color
    // UI Updates are now handled centrally in the game loop every frame
    // UI.updateHealthVisuals();
    // UI.updateGameStatsUI();

    // Apply camera shake
    const shakeIntensity = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_INTENSITY : CONFIG.CAMERA_SHAKE_BULLET_INTENSITY;
    const shakeDuration = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_DURATION : CONFIG.CAMERA_SHAKE_BULLET_DURATION;
    UTILS.shakeCamera(shakeIntensity, shakeDuration);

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

    // Set fixed size if game is running
    const width = state.gameRunning ? 640 : container.clientWidth;
    const height = state.gameRunning ? 480 : container.clientHeight;

    if (!width || !height) return; // Avoid resizing if dimensions are invalid

    state.renderer.setSize(width, height);

    // Update Orthographic Camera parameters
    const aspect = width / height;
    const frustumSize = 12; // Keep consistent frustum size
    state.camera.left = frustumSize * aspect / -2;
    state.camera.right = frustumSize * aspect / 2;
    state.camera.top = frustumSize / 2;
    state.camera.bottom = frustumSize / -2;
    state.camera.updateProjectionMatrix();

    // Reposition objects relative to the new camera view boundaries
    resetObjectPositions();

    // Update original camera pos used for shake reset
    originalCameraPos.set(state.camera.position.x, state.camera.position.y, state.camera.position.z);
    console.log("Window resized, camera updated to:", width, "x", height);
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

// --- Start the application ---
init();