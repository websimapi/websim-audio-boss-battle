// --- Imports ---
import * as THREE from 'three';
import * as CONFIG from './config.js';
import * as PLAYER from './player.js';
import * as BOSS from './boss.js';
import * as BULLET from './bullet.js';
import * as AUDIO from './audio.js';
import * as UI from './ui.js';
import * as UTILS from './utils.js';

// Add the websim socket support
let room;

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

    // Song and Replay Sharing
    songId: null,            // ID of the uploaded song in database
    songTitle: null,         // Title of the song extracted from file
    songUrl: null,           // URL to the uploaded song
    lastReplayId: null,      // ID of the last shared replay
    isSharedReplay: false,   // Are we playing someone else's replay?
    sharedSettings: null,    // Settings from a shared replay we're playing
    recordsInitialized: false, // Flag to track if we've initialized room
};

// Store original camera position for shake reset
export const originalCameraPos = new THREE.Vector3();

// Initialize WebsimSocket for room functionality
function initRoomIfNeeded() {
    if (!room && !state.recordsInitialized) {
        try {
            room = new WebsimSocket();
            state.recordsInitialized = true;
            console.log("Room initialized for replay sharing");
        } catch (error) {
            console.error("Failed to initialize room:", error);
        }
    }
    return !!room;
}

// --- Initialization ---
function init() {
    console.log("Initializing game...");
    UI.cacheUIElements(); // Get references to all UI elements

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

    // Initialize room connectivity
    initRoomIfNeeded();

    // Add event listeners for new buttons
    document.getElementById('gallery-button')?.addEventListener('click', openGallery);
    document.getElementById('share-replay-button')?.addEventListener('click', shareReplay);
    document.getElementById('close-gallery-button')?.addEventListener('click', closeGallery);
    document.getElementById('close-replay-details-button')?.addEventListener('click', closeReplayDetails);
    document.getElementById('play-shared-replay-button')?.addEventListener('click', playSharedReplay);
    document.getElementById('try-this-song-button')?.addEventListener('click', trySharedSong);

    // Tab navigation in gallery
    document.querySelectorAll('.tab-button').forEach(button => {
        button.addEventListener('click', () => {
            // Set active tab
            document.querySelectorAll('.tab-button').forEach(b => b.classList.remove('active'));
            button.classList.add('active');

            // Show corresponding tab content
            const tabId = button.dataset.tab;
            document.querySelectorAll('.tab-content').forEach(tab => {
                tab.style.display = tab.id === `${tabId}-tab` ? 'block' : 'none';
            });

            // Load content for the active tab
            if (tabId === 'replays') {
                loadGalleryReplays();
            } else if (tabId === 'my-replays') {
                loadMyReplays();
            }
        });
    });

    // Sort select change
    document.getElementById('sort-select')?.addEventListener('change', (e) => {
        loadGalleryReplays(e.target.value);
    });

    // Initial state update
    onWindowResize(); // Call once to set initial size and positions
    UI.showOverlay("Upload an audio file, adjust settings, and press Start!"); // Show initial overlay
    UI.hideReplayControls(); // Ensure replay controls are hidden initially

    console.log("Initialization complete with gallery support.");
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
    state.difficultyFactor = timeDifficulty * (1 + (state.settings.baseDifficulty - 1) * 0.5); // Example combination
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
        checkCollisions();
    }

    // --- Visual Updates (Run in both modes) ---
    UI.updateGameStatsUI(); // Update health display, time, etc.
    UI.updateHealthVisuals(); // Update vignette based on current state.playerHealth
    UI.updateEnvironmentVisuals(deltaTime); // Update background, lights
    UTILS.applyCameraShake(currentTime); // Apply camera shake effect (internally skips if replayMode)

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
        message = `${reason}! You survived for ${finalTime} seconds. Try again, watch the replay, or share your performance!`;
        showReplayOption = true; // Allow showing replay button
        showShareOption = true; // Allow showing share button
    } else if (reason === "Replay Finished" || reason === "Replay Exited") {
        message = `${reason}. Return to settings or start a new game.`;
        showReplayOption = true; // Allow watching the same replay again
    } else if (reason === "Audio Playback Error" || reason === "Audio Resume Failed") {
        message = `${reason}. Please check the audio file or browser permissions.`;
    } else if (reason === "Player defeated" || reason === "Song Finished") {
        // Handle cases where game ended but wasn't running properly or was a replay stopping early
        message = `${reason}! Try again!`;
        showReplayOption = state.replayData && state.replayData.length > 0; // Allow replay if data exists
    } else {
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

// --- Audio Upload Enhancement ---
async function handleAudioUpload(event) {
    const file = event.target.files[0];
    const { audioPlayer, loadingMessage, startButton, overlayMessage } = UI.uiElements;

    if (!audioPlayer || !loadingMessage || !startButton || !overlayMessage) return;

    if (file) {
        loadingMessage.style.display = 'block';
        startButton.disabled = true;
        overlayMessage.textContent = "Loading audio...";

        // Clean up previous audio object URL
        if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioPlayer.src);
        }

        try {
            // Extract song title from filename
            state.songTitle = file.name.replace(/\.[^/.]+$/, ""); // Remove extension

            // Create local object URL for immediate playback
            const objectURL = URL.createObjectURL(file);
            audioPlayer.src = objectURL;

            // Store the audio file for potential upload later
            state.audioFile = file;
            state.songId = null; // Reset song ID when a new file is uploaded
            state.songUrl = null;

            // Rest of the existing audio loading code...
            audioPlayer.onloadedmetadata = () => {
                // Attempt to setup/reuse the audio context
                const audioSetupResult = AUDIO.setupAudioContext(audioPlayer, startButton, overlayMessage);

                if (audioSetupResult) {
                    // Update game state with the new context details
                    state.audioContext = audioSetupResult.audioContext;
                    state.analyser = audioSetupResult.analyser;
                    state.source = audioSetupResult.source;
                    state.dataArray = audioSetupResult.dataArray;

                    startButton.disabled = !UI.validatePatternSelection(); // Check pattern selection validity
                    overlayMessage.textContent = `Ready to play: ${file.name}`;
                    console.log("Audio loaded and context ready:", file.name);
                } else {
                    // Handle failure in initializeAudio
                    overlayMessage.textContent = "Error initializing audio processing. Please try another file or reload.";
                    startButton.disabled = true;
                }
                loadingMessage.style.display = 'none';
            };

            audioPlayer.onerror = (e) => {
                console.error("Audio loading error:", e);
                alert("Error loading audio file. It might be corrupted or an unsupported format.");
                loadingMessage.style.display = 'none';
                overlayMessage.textContent = "Error loading audio. Please try another file.";
                startButton.disabled = true;
                if (UI.uiElements.audioUpload) UI.uiElements.audioUpload.value = null;
                // Clean up blob URL on error too
                if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                    URL.revokeObjectURL(audioPlayer.src);
                    audioPlayer.src = '';
                }
                // Ensure audio context is reset if it failed during setup previously
                AUDIO.closeAudioContext();
                state.audioContext = null;
                state.analyser = null;
                state.source = null;
                state.dataArray = null;
            };

        } catch (error) {
            console.error("Error processing uploaded file:", error);
            loadingMessage.style.display = 'none';
            overlayMessage.textContent = "Error processing audio file.";
            startButton.disabled = true;
        }
    } else {
        // Existing code for when no file is selected...
    }
}

// --- Database Functions ---

// Upload song to blob storage and save to database
async function uploadSong() {
    if (!state.audioFile || !state.songTitle) {
        console.error("No audio file or title available for upload");
        return null;
    }

    try {
        initRoomIfNeeded();

        // Upload to blob storage
        const uploadUrl = await window.websim.upload(state.audioFile);
        console.log("Song uploaded to:", uploadUrl);

        // Create song record in database
        const song = await room.collection('audio_boss_song').create({
            title: state.songTitle,
            url: uploadUrl,
            duration: UI.uiElements.audioPlayer?.duration || 0
        });

        console.log("Song saved to database:", song);
        state.songId = song.id;
        state.songUrl = uploadUrl;

        return song;
    } catch (error) {
        console.error("Error uploading song:", error);
        return null;
    }
}

// Save replay to database
async function saveReplayToDatabase() {
    if (!state.replayData || state.replayData.length === 0) {
        console.error("No replay data to save");
        return null;
    }

    try {
        // Make sure we have a song record
        if (!state.songId) {
            const song = await uploadSong();
            if (!song) {
                throw new Error("Failed to upload song");
            }
        }

        initRoomIfNeeded();

        // Create settings string for matching similar replays
        const settingsKey = generateSettingsKey();

        // Save replay data
        const replay = await room.collection('audio_boss_replay').create({
            song_id: state.songId,
            replay_data: JSON.stringify(state.replayData),
            settings: JSON.stringify(state.settings),
            settings_key: settingsKey,
            time_survived: state.elapsedTime,
            seed: state.gameSeed,
            enabled_patterns: JSON.stringify(CONFIG.getEnabledPatternNames())
        });

        console.log("Replay saved to database:", replay);
        state.lastReplayId = replay.id;

        // Save score
        await room.collection('audio_boss_score').create({
            replay_id: replay.id,
            song_id: state.songId,
            settings_key: settingsKey,
            time_survived: state.elapsedTime
        });

        return replay;
    } catch (error) {
        console.error("Error saving replay:", error);
        return null;
    }
}

// Generate a settings key to match similar game configurations
function generateSettingsKey() {
    // Create a string that represents the game configuration
    // This will be used to find other players with the same settings
    return [
        state.settings.baseDifficulty.toFixed(1),
        state.settings.bulletDensity.toFixed(1),
        state.settings.patternComplexity.toFixed(1),
        state.settings.startHealth,
        state.settings.regenMultiplier.toFixed(1),
        CONFIG.getEnabledPatternNames().sort().join(',')
    ].join('|');
}

// --- Gallery Functions ---
function openGallery() {
    const galleryModal = document.getElementById('gallery-modal');
    if (galleryModal) {
        // Load gallery content
        loadGalleryReplays();

        // Show the modal
        galleryModal.style.display = 'flex';
    }
}

function closeGallery() {
    const galleryModal = document.getElementById('gallery-modal');
    if (galleryModal) {
        galleryModal.style.display = 'none';
    }
}

async function loadGalleryReplays(sortOption = 'newest') {
    const galleryItems = document.getElementById('gallery-items');
    if (!galleryItems) return;

    // Show loading
    galleryItems.innerHTML = `
        <div class="loading-gallery">
            <div class="spinner"></div> Loading gallery...
        </div>
    `;

    try {
        initRoomIfNeeded();

        // Get replays from database
        let replays = await room.collection('audio_boss_replay').getList();

        // Sort based on option
        if (sortOption === 'newest') {
            // Already sorted by created_at desc
        } else if (sortOption === 'best') {
            replays.sort((a, b) => b.time_survived - a.time_survived);
        } else if (sortOption === 'popular') {
            // We'd need a play count field, for now use as a placeholder
            replays.sort((a, b) => b.created_at.localeCompare(a.created_at));
        }

        if (replays.length === 0) {
            galleryItems.innerHTML = `<p class="no-items">No replays found. Be the first to share one!</p>`;
            return;
        }

        // Build HTML for gallery items
        let html = '';
        for (const replay of replays) {
            // Try to parse settings
            let settings = { baseDifficulty: 1.0, bulletDensity: 1.0, patternComplexity: 1.0 };
            try {
                settings = JSON.parse(replay.settings);
            } catch (e) {
                console.warn("Failed to parse settings for replay:", replay.id);
            }

            html += `
                <div class="gallery-item" data-id="${replay.id}">
                    <div class="gallery-item-image with-waveform">
                        <div class="waveform"></div>
                    </div>
                    <div class="gallery-item-info">
                        <h4 class="gallery-item-title">${replay.title || "Untitled Song"}</h4>
                        <p class="gallery-item-user">
                            <img src="https://images.websim.ai/avatar/${replay.username}" alt="${replay.username}">
                            ${replay.username}
                        </p>
                        <div class="gallery-item-stats">
                            <div class="stat">
                                <span class="stat-value">${replay.time_survived.toFixed(2)}</span>
                                <span>seconds</span>
                            </div>
                            <div class="stat">
                                <span class="stat-value">${settings.baseDifficulty.toFixed(1)}</span>
                                <span>difficulty</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }

        galleryItems.innerHTML = html;

        // Add click events to gallery items
        document.querySelectorAll('.gallery-item').forEach(item => {
            item.addEventListener('click', () => {
                const replayId = item.dataset.id;
                openReplayDetails(replayId);
            });
        });

    } catch (error) {
        console.error("Error loading gallery replays:", error);
        galleryItems.innerHTML = `<p class="error">Error loading replays. Please try again later.</p>`;
    }
}

async function loadMyReplays() {
    const myGalleryItems = document.getElementById('my-gallery-items');
    if (!myGalleryItems) return;

    myGalleryItems.innerHTML = `
        <div class="loading-gallery">
            <div class="spinner"></div> Loading your replays...
        </div>
    `;

    try {
        initRoomIfNeeded();

        // Get only the current user's replays
        let replays = await room.collection('audio_boss_replay').getList();

        // This will only return the current user's replays due to permission filtering
        if (replays.length === 0) {
            myGalleryItems.innerHTML = `<p class="no-items">You haven't shared any replays yet.</p>`;
            return;
        }

        // Build HTML for gallery items (similar to loadGalleryReplays)
        let html = '';
        for (const replay of replays) {
            // Try to parse settings
            let settings = { baseDifficulty: 1.0, bulletDensity: 1.0, patternComplexity: 1.0 };
            try {
                settings = JSON.parse(replay.settings);
            } catch (e) {
                console.warn("Failed to parse settings for replay:", replay.id);
            }

            html += `
                <div class="gallery-item" data-id="${replay.id}">
                    <div class="gallery-item-image with-waveform">
                        <div class="waveform"></div>
                    </div>
                    <div class="gallery-item-info">
                        <h4 class="gallery-item-title">${replay.title || "Untitled Song"}</h4>
                        <div class="gallery-item-stats">
                            <div class="stat">
                                <span class="stat-value">${replay.time_survived.toFixed(2)}</span>
                                <span>seconds</span>
                            </div>
                            <div class="stat">
                                <span class="stat-value">${settings.baseDifficulty.toFixed(1)}</span>
                                <span>difficulty</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }

        myGalleryItems.innerHTML = html;

        // Add click events to gallery items
        document.querySelectorAll('#my-gallery-items .gallery-item').forEach(item => {
            item.addEventListener('click', () => {
                const replayId = item.dataset.id;
                openReplayDetails(replayId);
            });
        });

    } catch (error) {
        console.error("Error loading my replays:", error);
        myGalleryItems.innerHTML = `<p class="error">Error loading your replays. Please try again later.</p>`;
    }
}

async function openReplayDetails(replayId) {
    const replayDetailsModal = document.getElementById('replay-details-modal');
    if (!replayDetailsModal) return;

    try {
        initRoomIfNeeded();

        // Get replay details
        const replay = await room.collection('audio_boss_replay').get(replayId);
        if (!replay) {
            console.error("Replay not found:", replayId);
            return;
        }

        // Get song details
        let song = await room.collection('audio_boss_song').get(replay.song_id);
        if (!song) {
            console.error("Song not found for replay:", replay.song_id);
            song = { title: "Unknown Song" };
        }

        // Parse settings
        let settings = { baseDifficulty: 1.0, bulletDensity: 1.0, patternComplexity: 1.0 };
        try {
            settings = JSON.parse(replay.settings);
        } catch (e) {
            console.warn("Failed to parse settings for replay:", replay.id);
        }

        // Update modal content
        document.getElementById('replay-song-title').textContent = song.title || "Untitled Song";
        document.getElementById('replay-username').textContent = replay.username;
        document.getElementById('replay-time').textContent = replay.time_survived.toFixed(2) + "s";
        document.getElementById('replay-difficulty').textContent = settings.baseDifficulty.toFixed(1);
        document.getElementById('replay-density').textContent = settings.bulletDensity.toFixed(1);
        document.getElementById('replay-complexity').textContent = settings.patternComplexity.toFixed(1);

        // Store selected replay for play button
        state.selectedReplay = replay;
        state.selectedSong = song;

        // Get leaderboard data
        await loadLeaderboard(replay.settings_key, replay.song_id, replay.username);

        // Show the modal
        replayDetailsModal.style.display = 'flex';

    } catch (error) {
        console.error("Error loading replay details:", error);
        alert("Error loading replay details. Please try again later.");
    }
}

function closeReplayDetails() {
    const replayDetailsModal = document.getElementById('replay-details-modal');
    if (replayDetailsModal) {
        replayDetailsModal.style.display = 'none';
    }
}

async function loadLeaderboard(settingsKey, songId, highlightUsername) {
    const leaderboardElement = document.getElementById('leaderboard');
    if (!leaderboardElement) return;

    leaderboardElement.innerHTML = `
        <div class="loading-gallery">
            <div class="spinner"></div> Loading leaderboard...
        </div>
    `;

    try {
        initRoomIfNeeded();

        // Get scores with the same settings key and song
        let scores = await room.collection('audio_boss_score')
            .filter({ settings_key: settingsKey, song_id: songId })
            .getList();

        // Sort by time survived (descending)
        scores.sort((a, b) => b.time_survived - a.time_survived);

        // Limit to top scores
        scores = scores.slice(0, 10);

        if (scores.length === 0) {
            leaderboardElement.innerHTML = `<p class="no-items">No scores recorded for this song and settings yet.</p>`;
            return;
        }

        // Build HTML for leaderboard
        let html = '';
        for (let i = 0; i < scores.length; i++) {
            const score = scores[i];
            const rank = i + 1;
            const rankClass = rank <= 3 ? `top-${rank}` : '';
            const isHighlighted = score.username === highlightUsername;

            html += `
                <div class="leaderboard-entry ${isHighlighted ? 'highlight' : ''}">
                    <div class="rank ${rankClass}">${rank}</div>
                    <div class="player-info">
                        <img class="player-avatar" src="https://images.websim.ai/avatar/${score.username}" alt="${score.username}">
                        <span class="player-name">${score.username}</span>
                    </div>
                    <div class="score">${score.time_survived.toFixed(2)}s</div>
                </div>
            `;
        }

        leaderboardElement.innerHTML = html;

    } catch (error) {
        console.error("Error loading leaderboard:", error);
        leaderboardElement.innerHTML = `<p class="error">Error loading leaderboard. Please try again later.</p>`;
    }
}

// --- Replay Sharing Functions ---
async function shareReplay() {
    if (!state.replayData || state.replayData.length === 0) {
        alert("No replay data available to share.");
        return;
    }

    // Disable button while sharing
    const shareButton = document.getElementById('share-replay-button');
    if (shareButton) {
        shareButton.disabled = true;
        shareButton.innerHTML = `
            <div class="spinner"></div> Sharing...
        `;
    }

    try {
        const replay = await saveReplayToDatabase();

        if (replay) {
            alert("Replay shared successfully! It's now available in the gallery.");

            // Show success message on share button briefly
            if (shareButton) {
                shareButton.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
                        <path d="M10.0007 15.1709L19.1931 5.97852L20.6073 7.39273L10.0007 17.9993L3.63672 11.6354L5.05093 10.2212L10.0007 15.1709Z"></path>
                    </svg>
                    Shared!
                `;

                // Reset button after a delay
                setTimeout(() => {
                    shareButton.innerHTML = `
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M13.1202 17.0228L8.92129 14.7324C8.19135 15.5125 7.15261 16 6 16C3.79086 16 2 14.2091 2 12C2 9.79086 3.79086 8 6 8C7.15255 8 8.19125 8.48746 8.92118 9.26746L13.1202 6.97713C13.0417 6.66441 13 6.33707 13 6C13 3.79086 14.7909 2 17 2C19.2091 2 21 3.79086 21 6C21 8.20914 19.2091 10 17 10C15.8474 10 14.8087 9.51251 14.0787 8.73246L9.87977 11.0228C9.9583 11.3355 10 11.6629 10 12C10 12.3371 9.9583 12.6644 9.87977 12.9771L14.0788 15.2675C14.8087 14.4875 15.8474 14 17 14C19.2091 14 21 15.7909 21 18C21 20.2091 19.2091 22 17 22C14.7909 22 13 20.2091 13 18C13 17.6629 13.0417 17.3355 13.1202 17.0228ZM6 14C7.10457 14 8 13.1046 8 12C8 10.8954 7.10457 10 6 10C4.89543 10 4 10.8954 4 12C4 13.1046 4.89543 14 6 14ZM17 8C18.1046 8 19 7.10457 19 6C19 4.89543 18.1046 4 17 4C15.8954 4 15 4.89543 15 6C15 7.10457 15.8954 8 17 8ZM17 20C18.1046 20 19 19.1046 19 18C19 16.8954 18.1046 16 17 16C15.8954 16 15 16.8954 15 18C15 19.1046 15.8954 20 17 20Z"></path></svg>
                    Share Replay
                `;
                shareButton.disabled = false;
            }, 2000);
        } else {
            alert("Failed to share replay. Please try again later.");

            // Reset button
            if (shareButton) {
                shareButton.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M13.1202 17.0228L8.92129 14.7324C8.19135 15.5125 7.15261 16 6 16C3.79086 16 2 14.2091 2 12C2 9.79086 3.79086 8 6 8C7.15255 8 8.19125 8.48746 8.92118 9.26746L13.1202 6.97713C13.0417 6.66441 13 6.33707 13 6C13 3.79086 14.7909 2 17 2C19.2091 2 21 3.79086 21 6C21 8.20914 19.2091 10 17 10C15.8474 10 14.8087 9.51251 14.0787 8.73246L9.87977 11.0228C9.9583 11.3355 10 11.6629 10 12C10 12.3371 9.9583 12.6644 9.87977 12.9771L14.0788 15.2675C14.8087 14.4875 15.8474 14 17 14C19.2091 14 21 15.7909 21 18C21 20.2091 19.2091 22 17 22C14.7909 22 13 20.2091 13 18C13 17.6629 13.0417 17.3355 13.1202 17.0228ZM6 14C7.10457 14 8 13.1046 8 12C8 10.8954 7.10457 10 6 10C4.89543 10 4 10.8954 4 12C4 13.1046 4.89543 14 6 14ZM17 8C18.1046 8 19 7.10457 19 6C19 4.89543 18.1046 4 17 4C15.8954 4 15 4.89543 15 6C15 7.10457 15.8954 8 17 8ZM17 20C18.1046 20 19 19.1046 19 18C19 16.8954 18.1046 16 17 16C15.8954 16 15 16.8954 15 18C15 19.1046 15.8954 20 17 20Z"></path></svg>
                    Share Replay
                `;
                shareButton.disabled = false;
            }
        } else {
            alert("Failed to share replay. Please try again later.");

            // Reset button
            if (shareButton) {
                shareButton.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M13.1202 17.0228L8.92129 14.7324C8.19135 15.5125 7.15261 16 6 16C3.79086 16 2 14.2091 2 12C2 9.79086 3.79086 8 6 8C7.15255 8 8.19125 8.48746 8.92118 9.26746L13.1202 6.97713C13.0417 6.66441 13 6.33707 13 6C13 3.79086 14.7909 2 17 2C19.2091 2 21 3.79086 21 6C21 8.20914 19.2091 10 17 10C15.8474 10 14.8087 9.51251 14.0787 8.73246L9.87977 11.0228C9.9583 11.3355 10 11.6629 10 12C10 12.3371 9.9583 12.6644 9.87977 12.9771L14.0788 15.2675C14.8087 14.4875 15.8474 14 17 14C19.2091 14 21 15.7909 21 18C21 20.2091 19.2091 22 17 22C14.7909 22 13 20.2091 13 18C13 17.6629 13.0417 17.3355 13.1202 17.0228ZM6 14C7.10457 14 8 13.1046 8 12C8 10.8954 7.10457 10 6 10C4.89543 10 4 10.8954 4 12C4 13.1046 4.89543 14 6 14ZM17 8C18.1046 8 19 7.10457 19 6C19 4.89543 18.1046 4 17 4C15.8954 4 15 4.89543 15 6C15 7.10457 15.8954 8 17 8ZM17 20C18.1046 20 19 19.1046 19 18C19 16.8954 18.1046 16 17 16C15.8954 16 15 16.8954 15 18C15 19.1046 15.8954 20 17 20Z"></path></svg>
                    Share Replay
                `;
                shareButton.disabled = false;
            }
        }
    } catch (error) {
        console.error("Error sharing replay:", error);
        alert("Error sharing replay: " + error.message);

        // Reset button
        if (shareButton) {
            shareButton.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M13.1202 17.0228L8.92129 14.7324C8.19135 15.5125 7.15261 16 6 16C3.79086 16 2 14.2091 2 12C2 9.79086 3.79086 8 6 8C7.15255 8 8.19125 8.48746 8.92118 9.26746L13.1202 6.97713C13.0417 6.66441 13 6.33707 13 6C13 3.79086 14.7909 2 17 2C19.2091 2 21 3.79086 21 6C21 8.20914 19.2091 10 17 10C15.8474 10 14.8087 9.51251 14.0787 8.73246L9.87977 11.0228C9.9583 11.3355 10 11.6629 10 12C10 12.3371 9.9583 12.6644 9.87977 12.9771L14.0788 15.2675C14.8087 14.4875 15.8474 14 17 14C19.2091 14 21 15.7909 21 18C21 20.2091 19.2091 22 17 22C14.7909 22 13 20.2091 13 18C13 17.6629 13.0417 17.3355 13.1202 17.0228ZM6 14C7.10457 14 8 13.1046 8 12C8 10.8954 7.10457 10 6 10C4.89543 10 4 10.8954 4 12C4 13.1046 4.89543 14 6 14ZM17 8C18.1046 8 19 7.10457 19 6C19 4.89543 18.1046 4 17 4C15.8954 4 15 4.89543 15 6C15 7.10457 15.8954 8 17 8ZM17 20C18.1046 20 19 19.1046 19 18C19 16.8954 18.1046 16 17 16C15.8954 16 15 16.8954 15 18C15 19.1046 15.8954 20 17 20Z"></path></svg>
                    Share Replay
                `;
                shareButton.disabled = false;
            }
        }
    }
}

async function playSharedReplay() {
    if (!state.selectedReplay || !state.selectedSong) {
        alert("No replay selected to play.");
        return;
    }

    try {
        // Close the modal
        closeReplayDetails();
        closeGallery();

        // Parse replay data
        let replayData = [];
        try {
            replayData = JSON.parse(state.selectedReplay.replay_data);
        } catch (e) {
            console.error("Failed to parse replay data:", e);
            alert("Error: This replay data is corrupted and cannot be played.");
            return;
        }

        // Parse settings
        let settings = { ...CONFIG.defaultSettings };
        try {
            settings = JSON.parse(state.selectedReplay.settings);
        } catch (e) {
            console.warn("Failed to parse replay settings, using defaults:", e);
        }

        // Parse enabled patterns
        let enabledPatterns = [];
        try {
            enabledPatterns = JSON.parse(state.selectedReplay.enabled_patterns);
        } catch (e) {
            console.warn("Failed to parse enabled patterns, using all:", e);
            enabledPatterns = CONFIG.availablePatterns.map(p => p.name);
        }

        // Set up patterns
        CONFIG.availablePatterns.forEach(pattern => {
            CONFIG.setPatternEnabled(pattern.name, enabledPatterns.includes(pattern.name));
        });

        // Load the audio
        const { audioPlayer } = UI.uiElements;
        if (audioPlayer) {
            audioPlayer.src = state.selectedSong.url;

            // Wait for audio to load before starting replay
            audioPlayer.onloadedmetadata = () => {
                // Set up game for shared replay
                state.replayData = replayData;
                state.gameSeed = state.selectedReplay.seed;
                state.settings = settings;
                state.isSharedReplay = true;

                // Start replay
                state.replayMode = true;
                startReplay();
            };

            audioPlayer.onerror = (e) => {
                console.error("Error loading shared audio:", e);
                alert("Error loading the shared audio file. It may no longer be available.");
            };
        }
    } catch (error) {
        console.error("Error playing shared replay:", error);
        alert("Error playing shared replay: " + error.message);
    }
}

async function trySharedSong() {
    if (!state.selectedSong) {
        alert("No song selected to try.");
        return;
    }

    try {
        // Close the modal
        closeReplayDetails();
        closeGallery();

        // Load the audio
        const { audioPlayer } = UI.uiElements;
        if (audioPlayer) {
            audioPlayer.src = state.selectedSong.url;

            // Wait for audio to load before continuing
            audioPlayer.onloadedmetadata = () => {
                // Reset state for a new game
                state.replayData = [];
                state.replayMode = false;
                state.isSharedReplay = false;

                // Update song info
                state.songId = state.selectedSong.id;
                state.songUrl = state.selectedSong.url;
                state.songTitle = state.selectedSong.title;

                // Show message
                UI.showOverlay(`Ready to play: ${state.songTitle}`);
                UI.uiElements.startButton.disabled = false;
            };

            audioPlayer.onerror = (e) => {
                console.error("Error loading shared audio:", e);
                alert("Error loading the shared audio file. It may no longer be available.");
            };
        }
    } catch (error) {
        console.error("Error trying shared song:", error);
        alert("Error trying shared song: " + error.message);
    }
}

// --- Start the application ---
init();