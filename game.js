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
    otherPlayers: {}, // Store meshes/data for other players { clientId: { mesh, ... } }

    // Audio
    audioContext: null,
    analyser: null,
    source: null,
    dataArray: null,
    audioData: { // Store smoothed and raw audio data
        average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0,
        smoothedIntensity: 0, smoothedBass: 0, smoothedTreble: 0, smoothedLowMid: 0, smoothedHighMid: 0,
    },
    audioLoaded: false, // Track if audio is ready for the current game instance
    currentSongUrl: null, // Store URL for multiplayer/replay

    // Game Flow
    gameRunning: false,
    animationFrameId: null,
    startTime: 0,
    elapsedTime: 0,
    lastFrameTime: 0,
    isMultiplayer: false, // Flag to indicate mode
    currentMatchId: null, // ID of the match we are in (multiplayer)
    isHost: false, // Are we the host of the current multiplayer match?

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

    // Settings (initialized with defaults, updated from UI or match state)
    settings: { ...CONFIG.defaultSettings },

    // Replay State
    replayMode: false,      // Are we currently watching a replay?
    replayData: [],         // Array to store {t, x, y, health} player state
    replayIndex: 0,         // Current index being read in replayData
    gameSeed: 0,            // Seed used for the last/current game run OR received from host

    // Websim room instance (will be initialized in lobby.js)
    room: null,
};

// Store original camera position for shake reset
export const originalCameraPos = new THREE.Vector3();

// --- Initialization ---
function init() {
    console.log("Initializing base game components...");
    // UI.cacheUIElements(); // Get references to all UI elements - REMOVED, assumed redundant

    // Basic Scene Setup
    state.scene = new THREE.Scene();
    const aspect = UI.uiElements.gameContainer?.clientWidth / UI.uiElements.gameContainer?.clientHeight || 1;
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
    // Initial size setting, will be confirmed by resize
    if (UI.uiElements.gameContainer) {
        state.renderer.setSize(UI.uiElements.gameContainer.clientWidth, UI.uiElements.gameContainer.clientHeight);
    }

    // Lighting
    state.ambientLight = new THREE.AmbientLight(0x404060, 1); // Dim ambient light
    state.scene.add(state.ambientLight);
    state.bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5); // Boss glow light (initially off)
    state.scene.add(state.bossLight);

    // Create Game Objects (initially hidden or positioned off-screen)
    state.player = PLAYER.createPlayer(state.scene);
    state.boss = BOSS.createBoss(state.scene);
    state.player.visible = false;
    state.boss.visible = false;

    // Initial Positioning (relative to camera, will be refined on resize/start)
    //resetObjectPositions(); // Set initial positions based on camera view

    // Set initial mouse target away from player default
    state.mouseTargetWorldPosition.set(0, state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5, 0);

    // Event Listeners
    window.addEventListener('resize', onWindowResize, false);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    UI.uiElements.gameContainer?.addEventListener('mousemove', handleMouseMove, false);
    UI.uiElements.gameContainer?.addEventListener('mouseleave', handleMouseLeave, false);
    UI.setupUIEventListeners(); // Setup listeners for UI elements (buttons, sliders, etc.)

    // Initial state update
    onWindowResize(); // Call once to set initial size and positions
    // Start with mode select overlay
    UI.showOverlay('mode-select');
    UI.hideReplayControls(); // Ensure replay controls are hidden initially

    console.log("Base initialization complete. Waiting for mode selection.");
}

// --- Game Loop ---
function gameLoop(timestamp) {
    if (!state.gameRunning) return; // Stop loop if game isn't running

    state.animationFrameId = requestAnimationFrame(gameLoop); // Continue the loop

    // --- Time Calculation ---
    const currentTime = performance.now();
    // Ensure lastFrameTime is valid before calculating deltaTime
    const deltaTime = (state.lastFrameTime > 0 && currentTime > state.lastFrameTime)
        ? Math.min((currentTime - state.lastFrameTime) / 1000, 0.1) // Cap delta time
        : 0.016; // Default to ~60fps if first frame or timer issue
    state.lastFrameTime = currentTime;
    state.elapsedTime = (state.startTime > 0) ? (currentTime - state.startTime) / 1000 : 0;

    // --- Difficulty Calculation (based on local elapsed time & settings) ---
    const effectiveElapsedTime = state.elapsedTime * state.settings.baseDifficulty;
    const timeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / CONFIG.MAX_DIFFICULTY_TIME, CONFIG.DIFFICULTY_POWER_SCALE));
    state.difficultyFactor = timeDifficulty * (1 + (state.settings.baseDifficulty -1)*0.5) ; // Example combination
    state.difficultyFactor = Math.max(0, Math.min(2.0, state.difficultyFactor)); // Clamp difficulty factor (e.g., 0 to 2.0)

    // --- Audio Analysis (only if audio is loaded and context exists) ---
    if (state.audioLoaded && state.analyser && state.dataArray && state.audioContext) {
        const audioDataRaw = AUDIO.getAudioIntensity(state.analyser, state.dataArray, state.audioContext);
        const smoothingFactor = Math.min(1.0, deltaTime * 15); // Smoothing factor based on deltaTime
        state.audioData.smoothedIntensity = THREE.MathUtils.lerp(state.audioData.smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
        state.audioData.smoothedBass = THREE.MathUtils.lerp(state.audioData.smoothedBass, audioDataRaw.bass, smoothingFactor);
        state.audioData.smoothedTreble = THREE.MathUtils.lerp(state.audioData.smoothedTreble, audioDataRaw.treble, smoothingFactor);
        state.audioData.smoothedLowMid = THREE.MathUtils.lerp(state.audioData.smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
        state.audioData.smoothedHighMid = THREE.MathUtils.lerp(state.audioData.smoothedHighMid, audioDataRaw.highMid, smoothingFactor);
        // Keep raw values accessible if needed
        state.audioData.average = audioDataRaw.average;
        state.audioData.bass = audioDataRaw.bass;
        state.audioData.lowMid = audioDataRaw.lowMid;
        state.audioData.highMid = audioDataRaw.highMid;
        state.audioData.treble = audioDataRaw.treble;
        state.audioData.overallIntensity = audioDataRaw.overallIntensity;

        // Multiplayer: Host updates song time in roomState periodically
        if (state.isMultiplayer && state.isHost && state.room && state.currentMatchId && UI.uiElements.audioPlayer) {
             const updateInterval = 1000; // Update every second
            if (!state.lastSongTimeUpdate || currentTime - state.lastSongTimeUpdate > updateInterval) {
                const currentAudioTime = UI.uiElements.audioPlayer.currentTime;
                 const roomStateUpdate = { matches: { [state.currentMatchId]: { currentSongTime: currentAudioTime } } };
                 state.room.updateRoomState(roomStateUpdate);
                 state.lastSongTimeUpdate = currentTime;
            }
        }

    } else {
        // Reset audio data if not loaded/ready
        Object.keys(state.audioData).forEach(key => state.audioData[key] = 0);
    }

    // --- Game Logic Updates ---
    if (state.player && state.player.visible) {
        // Player position update (handles replay mode internally)
        PLAYER.updatePlayer(deltaTime, state.player, state.camera, state.renderer, state.mouseTargetWorldPosition);
    }
    if (state.boss && state.boss.visible) {
        BOSS.updateBoss(deltaTime, state.elapsedTime, state.boss, state.camera, state.renderer, state.bossLight);
    }
    // Bullets update based on local simulation (seeded random + audio data)
    BULLET.updateBullets(deltaTime, state.elapsedTime);
    // Update other players' visuals based on presence data
    updateOtherPlayers(deltaTime);

    // --- Replay Data Handling ---
    if (state.replayMode) {
        // ... existing replay logic ...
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
            const dataPoint1 = state.replayData[state.replayIndex];
            if (dataPoint1 && typeof dataPoint1.health === 'number') {
                state.playerHealth = dataPoint1.health;
                state.playerHealth = Math.min(state.playerHealth, state.maxHealth);
            } else if (state.replayData.length > 0 && typeof state.replayData[0].health === 'number') {
                state.playerHealth = state.replayData[0].health;
                state.playerHealth = Math.min(state.playerHealth, state.maxHealth);
            } else {
                 state.playerHealth = state.maxHealth;
            }
        } else {
            state.playerHealth = state.maxHealth;
        }
    } else if (!state.isMultiplayer) { // Only record for single player
        // Record Player State (if not in replay mode and player exists)
        if (state.player && state.player.visible) {
            state.replayData.push({
                t: state.elapsedTime,
                x: state.player.position.x,
                y: state.player.position.y,
                health: state.playerHealth // Record health along with position
            });
        }
        // Handle regeneration only in normal SP mode
        PLAYER.handleRegeneration(currentTime);
        // Collision Detection only in normal SP mode
        checkCollisions();
    } else { // Multiplayer Game Logic
        // Regeneration (client-side prediction, presence updated)
        if (PLAYER.handleRegeneration(currentTime)) {
            // If regen occurred, update presence
            state.room?.updatePresence({ health: Math.round(state.playerHealth) });
        }
        // Collision Detection (client-side prediction)
        checkCollisions(); // applyDamage will update presence if a hit occurs

        // Update own presence periodically with position
        const posUpdateInterval = 100; // ms
         if (!state.lastPosUpdateTime || currentTime - state.lastPosUpdateTime > posUpdateInterval) {
             if (state.player && state.player.visible && state.room) {
                 state.room.updatePresence({
                     x: state.player.position.x,
                     y: state.player.position.y,
                     // Health is updated separately on hit/regen
                 });
             }
             state.lastPosUpdateTime = currentTime;
         }
    }

    // --- Visual Updates (Run in all modes) ---
    UI.updateGameStatsUI(); // Update health display, time, etc.
    UI.updateHealthVisuals(); // Update vignette based on current state.playerHealth
    UI.updateEnvironmentVisuals(deltaTime); // Update background, lights
    UTILS.applyCameraShake(currentTime); // Apply camera shake effect (internally skips if replayMode)

    // --- Rendering ---
    if (state.renderer && state.scene && state.camera) {
        state.renderer.render(state.scene, state.camera);
    }

    // --- Game Over / Replay End / Match End Checks ---
    if (state.replayMode) {
        // Check replay end conditions
         const replayEnded = state.replayIndex >= state.replayData.length - 2; // Reached near end of data
         const audioEnded = UI.uiElements.audioPlayer?.ended ?? false;
         const timeThreshold = (state.replayData && state.replayData.length > 0)
                                ? state.replayData[state.replayData.length - 1].t - 0.1
                                : Infinity;
         if ((replayEnded || audioEnded || state.elapsedTime >= timeThreshold) && state.gameRunning) {
             stopGame("Replay Finished");
             return;
         }

    } else { // Normal SP or MP game
        const playerDead = state.playerHealth <= 0;
        const audioEnded = state.audioLoaded && (UI.uiElements.audioPlayer?.ended ?? false);

        if ((playerDead || audioEnded) && state.gameRunning) {
             // Determine reason
             let reason = playerDead ? "Player defeated" : "Song Finished";

             // Handle Multiplayer End Condition (Host determines official end)
            if (state.isMultiplayer) {
                // Update own presence immediately if dead
                if (playerDead && state.room) {
                    state.room.updatePresence({ isDead: true });
                }

                // Host checks if song ended or all players are dead (needs logic to check all players' presence)
                // For now, we'll just let individual clients stop based on song end or their own death locally
                 // Host could update match status in roomState here
                if (state.isHost && audioEnded && state.room && state.currentMatchId) {
                     console.log("Host detected song end, marking match finished.");
                     state.room.updateRoomState({ matches: { [state.currentMatchId]: { status: 'finished' } } });
                     reason = "Match Finished (Song End)";
                 } else if (state.isHost) {
                     // Add check: Are all players in room.presence for this match dead?
                     // const match = state.room?.roomState?.matches?.[state.currentMatchId];
                     // if (match && match.playerSlots) {
                     //    const allDead = Object.keys(match.playerSlots).every(pId => state.room.presence[pId]?.isDead);
                     //    if (allDead) {
                     //       state.room.updateRoomState({ matches: { [state.currentMatchId]: { status: 'finished' } } });
                     //       reason = "Match Finished (All Players Defeated)";
                     //    }
                     // }
                 }
                 // Non-hosts stop locally based on song end or death, wait for host state change for official end display?
                 // Simple approach: stop locally for now.
                 stopGame(reason);


            } else { // Single Player End
                stopGame(reason); // Stop game if health is zero or song ends
            }
            return; // Exit loop immediately
        }
    }
}

// --- Multiplayer Specific Functions ---

// Called by lobby.js when entering a match
export function prepareMultiplayerGame(matchData, room) {
    state.isMultiplayer = true;
    state.currentMatchId = matchData.id;
    state.room = room; // Store room instance
    state.isHost = room.clientId === matchData.hostId;
    state.gameSeed = matchData.seed;
    state.settings = matchData.settings; // Use settings from the match
    state.currentSongUrl = matchData.songUrl;

    console.log(`Preparing MP Game. Match: ${state.currentMatchId}, Host: ${state.isHost}, Seed: ${state.gameSeed}`);
    UTILS.setSeed(state.gameSeed); // Set the seed for deterministic patterns

    // Apply settings immediately
    readAndApplySettings(); // Applies settings like maxHealth

    // Reset local game state specifically for MP start
    resetGameState(true); // Pass flag to indicate multiplayer reset

    // Load the audio specified in matchData
    loadAudio(state.currentSongUrl, true); // Pass flag indicating it's for MP

    // Show game container (audio loading message handled by loadAudio)
    UI.hideAllOverlays();
    UI.showGameContainer();
    UI.hideReplayControls();
}

// Called by lobby.js when spectating a match
export function prepareSpectatorMode(matchData, room) {
     state.isMultiplayer = true; // Still technically MP
     state.currentMatchId = matchData.id;
     state.room = room;
     state.isHost = false; // Spectators are never hosts
     state.gameSeed = matchData.seed;
     state.settings = matchData.settings;
     state.currentSongUrl = matchData.songUrl;
     state.replayMode = true; // Use replayMode flag to disable player input/damage

    console.log(`Preparing Spectator Mode. Match: ${state.currentMatchId}, Seed: ${state.gameSeed}`);
    UTILS.setSeed(state.gameSeed);

    readAndApplySettings();
    resetGameState(true); // Multiplayer reset

    // Load audio and seek to current time
    loadAudio(state.currentSongUrl, true, matchData.currentSongTime || 0);

    UI.hideAllOverlays();
    UI.showGameContainer();
    // Maybe show a "Spectating" indicator instead of replay controls?
    UI.showSpectatorIndicator(); // Needs implementation in UI.js
    UI.hideReplayControls();
}

// Renders other players based on presence data
function updateOtherPlayers(deltaTime) {
    if (!state.isMultiplayer || !state.room || !state.scene || state.replayMode) return; // Only in active MP games

    const presence = state.room.presence;
    const myId = state.room.clientId;
    const currentPlayers = {}; // Track players currently in presence for this match

    for (const clientId in presence) {
        if (clientId === myId) continue; // Skip self

        const playerData = presence[clientId];
        // Check if player is in the same match and is playing (not spectating)
        if (playerData.currentMatchId === state.currentMatchId && playerData.isPlaying && playerData.x !== undefined && playerData.y !== undefined) {
             currentPlayers[clientId] = true;
             let playerObj = state.otherPlayers[clientId];

             if (!playerObj) {
                 // Create mesh for new player
                 const playerMesh = PLAYER.createOtherPlayerMesh(state.scene); // Needs implementation in Player.js
                 playerMesh.visible = true;
                 state.otherPlayers[clientId] = { mesh: playerMesh, lastUpdateTime: 0 };
                 playerObj = state.otherPlayers[clientId];
                 console.log("Created mesh for other player:", clientId);
                 // Set initial position immediately
                 playerObj.mesh.position.set(playerData.x, playerData.y, 0);

             } else {
                 // Smoothly interpolate existing player mesh towards new position
                 const targetPos = new THREE.Vector3(playerData.x, playerData.y, 0);
                 playerObj.mesh.position.lerp(targetPos, Math.min(1, deltaTime * 15)); // Adjust lerp factor as needed
                 playerObj.mesh.visible = true; // Ensure visible
             }

              // Update appearance based on state (e.g., health/dead) - Needs corresponding player.js function
             PLAYER.updateOtherPlayerVisuals(playerObj.mesh, playerData);
        } else {
             // Player is not in this match, not playing, or missing position data
             if (state.otherPlayers[clientId]) {
                 // Hide or remove mesh if they left the match or stopped playing
                 state.otherPlayers[clientId].mesh.visible = false;
             }
        }
    }

     // Remove meshes for players who are no longer in presence at all
     for (const clientId in state.otherPlayers) {
         if (!currentPlayers[clientId] && !presence[clientId]) { // Also check presence directly
             console.log("Removing mesh for disconnected player:", clientId);
             if (state.otherPlayers[clientId].mesh.parent) {
                 state.scene.remove(state.otherPlayers[clientId].mesh);
             }
             // Dispose geometry/material if necessary
             state.otherPlayers[clientId].mesh.geometry?.dispose();
             state.otherPlayers[clientId].mesh.material?.dispose();
             delete state.otherPlayers[clientId];
         } else if (!currentPlayers[clientId] && state.otherPlayers[clientId]) {
             // Player exists but not in this match/playing, keep object but hide mesh
              state.otherPlayers[clientId].mesh.visible = false;
         }
     }
}

// --- Game State Management Functions ---

// Wrapper to load audio, used by SP, MP, and Replay
export function loadAudio(sourceUrl, isMultiplayerOrReplay = false, startTime = 0) {
     const { audioPlayer, loadingMessage, startButton, overlayMessage } = UI.uiElements;
     if (!audioPlayer) return;

     console.log(`Loading audio from: ${sourceUrl ? sourceUrl.substring(0, 60) : 'null'}${sourceUrl && sourceUrl.length > 60 ? '...' : ''}, StartTime: ${startTime}`);

     state.audioLoaded = false;
     state.currentSongUrl = sourceUrl; // Store the URL being loaded
     audioPlayer.src = sourceUrl || ''; // Set src

    // Reset context state variables before setup attempt
     state.audioContext = null;
     state.analyser = null;
     state.source = null;
     state.dataArray = null;
     AUDIO.closeAudioContext(); // Ensure any old context is closed

     if (!sourceUrl) {
         UI.setLoadingMessage(false);
         UI.enableStartButton(false);
         if (!isMultiplayerOrReplay) {
            UI.updateOverlayStatus("Upload an audio file.");
         } else {
             UI.updateMatchStatus("Waiting for host to select song...");
         }
         return;
     }

    UI.setLoadingMessage(true, isMultiplayerOrReplay ? "Loading Song..." : "Loading Audio...");
    UI.enableStartButton(false); // Disable start while loading


     // Handle errors during initial loading (before metadata)
    audioPlayer.onerror = (e) => {
        console.error("Audio loading error:", e);
        const errorMsg = "Error loading audio file. It might be corrupted, inaccessible, or an unsupported format.";
        alert(errorMsg);
        UI.setLoadingMessage(false);
        UI.enableStartButton(false);
         if (!isMultiplayerOrReplay) {
             UI.updateOverlayStatus(errorMsg);
             if (UI.uiElements.audioUpload) UI.uiElements.audioUpload.value = null; // Clear file input
         } else {
             UI.updateMatchStatus("Error loading song.");
             // Optionally notify host or rollback state
         }
        state.audioLoaded = false;
        state.currentSongUrl = null;
        audioPlayer.src = '';
        AUDIO.closeAudioContext(); // Cleanup context attempt
    };

    // Once metadata is loaded, setup the audio context
    audioPlayer.onloadedmetadata = () => {
         console.log("Audio metadata loaded.");
         const audioSetupResult = AUDIO.setupAudioContext(audioPlayer, startButton, overlayMessage);

         if (audioSetupResult) {
             state.audioContext = audioSetupResult.audioContext;
             state.analyser = audioSetupResult.analyser;
             state.source = audioSetupResult.source;
             state.dataArray = audioSetupResult.dataArray;
             state.audioLoaded = true;
             console.log("AudioContext setup complete.");

            // Set start time if provided (for spectators or replay seek)
             if (startTime > 0 && startTime < audioPlayer.duration) {
                 console.log(`Setting audio current time to: ${startTime}`);
                 audioPlayer.currentTime = startTime;
             } else if (startTime > 0) {
                  console.warn(`Requested start time ${startTime} is out of bounds (duration: ${audioPlayer.duration}). Starting from 0.`);
                  audioPlayer.currentTime = 0;
             } else {
                 audioPlayer.currentTime = 0; // Ensure it's 0 otherwise
             }


             UI.setLoadingMessage(false);

             // Enable start button ONLY in single player mode after load
             // Multiplayer start is triggered by host action via roomState change
             if (!isMultiplayerOrReplay) {
                UI.enableStartButton(UI.validatePatternSelection());
                UI.updateOverlayStatus(`Ready to play: ${UI.uiElements.audioUpload?.files[0]?.name || 'Loaded Audio'}`);
             } else if (state.isHost) {
                  // Host can now potentially start the match (button enabled elsewhere based on song loaded)
                  UI.updateMatchStatus("Song loaded. Ready to start match.");
                  // Enable start button for host (if other conditions met, e.g., players ready)
                  UI.checkHostCanStart();
             } else if (!state.replayMode) { // Multiplayer Client (not spectator)
                 UI.updateMatchStatus("Song loaded. Waiting for host to start.");
             } else { // Spectator
                  UI.updateMatchStatus("Spectating - Song loaded.");
                  // Spectators start playing automatically when startGame is called via roomState change
             }
    } else {
        // Handle failure in initializeAudio
        const errorMsg = "Error initializing audio processing.";
        alert(errorMsg);
        UI.setLoadingMessage(false);
        UI.enableStartButton(false);
        if (!isMultiplayerOrReplay) {
            UI.updateOverlayStatus(errorMsg);
        } else {
             UI.updateMatchStatus("Audio processing error.");
        }
        state.audioLoaded = false;
        state.currentSongUrl = null;
        audioPlayer.src = '';
        AUDIO.closeAudioContext();
    }
 };

     // Handle cases where the audio source might change unexpectedly
     audioPlayer.onemptied = () => {
         console.log("Audio source emptied.");
         state.audioLoaded = false;
         // UI.enableStartButton(false); // Handled by loading state change usually
     };
 }

// Function to start a new game (Single Player)
export function startSinglePlayerGame() {
    state.isMultiplayer = false;
    state.replayMode = false;
    state.currentMatchId = null;
    state.isHost = false;
    state.room = null;

    if (!state.audioLoaded) {
        console.error("Audio not ready for Single Player.");
        UI.showOverlay("single-player", "Audio not loaded. Please upload a file.");
        return;
    }

    // Generate seed for single player
    state.gameSeed = Date.now();
    UTILS.setSeed(state.gameSeed);
    console.log("Single Player Seed:", state.gameSeed);

    // Apply settings from UI
    readAndApplySettings();

    if (CONFIG.getEnabledPatternNames().length === 0) {
         console.error("Cannot start game: No bullet patterns selected.");
         UI.showOverlay("single-player", "Please enable at least one bullet pattern in the settings.");
         return; // Prevent starting
    }

    console.log("Starting single player game with settings:", state.settings);
    resetGameState(false); // Normal reset
    UI.hideAllOverlays();
    UI.showGameContainer();
    UI.hideReplayControls();
    onWindowResize(); // Ensure layout is correct

    state.gameRunning = true;
    state.startTime = performance.now();
    state.lastRegenTime = state.startTime; // Start regen timer
    state.lastFrameTime = 0; // Reset last frame time for deltaTime calculation

    // Play Audio
    playAudio(); // Use helper function
}

// Starts the actual game loop and audio playback
// Called internally after setup (SP, MP Player, MP Spectator)
function startGameFlow() {
    if (state.gameRunning) {
         console.warn("startGameFlow called but game is already running.");
         return;
    }
    if (!state.audioLoaded && !state.replayMode) { // Allow replay without audio for testing? Maybe not.
         console.error("Cannot start game flow: Audio not loaded.");
         if (state.isMultiplayer && !state.isHost) {
            UI.updateMatchStatus("Error: Audio not loaded. Waiting...");
         } else if (!state.isMultiplayer){
             UI.updateOverlayStatus("Error: Audio not loaded.");
         }
         // Consider stopping the game attempt
         return;
    }

     console.log("Starting Game Flow...", state.replayMode ? "(Spectator/Replay)" : state.isMultiplayer ? "(Multiplayer)" : "(Single Player)");

     // Ensure objects are visible and positioned correctly
     resetObjectPositions();
     state.player.visible = true;
     state.boss.visible = true;

     state.gameRunning = true;
     state.startTime = performance.now();
     state.lastRegenTime = state.startTime;
     state.lastFrameTime = 0;
     state.elapsedTime = 0; // Reset elapsed time

     // Clear previous animation frame if any
     if (state.animationFrameId) {
         cancelAnimationFrame(state.animationFrameId);
     }

     // Start the game loop
     state.animationFrameId = requestAnimationFrame(gameLoop);

     // Play audio
     playAudio();
}

// Helper to handle audio playback start
function playAudio() {
     const { audioPlayer } = UI.uiElements;
     if (!audioPlayer || !state.audioLoaded) {
         console.error("Cannot play audio: Player or audio not ready.");
         // Stop game if critical audio fails?
         // stopGame("Audio Playback Failed");
         return;
     }

     // Resume context if needed (important!)
     if (state.audioContext && state.audioContext.state === 'suspended') {
         state.audioContext.resume().then(() => {
             console.log("AudioContext resumed for playback.");
             audioPlayer.play().then(() => {
                 console.log("Audio playback started successfully.");
             }).catch(e => {
                 console.error("Error playing audio:", e);
                 alert(`Could not start audio playback: ${e.message}. Game may not function correctly.`);
                 // stopGame("Audio Playback Error"); // Consider stopping
             });
         }).catch(e => {
             console.error("Error resuming AudioContext:", e);
             alert("Could not resume audio context. Audio might not play. Please interact with the page.");
             // stopGame("Audio Resume Failed"); // Consider stopping
         });
     } else if (state.audioContext && state.audioContext.state === 'running') {
         // Context is running, just play
         audioPlayer.play().then(() => {
             console.log("Audio playback started successfully.");
         }).catch(e => {
             console.error("Error playing audio:", e);
             alert(`Could not start audio playback: ${e.message}. Game may not function correctly.`);
             // stopGame("Audio Playback Error"); // Consider stopping
         });
     } else {
          console.warn("AudioContext not available or in an unexpected state:", state.audioContext?.state);
          alert("Audio system not ready. Playback might fail.");
          // Attempt to play anyway, might work in some browsers without explicit context interaction
          audioPlayer.play().catch(e => { /* Ignore potential error here, already warned */ });
     }
}

// Function to start a replay (Single Player context)
export function startReplay() {
    console.log("Attempting to start SP replay...");
    if (!state.replayData || state.replayData.length === 0) {
        console.error("Cannot start replay: No replay data found.");
        UI.showOverlay("single-player", "No replay data available for the last run.");
        return;
    }
    if (!state.gameSeed) {
         console.error("Cannot start replay: No game seed found for the last run.");
         UI.showOverlay("single-player", "Game seed missing, cannot guarantee accurate replay.");
         // Allow replay anyway? Seed might be 0, patterns will be default.
         // return;
         UTILS.setSeed(0); // Use default seed if missing
    } else {
        UTILS.setSeed(state.gameSeed); // Use the stored seed
    }
     if (!state.currentSongUrl) {
          console.error("Cannot start replay: No song URL recorded for the last run.");
          UI.showOverlay("single-player", "Song information missing, cannot start replay.");
          return;
     }

    state.replayMode = true; // Set replay mode flag
    state.isMultiplayer = false; // Ensure not in MP mode
    console.log("SP Replay Mode Activated. Using seed:", state.gameSeed);

    // Apply settings used during the recorded game
    readAndApplySettings(); // Applies settings like maxHealth from state.settings (which should reflect the last run)

    resetGameState(false); // Normal reset, replay flag handles behaviour differences

    // Load audio used in the recorded game
    loadAudio(state.currentSongUrl, true); // Load but don't auto-enable start button

    UI.hideAllOverlays();
    UI.showGameContainer();
    UI.showReplayControls(); // Show replay controls overlay

    // Start game flow (will play audio and start loop)
    startGameFlow();
}

// stopGame remains largely the same, but needs to handle MP state cleanup
export function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = state.gameRunning;
    const wasReplay = state.replayMode; // Remember if it was a replay
    const wasMultiplayer = state.isMultiplayer; // Remember if it was MP
    const wasHost = state.isHost;
    const matchId = state.currentMatchId;

    if (!wasRunning && state.animationFrameId === null) {
        console.log("stopGame called but game already stopped.");
        // Even if stopped, ensure overlays are correct if called manually (e.g., Back button)
         if (wasMultiplayer && UI.uiElements.multiplayerLobbyOverlay?.style.display === 'none' && UI.uiElements.matchRoomOverlay?.style.display === 'none') {
            UI.showOverlay('multiplayer-lobby'); // Go back to lobby if leaving MP game
         } else if (!wasMultiplayer && UI.uiElements.singlePlayerOverlay?.style.display === 'none') {
            UI.showOverlay('single-player'); // Go back to SP setup
         } else if (UI.uiElements.modeSelectOverlay?.style.display === 'none') {
             UI.showOverlay('mode-select'); // Fallback to mode select
         }
        return; // Avoid stopping multiple times if actually stopped
    }

    state.gameRunning = false; // Set flag to stop the loop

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
        // Don't reset currentTime immediately, might be needed for results screen or quick replay
        // audioPlayer.currentTime = 0;
    } else {
        console.warn("Audio player not found during stopGame.");
    }

     // Multiplayer Cleanup: Update presence, potentially match state
     if (wasMultiplayer && state.room) {
         console.log("Performing multiplayer cleanup...");
         // Always update presence to indicate not playing/in match anymore
         const presenceUpdate = {
             currentMatchId: null,
             isPlaying: false,
             isReady: false, // Ensure not ready
             isDead: state.playerHealth <= 0, // Final dead status
             x: null, y: null // Clear position
         };
         state.room.updatePresence(presenceUpdate);

          // If host and match is finishing normally, update room state (already handled in gameLoop for now)
          // if (wasHost && matchId && (reason.includes("Finished"))) {
          //     state.room.updateRoomState({ matches: { [matchId]: { status: 'finished', currentSongTime: null } } });
          // }
          // If leaving manually (e.g., Back button), host might need to transfer host or end match? More complex logic needed.
          // Simple approach: just leave. If host leaves, match might become defunct unless host transfer is implemented.
     }

    // Display Overlay with message
    let message = reason;
    let showReplayOption = false;
    let targetOverlay = 'mode-select'; // Default overlay to return to

    if (wasMultiplayer) {
        targetOverlay = 'multiplayer-lobby'; // Return to lobby after MP game
        message = `${reason}. Returning to lobby.`;
         // Can't replay MP games easily for now
    } else if (wasRunning && !wasReplay && state.startTime > 0 && (reason === "Player defeated" || reason === "Song Finished")) {
         targetOverlay = 'single-player'; // Return to SP setup
         const finalTime = ((performance.now() - state.startTime) / 1000).toFixed(2);
         message = `${reason}! You survived for ${finalTime} seconds. Try again or watch the replay!`;
         showReplayOption = state.replayData && state.replayData.length > 0; // Allow showing replay button
    } else if (reason === "Replay Finished" || reason === "Replay Exited") {
         targetOverlay = 'single-player'; // Return to SP setup after SP replay
         message = `${reason}. Return to settings or start a new game.`;
         showReplayOption = state.replayData && state.replayData.length > 0; // Allow watching the same replay again
    } else if (reason === "Audio Playback Error" || reason === "Audio Resume Failed") {
         message = `${reason}. Please check the audio file or browser permissions.`;
         targetOverlay = wasMultiplayer ? 'multiplayer-lobby' : 'single-player';
    } else if (reason === "Player defeated" || reason === "Song Finished") {
         // Handle cases where game ended but wasn't running properly etc.
         message = `${reason}! Try again!`;
         targetOverlay = wasMultiplayer ? 'multiplayer-lobby' : 'single-player';
         showReplayOption = !wasMultiplayer && state.replayData && state.replayData.length > 0;
    } else if (reason === "Back to Mode Select") {
         targetOverlay = 'mode-select';
         message = "Select Game Mode";
    } else if (reason === "Back to Lobby") {
         targetOverlay = 'multiplayer-lobby';
         message = "Choose a match or create one.";
    }
     else {
         // Generic fallback
          targetOverlay = wasMultiplayer ? 'multiplayer-lobby' : 'single-player';
          message = `${reason}.`;
     }

     // Reset local flags immediately
     state.replayMode = false;
     state.isMultiplayer = false;
     state.currentMatchId = null;
     state.isHost = false;
     // Keep state.room instance if we are returning to lobby? Yes. Don't null it here.

     UI.showOverlay(targetOverlay, message, showReplayOption);
     UI.hideReplayControls();
     UI.hideSpectatorIndicator();

    // Reset visuals immediately (health bar, vignette)
    UI.updateHealthVisuals(); // Reset vignette based on current (likely 0 or max) health

    // Full game state reset happens in resetGameState() before next start
    console.log("Game stopped.");
}

// Modified resetGameState
export function resetGameState(isMpReset = false) {
    console.log("Resetting game state...", isMpReset ? "(Multiplayer context)" : "(Single Player context)");

    // Reset Timing and State Flags
    state.gameRunning = false; // Ensure stopped
    state.startTime = 0;
    state.elapsedTime = 0;
    state.lastFrameTime = 0; // Critical for deltaTime on restart
    state.lastRegenTime = 0;
    state.difficultyFactor = 0;
    state.lastBulletSpawnTime = 0;
    state.lastPatternChangeTime = 0;
    state.lastSongTimeUpdate = 0;
    state.lastPosUpdateTime = 0;

    // Reset Replay Index *always* when resetting state
    state.replayIndex = 0;

    // Clear replay data only if NOT in replay mode and NOT in multiplayer
    // Keep replay data after a SP game for the replay button
    // Keep MP replay data? Not currently implemented.
    if (!state.replayMode && !isMpReset) {
       // state.replayData = []; // Keep SP replay data until a new SP game starts
       // console.log("Keeping SP replay data.");
    } else if (state.replayMode && !isMpReset) {
        // Don't clear when starting a replay
        console.log("Keeping existing replay data for replay mode.");
    } else if (isMpReset) {
         state.replayData = []; // Clear any old replay data when entering MP
         console.log("Clearing replay data for multiplayer game.");
    }

    // Reset Player state based on current settings
    readAndApplySettings(); // Ensure maxHealth is up-to-date
    state.playerHealth = state.maxHealth;
    if (state.player) {
        state.player.visible = false; // Hide until game starts
        // Reset position (handled by resetObjectPositions before start)
        state.player.position.set(0, -1000, 0); // Move offscreen initially
    }
    // Reset Boss state
    if (state.boss) {
        state.boss.visible = false; // Hide until game starts
        // Reset position (handled by resetObjectPositions before start)
        state.boss.position.set(0, 1000, 0); // Move offscreen initially
        // Reset boss material/scale etc. if needed
        if (state.boss.material instanceof THREE.MeshStandardMaterial) {
             state.boss.material.color.setHex(CONFIG.BOSS_COLOR_BASE);
             state.boss.material.emissive.setHex(CONFIG.BOSS_COLOR_BASE);
             state.boss.material.emissiveIntensity = 0.2;
        }
         state.boss.scale.set(CONFIG.BOSS_SCALE_BASE, CONFIG.BOSS_SCALE_BASE, CONFIG.BOSS_SCALE_BASE);
         state.boss.rotation.set(0,0,0);
    }

    // Reset Bullets
    BULLET.cleanupBullets(); // Use the dedicated cleanup function

     // Reset Other Players (Multiplayer)
     for (const clientId in state.otherPlayers) {
         if (state.otherPlayers[clientId].mesh.parent) {
             state.scene.remove(state.otherPlayers[clientId].mesh);
         }
         state.otherPlayers[clientId].mesh.geometry?.dispose();
         state.otherPlayers[clientId].mesh.material?.dispose();
     }
     state.otherPlayers = {};

    // Reset Lighting
    if (state.bossLight) {
        state.bossLight.intensity = 0; // Turn off boss light
         state.bossLight.color.setHex(0xff8080); // Reset color
    }
    if (state.ambientLight) {
        state.ambientLight.intensity = 1.0; // Reset ambient light intensity
        state.ambientLight.color.setHex(0x404060); // Reset ambient light color
    }
     // Reset background
     if (UI.uiElements.gameContainer) {
         UI.uiElements.gameContainer.style.backgroundColor = '#020204';
     }

    // Reset Effects State
    state.cameraShakeDuration = 0;
    state.cameraShakeIntensity = 0;
    state.cameraShakeStartTime = 0;
    if (state.camera) state.camera.position.copy(originalCameraPos); // Reset camera position immediately

    // Reset Pattern State (use seeded random for initial wall direction based on current seed)
    UTILS.setSeed(state.gameSeed); // Ensure seed is set before getting random value
    state.currentBulletPattern = CONFIG.getEnabledPatternNames(state.settings)[0] || 'randomSpread'; // Reset to first enabled based on current settings
    state.spiralAngle = 0;
    state.wallDirection = UTILS.seededRandom() > 0.5 ? 1 : -1;

    // Reset Input State
    Object.keys(state.keys).forEach(key => state.keys[key] = false);
    state.mousePosition.set(0, 0);

    // Reset Audio Player Position
    const { audioPlayer } = UI.uiElements;
    if (audioPlayer && audioPlayer.readyState > 0 && !audioPlayer.seeking) {
        try {
            audioPlayer.currentTime = 0;
        } catch (e) {
             console.warn("Could not reset audio currentTime during reset:", e.message);
        }
    }
     // Reset audio loaded flag if not doing an MP reset (MP reset handles audio loading separately)
     if (!isMpReset) {
         state.audioLoaded = false;
         state.currentSongUrl = null;
          // Close context if resetting for SP
          AUDIO.closeAudioContext();
          state.audioContext = null;
          state.analyser = null;
          state.source = null;
          state.dataArray = null;
     }

    // Reset UI Display (Stats)
    UI.updateGameStatsUI(); // Update displays to show 0 time, initial health etc.
    UI.updateHealthVisuals(); // Reset vignette effect

    console.log("Game state reset complete.");
}

// Apply settings from state.settings object
function readAndApplySettings() {
    // Update maxHealth based on settings
    state.maxHealth = state.settings.startHealth;
    // Ensure current health doesn't exceed new maxHealth if game isn't running
    if (!state.gameRunning) {
         state.playerHealth = Math.min(state.playerHealth, state.maxHealth);
    }
    // Log applied settings for debugging
    console.log("Applying settings:", state.settings);
    // Update pattern availability based on settings (if patterns depend on difficulty etc.)
    // CONFIG.updateAvailablePatterns(state.settings); // Example if needed
    // Update UI display of settings
    UI.updateSettingsDisplay();
    // Ensure player visual radius matches config/settings if it's dynamic
    // This assumes PLAYER_RADIUS is now in state.settings or directly used from CONFIG
    // if (state.player?.geometry) { ... update geometry ... }
}

// --- Collision Handling ---
function checkCollisions() {
    // Skip collision checks in replay/spectator mode
    if (state.replayMode) return;

    // Check Bullet -> Player Collisions
    const bulletDamage = BULLET.checkBulletCollisions(); // Returns damage amount or 0
    if (bulletDamage > 0) {
        applyDamage(bulletDamage, 'bullet');
    }

    // Check Boss -> Player Collisions (only if player still alive)
    if (state.playerHealth > 0) {
        PLAYER.checkBossCollision(state.player, state.boss); // Handles damage internally via applyDamage
    }
}

// Centralized damage application to modify state
export function applyDamage(amount, source) {
    // Ignore damage during replay/spectate or if already dead
    if (state.replayMode || !state.player || state.playerHealth <= 0) return;

    const previousHealth = state.playerHealth;
    state.playerHealth -= amount;
    state.playerHealth = Math.max(0, state.playerHealth); // Clamp health at 0
    const healthChanged = state.playerHealth !== previousHealth;
    const nowDead = state.playerHealth <= 0;

    // Update presence immediately in multiplayer if health changed or now dead
    if (state.isMultiplayer && state.room && healthChanged) {
         const presenceUpdate = { health: state.playerHealth };
         if (nowDead) {
             presenceUpdate.isDead = true;
         }
         state.room.updatePresence(presenceUpdate);
         console.log("Updated presence with damage:", presenceUpdate);
    }

    // Trigger visual/audio feedback
    PLAYER.handlePlayerHit(); // Flash player color
    // UI Updates handled centrally in the game loop

    // Apply camera shake
    const shakeIntensity = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_INTENSITY : CONFIG.CAMERA_SHAKE_BULLET_INTENSITY;
    const shakeDuration = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_DURATION : CONFIG.CAMERA_SHAKE_BULLET_DURATION;
    UTILS.shakeCamera(shakeIntensity, shakeDuration);

    // Game over check handled in main game loop
}

// --- Event Handlers ---
function handleKeyDown(event) {
    // Ignore keyboard input during replay/spectate
    if (state.replayMode) return;
    // Allow WASD only if scheme matches AND game is running
    if (state.settings.controlScheme === 'wasd' && state.gameRunning) {
        state.keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
     // Ignore keyboard input during replay/spectate
     if (state.replayMode) return;
     if (state.settings.controlScheme === 'wasd') { // Allow key up even if game not running to clear state
        state.keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
    // Ignore mouse input during replay/spectate
    if (state.replayMode) return;
    // Allow mouse movement only if scheme matches AND game is running
    if (state.settings.controlScheme === 'mouse' && state.gameRunning && state.camera && state.player) {
        // ... (rest of existing mouse move logic) ...
        const rect = UI.uiElements.gameContainer.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        state.mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        state.mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        const targetPosNDC = new THREE.Vector3(state.mousePosition.x, state.mousePosition.y, 0.5);
        targetPosNDC.unproject(state.camera);
        const playerRadius = CONFIG.PLAYER_RADIUS;
        const minX = state.camera.left + playerRadius;
        const maxX = state.camera.right - playerRadius;
        const minY = state.camera.bottom + playerRadius;
        const maxY = state.camera.top - playerRadius;
        state.mouseTargetWorldPosition.x = Math.max(minX, Math.min(maxX, targetPosNDC.x));
        state.mouseTargetWorldPosition.y = Math.max(minY, Math.min(maxY, targetPosNDC.y));
        if (state.player) {
            state.mouseTargetWorldPosition.z = state.player.position.z;
        } else {
            state.mouseTargetWorldPosition.z = 0;
        }
    }
}

function handleMouseLeave() {
    // Ignore mouse input during replay
    if (state.replayMode) return;
    // When mouse leaves, player should stop following it
    // Keep the last target position? Or stop movement?
    // Lerp will naturally slow down if target doesn't update.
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

    // Reposition objects relative to the new camera view boundaries IF game is not running
    // If running, objects should maintain their world position relative to each other
    if (!state.gameRunning) {
         resetObjectPositions(); // This sets positions based on camera bounds
    }

    // Update original camera pos used for shake reset
    originalCameraPos.set(state.camera.position.x, state.camera.position.y, state.camera.position.z);
    // console.log("Window resized, camera updated.");
}

// Repositions objects based on current camera bounds - use before game starts
function resetObjectPositions() {
    if (!state.camera) return;
     // Place player near the bottom
    if (state.player) {
         state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
         state.player.position.x = 0; // Center horizontally initially
         state.player.position.z = 0;
    }
    // Place boss near the top
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0; // Center horizontally initially
        state.boss.position.z = 0;
    }
    // Update boss light position
    if (state.bossLight && state.boss) {
         state.bossLight.position.copy(state.boss.position).setZ(2);
    }
    // Set mouse target near player start
     state.mouseTargetWorldPosition.copy(state.player.position);
}

// --- Global Access to Start Game Flow ---
// Export function to be called from lobby.js when MP match starts
export function triggerStartGameFlow() {
    // Perform checks before starting
    if (state.audioLoaded) {
        startGameFlow();
    } else {
        console.warn("triggerStartGameFlow called, but audio not ready yet. Waiting for audio load.");
        // The 'onloadedmetadata' handler in loadAudio should trigger the start when ready for MP clients/spectators.
        // We might need a flag or a check here.
        // For now, assume loadAudio callback will handle it. If host starts before client loads, client needs to catch up.
         if (state.isMultiplayer && !state.isHost && !state.replayMode) {
             UI.updateMatchStatus("Waiting for audio...");
         } else if (state.isMultiplayer && state.replayMode) {
              UI.updateMatchStatus("Spectating - Waiting for audio...");
         }
    }
}

// --- Start the application ---
// Init is called, which shows the mode select overlay.
// Actual game start (SP or MP) is triggered by user interaction from UI/Lobby scripts.
init();