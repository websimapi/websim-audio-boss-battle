// --- Imports ---
import * as THREE from 'three';
import * as CONFIG from './config.js';
import * as PLAYER from './player.js';
import * as BOSS from './boss.js';
import * as BULLET from './bullet.js';
import * as AUDIO from './audio.js';
import * as UI from './ui.js';
import * as UTILS from './utils.js';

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
    settings: { ...CONFIG.defaultSettings, ...CONFIG }, // Merge defaults and exported constants/functions if needed
};

// Store original camera position for shake reset
// Note: This is exported, maybe move into state? For now, keep it accessible for utils.js
export const originalCameraPos = new THREE.Vector3();

// --- Initialization ---
function init() {
    console.log("Initializing game...");
    // Cache elements first - this now includes error logging if elements are missing
    UI.cacheUIElements();

    // Check if critical elements were found before proceeding
    if (!UI.uiElements.gameContainer || !UI.uiElements.canvas) {
        console.error("Aborting initialization due to missing critical elements (check console logs).");
        // Optionally display a user-facing error message
        if (UI.uiElements.overlayMessage) {
             UI.uiElements.overlayMessage.textContent = "Initialization Error! Required elements missing. Check console (F12).";
             UI.uiElements.overlayMessage.style.color = 'red';
        }
        if (UI.uiElements.overlay) {
            UI.uiElements.overlay.style.display = 'flex'; // Ensure overlay is visible
        }
        return; // Stop initialization
    }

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
    try {
        state.renderer = new THREE.WebGLRenderer({
            canvas: UI.uiElements.canvas, // Use cached element
            antialias: true,
            alpha: true // Allow transparent background for CSS styles
        });
        state.renderer.setClearColor(0x000000, 0); // Transparent clear color
        state.renderer.setSize(UI.uiElements.gameContainer.clientWidth, UI.uiElements.gameContainer.clientHeight);
    } catch (error) {
        console.error("Failed to initialize WebGL Renderer:", error);
        // Display error to user
         if (UI.uiElements.overlayMessage) {
             UI.uiElements.overlayMessage.textContent = "Initialization Error! Could not create WebGL context. Your browser might not support it or it might be disabled.";
             UI.uiElements.overlayMessage.style.color = 'red';
        }
         if (UI.uiElements.overlay) {
            UI.uiElements.overlay.style.display = 'flex'; // Ensure overlay is visible
        }
        // Optionally try to disable WebGL-dependent features or stop entirely
        return; // Stop initialization
    }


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
    if (state.player) { // Ensure player exists before setting target based on it
         state.mouseTargetWorldPosition.set(0, state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5, 0);
    } else {
         state.mouseTargetWorldPosition.set(0,0,0); // Fallback if player creation failed
    }


    // Event Listeners (Add null checks for gameContainer)
    window.addEventListener('resize', onWindowResize, false);
    if (UI.uiElements.gameContainer) {
        UI.uiElements.gameContainer.addEventListener('mousemove', handleMouseMove, false);
        UI.uiElements.gameContainer.addEventListener('mouseleave', handleMouseLeave, false);
    } else {
        console.error("Cannot add mouse listeners: #game-container not found.");
    }
    UI.setupUIEventListeners(); // Setup listeners for UI elements (buttons, sliders, etc.)

    // Initial state update
    onWindowResize(); // Call once to set initial size and positions
    UI.showOverlay("Upload an audio file, adjust settings, and press Start!"); // Show initial overlay

    console.log("Initialization complete.");
}

// --- Game Loop ---
function gameLoop(timestamp) {
    if (!state.gameRunning) return; // Stop loop if game isn't running

    state.animationFrameId = requestAnimationFrame(gameLoop); // Continue the loop

    // --- Time Calculation ---
    const currentTime = performance.now();
    // Calculate deltaTime, avoiding large jumps on the first frame or after pauses
    const deltaTime = (state.lastFrameTime > 0) ? Math.min((currentTime - state.lastFrameTime) / 1000, 0.1) : 0.016; // Cap delta time
    state.lastFrameTime = currentTime;
    state.elapsedTime = (state.startTime > 0) ? (currentTime - state.startTime) / 1000 : 0;

    // --- Difficulty Calculation ---
    // Difficulty increases over time, influenced by base setting
    const effectiveElapsedTime = state.elapsedTime * state.settings.baseDifficulty;
    const timeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / (CONFIG.MAX_DIFFICULTY_TIME || 240), (CONFIG.DIFFICULTY_POWER_SCALE || 1.2))); // Add fallback defaults
    // Combine time difficulty with base difficulty
    state.difficultyFactor = timeDifficulty * (1 + (state.settings.baseDifficulty -1)*0.5) ; // Example combination
    state.difficultyFactor = Math.max(0, Math.min(2.0, state.difficultyFactor)); // Clamp difficulty factor (e.g., 0 to 2.0)


    // --- Audio Analysis ---
    if (state.analyser && state.dataArray && state.audioContext) { // Check if audio components are ready
        const audioDataRaw = AUDIO.getAudioIntensity(state.analyser, state.dataArray, state.audioContext);
        // Smooth audio data for less jittery gameplay responses
        const smoothingFactor = Math.min(1.0, deltaTime * 15); // Smoothing factor based on deltaTime
        state.audioData.smoothedIntensity = THREE.MathUtils.lerp(state.audioData.smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
        state.audioData.smoothedBass = THREE.MathUtils.lerp(state.audioData.smoothedBass, audioDataRaw.bass, smoothingFactor);
        state.audioData.smoothedTreble = THREE.MathUtils.lerp(state.audioData.smoothedTreble, audioDataRaw.treble, smoothingFactor);
        state.audioData.smoothedLowMid = THREE.MathUtils.lerp(state.audioData.smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
        state.audioData.smoothedHighMid = THREE.MathUtils.lerp(state.audioData.smoothedHighMid, audioDataRaw.highMid, smoothingFactor);
        // Keep raw data as well if needed
        state.audioData.average = audioDataRaw.average;
        state.audioData.bass = audioDataRaw.bass;
        state.audioData.lowMid = audioDataRaw.lowMid;
        state.audioData.highMid = audioDataRaw.highMid;
        state.audioData.treble = audioDataRaw.treble;
        state.audioData.overallIntensity = audioDataRaw.overallIntensity;
    } else {
        // Reset audio data if context/analyser not available
        Object.keys(state.audioData).forEach(key => state.audioData[key] = 0);
    }



    // --- Game Logic Updates ---
    // Add checks for player/boss existence
    if (state.player) PLAYER.updatePlayer(deltaTime, state.player, state.camera, state.renderer, state.mouseTargetWorldPosition);
    if (state.boss) BOSS.updateBoss(deltaTime, state.elapsedTime, state.boss, state.camera, state.renderer, state.bossLight);
    BULLET.updateBullets(deltaTime, state.elapsedTime); // Handles pattern switching and bullet movement/spawning/shader updates

    // --- Collision Detection ---
    checkCollisions(); // Handles both bullet-player and boss-player

    // --- Player State Updates ---
    const regenerated = PLAYER.handleRegeneration(currentTime); // Handle player health regeneration
    if (regenerated) UI.updateHealthVisuals(); // Update vignette if health changed

    // --- Visual Updates ---
    UI.updateGameStatsUI(); // Update health, time, intensity displays
    UI.updateEnvironmentVisuals(deltaTime); // Update background color, ambient light
    UTILS.applyCameraShake(currentTime); // Apply camera shake effect if active

    // --- Rendering ---
    if (state.renderer && state.scene && state.camera) { // Check if renderer/scene/camera exist
        state.renderer.render(state.scene, state.camera);
    }

    // --- Game Over Checks ---
    if (state.playerHealth <= 0 && state.gameRunning) {
        stopGame("Player defeated"); // Stop game if health is zero
        return; // Exit loop immediately
    }
    if (UI.uiElements.audioPlayer?.ended && state.gameRunning) {
        stopGame("Song Finished"); // Stop game if audio finished
        return; // Exit loop immediately
    }
}

// --- Game State Management Functions ---

export function startGame() {
    const { audioPlayer } = UI.uiElements; // uiElements is now potentially null if caching failed
    if (!audioPlayer) {
        console.error("Cannot start game: Audio player element not found.");
        UI.showOverlay("Error: Audio player missing. Please reload.");
        return;
    }
    if (!audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA) { // HAVE_METADATA (1) is usually enough to start trying setup
        console.error("Audio not ready.");
        UI.showOverlay("Audio not loaded or ready. Please upload a file.");
        // Attempt to trigger audio loading/setup again maybe?
        if (audioPlayer.src) {
             // If src exists but not ready, maybe try loading again or wait
             console.log("Audio src exists but not ready, state:", audioPlayer.readyState);
        } else {
             console.log("No audio src.");
        }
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
    } else if (state.audioContext.state === 'running') {
         proceedWithStart();
    } else {
        console.error("AudioContext is in an unexpected state:", state.audioContext.state);
        UI.showOverlay(`Audio Error (${state.audioContext.state}). Please reload.`);
    }
}

function proceedWithStart() {
    console.log("Proceeding with game start...");
    readAndApplySettings(); // Apply settings from UI just before start

    if (CONFIG.getEnabledPatternNames().length === 0) {
         console.error("Cannot start game: No bullet patterns selected.");
         UI.showOverlay("Please enable at least one bullet pattern in the settings.");
         return; // Prevent starting
    }

    console.log("Starting game with settings:", JSON.stringify(state.settings));
    console.log("Enabled patterns:", CONFIG.getEnabledPatternNames());

    resetGameState(); // Reset all game variables to initial state
    UI.hideOverlay(); // Hide the start menu/overlay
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
            // Ensure gameLoop isn't started if stopGame was called immediately after play() promise resolution
            if (state.gameRunning) {
                state.animationFrameId = requestAnimationFrame(gameLoop);
            } else {
                 console.log("Game was stopped before animation frame could start.");
            }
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
    // Check if already stopped OR if animation frame is already null
    if (!wasRunning && state.animationFrameId === null) {
        console.log("stopGame called but game already stopped.");
        // Ensure overlay is shown even if called when already stopped
        if (UI.uiElements.overlay?.style.display === 'none') {
            let message = `${reason}. Upload audio, adjust settings, and click Start.`;
             if (state.startTime > 0) { // Provide time if available
                 const finalTime = ((performance.now() - state.startTime) / 1000).toFixed(2);
                 message = `${reason}! You survived for ${finalTime} seconds. Try again!`;
             }
             UI.showOverlay(message);
        }
        return;
    }

    state.gameRunning = false; // Set flag to stop the loop *first*

    // Stop the animation loop
    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = null; // Set to null *after* cancelling
        console.log("Animation frame cancelled.");
    } else {
        console.log("No active animation frame to cancel.");
    }


    // Pause and reset audio
    const { audioPlayer } = UI.uiElements;
    if (audioPlayer) {
        if (!audioPlayer.paused) {
            audioPlayer.pause();
            console.log("Audio paused.");
        }
        // Resetting currentTime can sometimes cause issues if done immediately after pause
        // or if the audio source is changed/removed later. Resetting in resetGameState or start might be safer.
        // audioPlayer.currentTime = 0;
        // console.log("Audio player time reset to 0.");
    } else {
        console.warn("Audio player not found during stopGame.");
    }

    // Display Overlay with message
    let message = reason;
    if (wasRunning && state.startTime > 0) {
        const finalTime = ((performance.now() - state.startTime) / 1000).toFixed(2);
        message = `${reason}! You survived for ${finalTime} seconds. Try again!`;
    } else if (reason === "Audio Playback Error" || reason === "Audio Resume Failed") {
        message = `${reason}. Please check the audio file or browser permissions.`;
    } else {
         message = `${reason}. Upload audio, adjust settings, and click Start.`;
    }
    // Ensure UI elements exist before showing overlay
     if (UI.uiElements.overlay && UI.uiElements.overlayMessage && UI.uiElements.gameContainer) {
         UI.showOverlay(message);
     } else {
         console.error("Cannot show overlay - UI elements missing.");
         alert(message); // Fallback alert
     }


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

     // Reset Player state based on *current* settings
    state.maxHealth = state.settings.startHealth; // Ensure maxHealth reflects latest setting
    state.playerHealth = state.maxHealth;
    if (state.player && state.camera) { // Check camera exists for positioning
        state.player.position.set(0, state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5, 0);
        state.player.rotation.set(0, 0, 0);
        if (state.player.material) { // Check material exists
             state.player.material.color.set(CONFIG.PLAYER_COLOR_NORMAL);
        }
        state.player.visible = true;
        state.player.userData = { lastBossDamageTime: 0 }; // Reset collision cooldown
        state.mouseTargetWorldPosition.copy(state.player.position); // Reset mouse target
    } else if (state.player) {
         // Fallback if camera doesn't exist somehow
         state.player.position.set(0, -5, 0); // Approx bottom
         state.mouseTargetWorldPosition.copy(state.player.position);
    }


    // Reset Boss
    if (state.boss && state.camera) { // Check camera exists
        state.boss.position.set(0, state.camera.top - 1.5, 0);
        state.boss.scale.set(1, 1, 1);
        state.boss.rotation.set(0, 0, 0);
        state.boss.visible = true;
        if (state.boss.material instanceof THREE.MeshStandardMaterial) {
            state.boss.material.color.setHex(CONFIG.BOSS_COLOR_BASE);
            state.boss.material.emissive.setHex(CONFIG.BOSS_COLOR_BASE);
            state.boss.material.emissiveIntensity = 0.2;
        } else if (state.boss.material) {
             // Fallback for other material types if needed
             state.boss.material.color?.setHex(CONFIG.BOSS_COLOR_BASE);
        }
        state.boss.userData = { lastAvg: 0 }; // Reset smoothed average
    } else if (state.boss) {
        // Fallback if camera doesn't exist
        state.boss.position.set(0, 5, 0); // Approx top
    }

    // Reset Bullets
    BULLET.cleanupBullets(); // Use the dedicated cleanup function

    // Reset Lighting
    if (state.bossLight) {
        state.bossLight.intensity = 0; // Turn off boss light
        if (state.boss) state.bossLight.position.copy(state.boss.position).setZ(2);
    }
    if (state.ambientLight) {
        state.ambientLight.intensity = 1.0; // Reset ambient light intensity
        state.ambientLight.color.setHex(0x404060); // Reset ambient light color
    }

    // Reset Effects State
    state.cameraShakeDuration = 0;
    state.cameraShakeIntensity = 0;
    state.cameraShakeStartTime = 0;
    // Reset camera position immediately only if camera exists
    if (state.camera) {
         state.camera.position.copy(originalCameraPos);
         // Ensure originalCameraPos is also correct
         if (!originalCameraPos.equals(state.camera.position)) {
            originalCameraPos.copy(state.camera.position);
         }
    }


    // Reset Pattern State
    const enabledPatterns = CONFIG.getEnabledPatternNames();
    state.currentBulletPattern = enabledPatterns.length > 0 ? enabledPatterns[0] : 'randomSpread'; // Reset to first enabled or default
    state.spiralAngle = 0;
    state.wallDirection = Math.random() > 0.5 ? 1 : -1;

    // Reset Input State
    Object.keys(state.keys).forEach(key => state.keys[key] = false);
    state.mousePosition.set(0, 0);

    // Reset Audio Player Position
    const { audioPlayer } = UI.uiElements;
    if (audioPlayer && audioPlayer.readyState > 0) { // Check readyState before setting currentTime
        try {
         audioPlayer.currentTime = 0;
         console.log("Audio currentTime reset to 0.");
        } catch (e) {
             console.warn("Could not reset audio currentTime:", e);
        }
    }

    // Reset UI Display (Stats)
    UI.updateGameStatsUI(); // Update displays to show 0 time, initial health etc.
    UI.updateHealthVisuals(); // Reset vignette effect

    console.log("Game state reset complete.");
}

// --- Event Handlers ---
function handleKeyDown(event) {
    if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
     if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
    // Check necessary components exist
    if (state.settings.controlScheme === 'mouse' && state.gameRunning && state.camera && state.player && UI.uiElements.gameContainer) {
        const rect = UI.uiElements.gameContainer.getBoundingClientRect();
        // Convert mouse coordinates from screen space to NDC (-1 to +1)
        state.mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        state.mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        // Convert NDC to World Coordinates
        const targetPosNDC = new THREE.Vector3(state.mousePosition.x, state.mousePosition.y, 0.5); // z=0.5 is mid-way in clip space
        targetPosNDC.unproject(state.camera);

        // Clamp target position within game boundaries
        const playerRadius = CONFIG.PLAYER_RADIUS ?? 0.15; // Use fallback
        const minX = state.camera.left + playerRadius;
        const maxX = state.camera.right - playerRadius;
        const minY = state.camera.bottom + playerRadius;
        const maxY = state.camera.top - playerRadius;

        state.mouseTargetWorldPosition.x = Math.max(minX, Math.min(maxX, targetPosNDC.x));
        state.mouseTargetWorldPosition.y = Math.max(minY, Math.min(maxY, targetPosNDC.y));
        state.mouseTargetWorldPosition.z = state.player.position.z; // Keep player's z-depth
    }
}

function handleMouseLeave() {
    // When mouse leaves, set the target to the player's current position
    // This prevents the player from snapping back if using mouse controls
     if (state.settings.controlScheme === 'mouse' && state.player) {
        state.mouseTargetWorldPosition.copy(state.player.position);
    }
}

function onWindowResize() {
    const container = UI.uiElements.gameContainer;
    // Check all required components exist
    if (!container || !state.renderer || !state.camera) {
         console.warn("Cannot resize - missing container, renderer, or camera.");
         return;
    }


    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    // Check for valid dimensions
    if (!containerWidth || !containerHeight) {
        console.warn("Cannot resize - container has zero dimensions.");
        return;
    }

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
    originalCameraPos.copy(state.camera.position);
    console.log(`Window resized: ${containerWidth}x${containerHeight}, Camera L/R/T/B: ${state.camera.left.toFixed(1)}/${state.camera.right.toFixed(1)}/${state.camera.top.toFixed(1)}/${state.camera.bottom.toFixed(1)}`);
}

function resetObjectPositions() {
    // Check required objects exist
    if (!state.camera) {
        console.warn("Cannot reset object positions - camera missing.");
        return;
    }
     // Place player near the bottom
    if (state.player) {
        state.player.position.y = state.camera.bottom + (CONFIG.PLAYER_RADIUS ?? 0.15) + 0.5;
        state.player.position.x = 0; // Center horizontally initially
        // Also reset mouse target to new player position
        state.mouseTargetWorldPosition.copy(state.player.position);
    }
    // Place boss near the top
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0; // Center horizontally initially
        // Update boss light position if boss exists
         if (state.bossLight) {
             state.bossLight.position.copy(state.boss.position).setZ(2);
         }
    }

}

// --- Start the application ---
// Wrap init in a DOMContentLoaded listener for extra safety,
// although script at end of body should be sufficient.
document.addEventListener('DOMContentLoaded', () => {
    init();
});