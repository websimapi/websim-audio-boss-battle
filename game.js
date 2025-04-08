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
    // Multiplayer
    room: null, // WebsimSocket instance
    isHost: false,
    clientId: null,
    players: {}, // Stores { mesh, avatarUrl, username } for remote players keyed by clientId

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
    startTime: 0, // Game start time (synced via roomState)
    elapsedTime: 0, // Calculated locally based on synced startTime
    lastFrameTime: 0,

    // Player State
    playerHealth: CONFIG.defaultSettings.startHealth,
    maxHealth: CONFIG.defaultSettings.startHealth, // Dynamically updated from settings
    lastRegenTime: 0,
    isSpectator: false, // Is this client spectating?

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
    replayData: [],         // Array to store {t, x, y, health} player state - Local only
    replayIndex: 0,         // Current index being read in replayData
    gameSeed: 0,            // Seed used for the last/current game run (synced)
};

// Store original camera position for shake reset
export const originalCameraPos = new THREE.Vector3();

// --- Initialization ---
async function init() { // Make init async
    console.log("Initializing game...");
    UI.cacheUIElements(); // Get references to all UI elements

    // Multiplayer Initialization
    state.room = new WebsimSocket();
    await initializeMultiplayer(); // Initialize Websim connection and subscriptions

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

    // Create Local Player Object (will be hidden if spectator)
    state.player = PLAYER.createPlayer(state.scene);
    state.player.visible = false; // Initially hidden until game state is confirmed

    state.boss = BOSS.createBoss(state.scene);
    state.boss.visible = false; // Initially hidden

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
    // Overlay shown by default, message updated by connection status
    UI.hideReplayControls(); // Ensure replay controls are hidden initially
    UI.updatePlayerList(state.room.peers); // Initial player list render

    console.log("Initialization complete.");
}

// --- Multiplayer Initialization ---
async function initializeMultiplayer() {
    const { room } = state;
    const { connectionStatus, overlayMessage, startButton } = UI.uiElements;

    try {
        connectionStatus.textContent = 'Connecting to room...';
        await room.initialize();
        state.clientId = room.clientId;
        console.log('Websim initialized. Client ID:', state.clientId);
        console.log('Initial Peers:', room.peers);
        console.log('Initial Room State:', room.roomState);
        console.log('Initial Presence:', room.presence);

        updateHostStatus(); // Determine initial host status

        // Subscribe to Presence updates
        room.subscribePresence((presence) => {
            // console.log('Presence updated:', presence);
            UI.updatePlayerList(room.peers); // Update UI player list
            updatePlayerObjects(presence); // Create/update/remove player meshes
            // Check if host left
            if (state.gameRunning && !room.peers[room.roomState?.hostId]) {
                stopGame("Host disconnected");
            }
        });

        // Subscribe to Room State updates
        room.subscribeRoomState((roomState) => {
            // console.log('Room State updated:', roomState);
            handleRoomStateUpdate(roomState); // Process changes like game start/end, etc.
            // Update host status if hostId changes
            if(state.room.roomState?.hostId && state.clientId){
                 state.isHost = state.room.roomState.hostId === state.clientId;
            }
            UI.updatePlayerList(room.peers); // Update player list in case host status changed display
            UI.updateUIForGameState(state.isHost); // Update buttons/settings based on new host status/game state
        });

        // Subscribe to Presence Update Requests (e.g., damage)
        room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
            console.log('Received presence update request from', fromClientId, ':', updateRequest);
            handlePresenceUpdateRequest(updateRequest, fromClientId);
        });

        // Handle incoming events (e.g., custom effects) - None yet
        room.onmessage = (event) => {
            console.log("Received message:", event);
             // Handle custom broadcast messages if needed
             const data = event.data;
             switch (data?.type) {
                 case 'spawnBulletEffect': // Example for visual-only bullet spawn
                      if(state.gameRunning && !state.isHost && !state.isSpectator) {
                          // Client might play a sound or visual effect here
                      }
             }
        };

        connectionStatus.textContent = 'Connected to room.';
    } catch (error) {
        console.error('Error initializing multiplayer:', error);
        connectionStatus.textContent = 'Error connecting to room.';
    }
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

// --- Update Player Objects ---
function updatePlayerObjects(presence) {
    // Iterate through new or updated presence data
    Object.keys(presence).forEach(clientId => { 
        const client = presence[clientId];
        if (!client) { 
            console.warn(`Client data missing for ID: ${clientId} in presence update.`);
            // Potentially remove the player if data is missing/null
             if (state.players[clientId]) {
                if(state.players[clientId].mesh && state.players[clientId].mesh.parent) {
                     state.players[clientId].mesh.removeFromParent();
                 }
                 delete state.players[clientId];
                 console.log(`Removed player due to missing presence data: ${clientId}`);
             }
            return; // Skip to the next client
        }

        if (!state.players[clientId]) {
            // Create new player object if doesn't exist
            const playerMesh = PLAYER.createPlayer(state.scene); // Create mesh
            // Get peer info for username/avatar (might not exist immediately, handle gracefully)
            const peerInfo = state.room.peers[clientId] || { username: 'Joining...', avatarUrl: '' };
            state.players[clientId] = {
                mesh: playerMesh,
                avatarUrl: peerInfo.avatarUrl, // Store avatar URL for future use
                username: peerInfo.username, // Store username
            };
            // Attempt to set an initial position - use own player's position as a rough guess
            if(state.player){
                 state.players[clientId].mesh.position.copy(state.player.position);
            } else {
                 // Fallback if own player doesn't exist yet
                 state.players[clientId].mesh.position.set(0, state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5, 0);
            }
            console.log(`Created player object for ${clientId} (${peerInfo.username})`);

        } else {
            // Update existing player data (avatar/username might change)
             const peerInfo = state.room.peers[clientId] || state.players[clientId]; // Use existing if peer info not found
             state.players[clientId].avatarUrl = peerInfo.avatarUrl;
             state.players[clientId].username = peerInfo.username;
        }

        // Update player mesh position based on presence state
        if (typeof client.x === 'number' && typeof client.y === 'number' && state.players[clientId]?.mesh) {
             state.players[clientId].mesh.position.x = client.x;
             state.players[clientId].mesh.position.y = client.y;
        }

        // Update player mesh visibility based on presence status
        if (state.players[clientId]?.mesh) {
            // Show if playing, hide otherwise (e.g., in lobby, dead, spectator)
            state.players[clientId].mesh.visible = client.status === 'playing' && !client.dead;
            // Optionally apply different visuals for dead players
            if(state.players[clientId].mesh.material instanceof THREE.MeshBasicMaterial){
                state.players[clientId].mesh.material.opacity = client.dead ? 0.4 : 1.0;
                state.players[clientId].mesh.material.transparent = client.dead;
                state.players[clientId].mesh.material.needsUpdate = true;
            }
        }

    });

    // Remove players that are no longer present
    Object.keys(state.players).forEach((clientId) => {
        // Don't remove self
        if (clientId === state.clientId) return;

        if (!presence[clientId]) {
            // Remove player object
            console.log(`Removing player object for disconnected client: ${clientId}`);
            if (state.players[clientId]?.mesh?.parent) {
                 state.players[clientId].mesh.removeFromParent();
            }
            if (state.players[clientId]?.mesh?.geometry) {
                 state.players[clientId].mesh.geometry.dispose();
            }
            if (state.players[clientId]?.mesh?.material) {
                 state.players[clientId].mesh.material.dispose();
            }
            delete state.players[clientId];
        }
    });

    // Update own player visibility based on status
    if(state.player){
        const myPresence = presence[state.clientId];
        state.player.visible = myPresence?.status === 'playing' && !myPresence?.dead;
         if(state.player.material instanceof THREE.MeshBasicMaterial){
             state.player.material.opacity = myPresence?.dead ? 0.4 : 1.0;
             state.player.material.transparent = myPresence?.dead;
             state.player.material.needsUpdate = true;
         }
    }

}

// --- Update Host Status ---
function updateHostStatus() {
    // Determine if we are the host based on room state
    if (state.room.roomState?.hostId === state.clientId) {
        state.isHost = true;
    } else {
        state.isHost = false;
    }
    UI.updateUIForGameState(state.isHost); // Update UI based on host status
}

// --- Handle Room State Updates ---
function handleRoomStateUpdate(roomState) {
    // Update game state based on room state changes
    if (roomState.gameRunning) {
        // Start the game when host starts it
        startGame();
    } else {
        // Stop the game when host stops it
        stopGame('Game stopped by host');
    }
}

// --- Handle Presence Update Requests ---
function handlePresenceUpdateRequest(updateRequest, fromClientId) {
    // Handle incoming presence update requests from other clients
    if (updateRequest.type === 'damage') {
        // Apply damage to player
        applyDamage(updateRequest.amount, 'bullet');
    }
}

// --- Start the application ---
init();