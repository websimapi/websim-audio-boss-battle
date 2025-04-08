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
async function init() { 
    console.log("Initializing game...");
    UI.cacheUIElements(); 

    // Multiplayer Initialization - Ensure UI elements are ready first
    state.room = new WebsimSocket();
    try {
        await initializeMultiplayer(); 
    } catch(error) {
        console.error("Failed during multiplayer initialization phase:", error);
        if (UI.uiElements.connectionStatus) {
            UI.uiElements.connectionStatus.textContent = 'Initialization Error!';
            UI.uiElements.connectionStatus.classList.add('error');
        }
        return;
    }

    // Basic Scene Setup
    state.scene = new THREE.Scene();
    const containerWidth = UI.uiElements.gameContainer?.clientWidth || window.innerWidth * 0.8; 
    const containerHeight = UI.uiElements.gameContainer?.clientHeight || window.innerHeight * 0.8; 
    const aspect = containerWidth / containerHeight;
    const frustumSize = 12;
    state.camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2, frustumSize * aspect / 2,
        frustumSize / 2, frustumSize / -2,
        0.1, 1000
    );
    state.camera.position.z = 10;
    originalCameraPos.copy(state.camera.position); 

    // Renderer Setup
    state.renderer = new THREE.WebGLRenderer({
        canvas: UI.uiElements.canvas,
        antialias: true,
        alpha: true 
    });
    state.renderer.setClearColor(0x000000, 0); 
    state.renderer.setSize(containerWidth, containerHeight);

    // Lighting
    state.ambientLight = new THREE.AmbientLight(0x404060, 1); 
    state.scene.add(state.ambientLight);
    state.bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5); 
    state.scene.add(state.bossLight);

    // Create Local Player Object (will be hidden if spectator)
    state.player = PLAYER.createPlayer(state.scene);
    state.player.visible = false; 

    state.boss = BOSS.createBoss(state.scene);
    state.boss.visible = false; 

    // Initial Positioning (relative to camera)
    resetObjectPositions(); 

    // Set initial mouse target away from player default
    state.mouseTargetWorldPosition.set(0, state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5, 0);

    // Event Listeners
    window.addEventListener('resize', onWindowResize, false);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    UI.uiElements.gameContainer?.addEventListener('mousemove', handleMouseMove, false);
    UI.uiElements.gameContainer?.addEventListener('mouseleave', handleMouseLeave, false);
    UI.setupUIEventListeners(); 

    // Initial state update
    onWindowResize(); 
    UI.hideReplayControls(); 
    if (state.room?.peers) { 
        UI.updatePlayerList(state.room.peers); 
    }

    console.log("Initialization complete.");
}

// --- Multiplayer Initialization ---
async function initializeMultiplayer() {
    const { room } = state;
    if (!UI.uiElements || !UI.uiElements.connectionStatus || !UI.uiElements.overlayMessage || !UI.uiElements.startButton) {
         console.error("Required UI elements for multiplayer not found. Aborting multiplayer init.");
         throw new Error("Missing critical UI elements for multiplayer."); 
    }
    const { connectionStatus, overlayMessage, startButton } = UI.uiElements;

    try {
        connectionStatus.textContent = 'Connecting to room...';
        connectionStatus.className = 'connection-status'; 
        await room.initialize();
        state.clientId = room.clientId;
        console.log('Websim initialized. Client ID:', state.clientId);
        console.log('Initial Peers:', room.peers);
        console.log('Initial Room State:', room.roomState);
        console.log('Initial Presence:', room.presence);

        updateHostStatus(); 

        // Subscribe to Presence updates
        room.subscribePresence((presence) => {
            UI.updatePlayerList(room.peers); 
            updatePlayerObjects(presence); 
            if (state.gameRunning && !room.peers[room.roomState?.hostId]) {
                stopGame("Host disconnected");
            }
        });

        // Subscribe to Room State updates
        room.subscribeRoomState((roomState) => {
            handleRoomStateUpdate(roomState); 
            if(state.room.roomState?.hostId && state.clientId){
                 state.isHost = state.room.roomState.hostId === state.clientId;
            }
            UI.updatePlayerList(room.peers); 
            UI.updateUIForGameState(state.isHost); 
        });

        // Subscribe to Presence Update Requests (e.g., damage)
        room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
            console.log('Received presence update request from', fromClientId, ':', updateRequest);
            handlePresenceUpdateRequest(updateRequest, fromClientId);
        });

        // Handle incoming events (e.g., custom effects) - None yet
        room.onmessage = (event) => {
            console.log("Received message:", event);
             const data = event.data;
             switch (data?.type) {
                 case 'spawnBulletEffect': 
                      if(state.gameRunning && !state.isHost && !state.isSpectator) {
                          // Client might play a sound or visual effect here
                      }
             }
        };

        connectionStatus.textContent = 'Connected to room.';
        connectionStatus.classList.add('connected');
    } catch (error) {
        console.error('Error initializing multiplayer:', error);
        connectionStatus.textContent = 'Error connecting to room.';
        connectionStatus.classList.add('error');
        throw error; 
    }
}

// --- Game Loop ---
function gameLoop(timestamp) {
    if (!state.gameRunning) return; 

    state.animationFrameId = requestAnimationFrame(gameLoop); 

    const currentTime = performance.now();
    const deltaTime = (state.lastFrameTime > 0) ? Math.min((currentTime - state.lastFrameTime) / 1000, 0.1) : 0.016; 
    state.lastFrameTime = currentTime;
    state.elapsedTime = (state.startTime > 0) ? (currentTime - state.startTime) / 1000 : 0;

    const effectiveElapsedTime = state.elapsedTime * state.settings.baseDifficulty;
    const timeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / CONFIG.MAX_DIFFICULTY_TIME, CONFIG.DIFFICULTY_POWER_SCALE));
    state.difficultyFactor = timeDifficulty * (1 + (state.settings.baseDifficulty -1)*0.5) ; 
    state.difficultyFactor = Math.max(0, Math.min(2.0, state.difficultyFactor)); 

    const audioDataRaw = AUDIO.getAudioIntensity(state.analyser, state.dataArray, state.audioContext);
    const smoothingFactor = Math.min(1.0, deltaTime * 15); 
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

    PLAYER.updatePlayer(deltaTime, state.player, state.camera, state.renderer, state.mouseTargetWorldPosition);
    BOSS.updateBoss(deltaTime, state.elapsedTime, state.boss, state.camera, state.renderer, state.bossLight);
    BULLET.updateBullets(deltaTime, state.elapsedTime);

    if (state.replayMode) {
        if (state.replayData && state.replayData.length > 0) {
             if (state.replayIndex < 0 || state.replayIndex >= state.replayData.length - 1) {
                 state.replayIndex = 0;
             }
            while (state.replayIndex < state.replayData.length - 2 && state.elapsedTime >= state.replayData[state.replayIndex + 1].t) {
                state.replayIndex++;
            }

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
    } else {
        if (state.player) {
            state.replayData.push({
                t: state.elapsedTime,
                x: state.player.position.x,
                y: state.player.position.y,
                health: state.playerHealth 
            });
        }
        PLAYER.handleRegeneration(currentTime);

        checkCollisions();
    }

    UI.updateGameStatsUI(); 
    UI.updateHealthVisuals(); 
    UI.updateEnvironmentVisuals(deltaTime); 
    UTILS.applyCameraShake(currentTime); 

    state.renderer.render(state.scene, state.camera);

    if (state.replayMode) {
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

// --- Game State Management Functions ---

export function startGame() {
    state.replayMode = false; 

    const { audioPlayer } = UI.uiElements;
    if (!audioPlayer || !audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA) {
        console.error("Audio not ready.");
        UI.showOverlay("Audio not loaded. Please upload a file.");
        return;
    }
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

    if (state.audioContext.state === 'suspended') {
        console.log("AudioContext is suspended, attempting to resume...");
        state.audioContext.resume().then(() => {
            console.log("AudioContext resumed successfully.");
            proceedWithStart();
        }).catch(e => {
            console.error("Error resuming AudioContext:", e);
            alert("Could not start audio playback automatically. Please click the screen or button again.");
        });
    } else {
        proceedWithStart();
    }
}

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

    state.replayMode = true; 
    console.log("Replay Mode Activated. Using seed:", state.gameSeed);
    proceedWithStart(); 
}

function proceedWithStart() {
    console.log("Proceeding with game start...", state.replayMode ? "(Replay Mode)" : "(Normal Mode)");

    if (!state.replayMode) {
        state.gameSeed = Date.now(); 
        UTILS.setSeed(state.gameSeed);
        console.log("New Game Seed:", state.gameSeed);
    } else {
        UTILS.setSeed(state.gameSeed);
    }

    readAndApplySettings(); 

    if (CONFIG.getEnabledPatternNames().length === 0) {
         console.error("Cannot start game: No bullet patterns selected.");
         UI.showOverlay("Please enable at least one bullet pattern in the settings.");
         return; 
    }

    console.log("Starting game with settings:", state.settings);
    resetGameState(); 
    UI.hideOverlay(); 
    if (state.replayMode) {
        UI.showReplayControls(); 
    } else {
        UI.hideReplayControls(); 
    }
    onWindowResize(); 

    state.gameRunning = true;
    state.startTime = performance.now();
    state.lastRegenTime = state.startTime; 
    state.lastFrameTime = 0; 

    const { audioPlayer } = UI.uiElements;
    if (audioPlayer) {
        audioPlayer.currentTime = 0; 
        audioPlayer.play().then(() => {
            console.log("Audio playback started.");
            if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
            state.animationFrameId = requestAnimationFrame(gameLoop);
        }).catch(e => {
            console.error("Error playing audio:", e);
            alert(`Could not start audio playback: ${e.message}. Please try again.`);
            stopGame("Audio Playback Error"); 
        });
    } else {
        console.error("Audio player not found, cannot start game loop.");
        stopGame("Audio Player Missing");
    }
}

export function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = state.gameRunning;
    const wasReplay = state.replayMode; 

    if (!wasRunning && state.animationFrameId === null) {
        console.log("stopGame called but game already stopped.");
        return; 
    }

    state.gameRunning = false; 
    state.replayMode = false; 

    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = null;
        console.log("Animation frame cancelled.");
    }

    const { audioPlayer } = UI.uiElements;
    if (audioPlayer) {
        if (!audioPlayer.paused) {
            audioPlayer.pause();
            console.log("Audio paused.");
        }
        audioPlayer.currentTime = 0; 
        console.log("Audio player time reset to 0.");
    } else {
        console.warn("Audio player not found during stopGame.");
    }

    let message = reason;
    let showReplayOption = false;
    if (wasRunning && !wasReplay && state.startTime > 0 && (reason === "Player defeated" || reason === "Song Finished")) {
        const finalTime = ((performance.now() - state.startTime) / 1000).toFixed(2);
        message = `${reason}! You survived for ${finalTime} seconds. Try again or watch the replay!`;
        showReplayOption = true; 
    } else if (reason === "Replay Finished" || reason === "Replay Exited") {
         message = `${reason}. Return to settings or start a new game.`;
         showReplayOption = true; 
    } else if (reason === "Audio Playback Error" || reason === "Audio Resume Failed") {
        message = `${reason}. Please check the audio file or browser permissions.`;
    } else if (reason === "Player defeated" || reason === "Song Finished") {
        message = `${reason}! Try again!`;
        showReplayOption = state.replayData && state.replayData.length > 0; 
    }
     else {
         message = `${reason}. Upload audio, adjust settings, and click Start.`;
    }
    UI.showOverlay(message, showReplayOption); 
    UI.hideReplayControls(); 

    UI.updateHealthVisuals(); 
    console.log("Game stopped.");
}

export function resetGameState() {
    console.log("Resetting game state...");

    state.gameRunning = false; 
    state.startTime = 0;
    state.elapsedTime = 0;
    state.lastFrameTime = 0; 
    state.lastRegenTime = 0;
    state.difficultyFactor = 0;
    state.lastBulletSpawnTime = 0;
    state.lastPatternChangeTime = 0;

    state.replayIndex = 0;

    if (!state.replayMode) {
        state.replayData = [];
        console.log("Replay data cleared.");
    } else {
        console.log("Keeping existing replay data for replay mode.");
    }

    state.playerHealth = state.maxHealth; 
    if (state.player) {
        if (state.replayMode && state.replayData && state.replayData.length > 0) {
            state.player.position.x = state.replayData[0].x;
            state.player.position.y = state.replayData[0].y;
            state.replayIndex = 0; 
        } else {
             state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
             state.player.position.x = 0; 
        }
    }
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0; 
    }
    if (state.bossLight && state.boss) {
         state.bossLight.position.copy(state.boss.position).setZ(2);
    }

    BULLET.cleanupBullets(); 

    if (state.bossLight) {
        state.bossLight.intensity = 0; 
    }
    if (state.ambientLight) {
        state.ambientLight.intensity = 1.0; 
        state.ambientLight.color.setHex(0x404060); 
    }

    state.cameraShakeDuration = 0;
    state.cameraShakeIntensity = 0;
    state.cameraShakeStartTime = 0;
    if (state.camera) state.camera.position.copy(originalCameraPos); 

    state.currentBulletPattern = CONFIG.getEnabledPatternNames()[0] || 'randomSpread'; 
    state.spiralAngle = 0;
    state.wallDirection = UTILS.seededRandom() > 0.5 ? 1 : -1; 

    Object.keys(state.keys).forEach(key => state.keys[key] = false);
    state.mousePosition.set(0, 0);

    const { audioPlayer } = UI.uiElements;
    if (audioPlayer && audioPlayer.readyState > 0) { 
        try {
            audioPlayer.currentTime = 0;
        } catch (e) {
             console.warn("Could not reset audio currentTime:", e.message);
        }
    }

    UI.updateGameStatsUI(); 
    UI.updateHealthVisuals(); 
    console.log("Game state reset complete.");
}

function readAndApplySettings() {
    state.maxHealth = state.settings.startHealth;
    console.log("Applying settings:", state.settings);
    console.log("Enabled patterns:", CONFIG.getEnabledPatternNames());
}

// --- Collision Handling ---
function checkCollisions() {
    const bulletDamage = BULLET.checkBulletCollisions(); 
    if (bulletDamage > 0) {
        applyDamage(bulletDamage, 'bullet');
    }

    if (state.playerHealth > 0) {
        PLAYER.checkBossCollision(state.player, state.boss); 
    }
}

export function applyDamage(amount, source) {
    if (state.replayMode || !state.player || state.playerHealth <= 0) return;

    state.playerHealth -= amount;
    state.playerHealth = Math.max(0, state.playerHealth); 

    PLAYER.handlePlayerHit(); 

    const shakeIntensity = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_INTENSITY : CONFIG.CAMERA_SHAKE_BULLET_INTENSITY;
    const shakeDuration = (source === 'boss') ? CONFIG.CAMERA_SHAKE_BOSS_DURATION : CONFIG.CAMERA_SHAKE_BULLET_DURATION;
    UTILS.shakeCamera(shakeIntensity, shakeDuration);

    if (state.gameRunning) {
        stopGame("Player defeated"); 
    }
}

// --- Event Handlers ---
function handleKeyDown(event) {
    if (state.replayMode) return;
    if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
     if (state.replayMode) return;
     if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
    if (state.replayMode) return;
    if (state.settings.controlScheme === 'mouse' && state.gameRunning && state.camera && state.player) {
        const rect = UI.uiElements.gameContainer.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        state.mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        state.mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        const targetPosNDC = new THREE.Vector3(state.mousePosition.x, state.mousePosition.y, 0.5); 
        targetPosNDC.unproject(state.camera);

        const aspect = state.renderer.domElement.width / state.renderer.domElement.height;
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
    if (state.replayMode) return;
    if (state.settings.controlScheme === 'mouse' && state.player) {
        state.mouseTargetWorldPosition.copy(state.player.position);
    }
}

function onWindowResize() {
    const container = UI.uiElements.gameContainer;
    if (!container || !state.renderer || !state.camera) return;

    const containerWidth = container.clientWidth;
    const containerHeight = container.clientHeight;

    if (!containerWidth || !containerHeight) return; 

    state.renderer.setSize(containerWidth, containerHeight);

    const aspect = containerWidth / containerHeight;
    const frustumSize = 12; 
    state.camera.left = frustumSize * aspect / -2;
    state.camera.right = frustumSize * aspect / 2;
    state.camera.top = frustumSize / 2;
    state.camera.bottom = frustumSize / -2;
    state.camera.updateProjectionMatrix(); 

    resetObjectPositions();

    if (state.camera && isFinite(state.camera.position.x) && isFinite(state.camera.position.y) && isFinite(state.camera.position.z)) {
       originalCameraPos.copy(state.camera.position);
    } else {
        console.warn("Attempted to copy invalid camera position to originalCameraPos.");
    }
}

function resetObjectPositions() {
    if (!state.camera) return;
    if (state.player) {
        if (state.replayMode && state.replayData && state.replayData.length > 0) {
            state.player.position.x = state.replayData[0].x;
            state.player.position.y = state.replayData[0].y;
            state.replayIndex = 0; 
        } else {
             state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
             state.player.position.x = 0; 
        }
    }
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0; 
    }
    if (state.bossLight && state.boss) {
         state.bossLight.position.copy(state.boss.position).setZ(2);
    }
}

// --- Update Player Objects ---
function updatePlayerObjects(presence) {
    Object.keys(presence).forEach(clientId => { 
        const client = presence[clientId];
        if (!client) { 
            console.warn(`Client data missing for ID: ${clientId} in presence update.`);
            if (state.players[clientId]) {
                if(state.players[clientId].mesh && state.players[clientId].mesh.parent) {
                     state.players[clientId].mesh.removeFromParent();
                 }
                 delete state.players[clientId];
                 console.log(`Removed player due to missing presence data: ${clientId}`);
             }
            return; 
        }

        if (!state.players[clientId]) {
            const playerMesh = PLAYER.createPlayer(state.scene); 
            const peerInfo = state.room.peers[clientId] || { username: 'Joining...', avatarUrl: '' };
            state.players[clientId] = {
                mesh: playerMesh,
                avatarUrl: peerInfo.avatarUrl, 
                username: peerInfo.username, 
            };
            if(state.player){
                 state.players[clientId].mesh.position.copy(state.player.position);
            } else {
                 state.players[clientId].mesh.position.set(0, state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5, 0);
            }
            console.log(`Created player object for ${clientId} (${peerInfo.username})`);

        } else {
             const peerInfo = state.room.peers[clientId] || state.players[clientId]; 
             state.players[clientId].avatarUrl = peerInfo.avatarUrl;
             state.players[clientId].username = peerInfo.username;
        }

        if (typeof client.x === 'number' && typeof client.y === 'number' && state.players[clientId]?.mesh) {
             state.players[clientId].mesh.position.x = client.x;
             state.players[clientId].mesh.position.y = client.y;
        }

        if (state.players[clientId]?.mesh) {
            state.players[clientId].mesh.visible = client.status === 'playing' && !client.dead;
            if(state.players[clientId].mesh.material instanceof THREE.MeshBasicMaterial){
                state.players[clientId].mesh.material.opacity = client.dead ? 0.4 : 1.0;
                state.players[clientId].mesh.material.transparent = client.dead;
                state.players[clientId].mesh.material.needsUpdate = true;
            }
        }

    });

    Object.keys(state.players).forEach((clientId) => {
        if (clientId === state.clientId) return;

        if (!presence[clientId]) {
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
    if (!state.room?.roomState || !state.clientId) {
        state.isHost = false; 
        return;
    }
    if (state.room.roomState.hostId === state.clientId) {
        state.isHost = true;
    } else {
        state.isHost = false;
    }

    UI.updateUIForGameState(state.isHost); 
}

// --- Handle Room State Updates ---
function handleRoomStateUpdate(roomState) {
    if (roomState.gameRunning !== undefined) {
        if (roomState.gameRunning && !state.gameRunning) {
            if (!state.replayMode) {
                 console.log("Host started the game. Joining...");
                 if (roomState.audioSrc && roomState.gameSeed) {
                      console.warn("Client game start logic based on host state not fully implemented (audio loading, seeking, seeding). Starting with local settings.");
                       startGame(); 
                 } else {
                      console.error("Cannot start game: Missing audioSrc or gameSeed from host roomState.");
                       UI.showOverlay("Error joining game: Host data missing.");
                 }

            }
        } else if (!roomState.gameRunning && state.gameRunning) {
             console.log("Host stopped the game.");
             stopGame('Game stopped by host');
        }
    }

}

// --- Handle Presence Update Requests ---
function handlePresenceUpdateRequest(updateRequest, fromClientId) {
    const { room, playerHealth, clientId } = state;
    const myCurrentPresence = room.presence[clientId];

    if (!myCurrentPresence) {
        console.warn("Received presence update request, but own presence not found.");
        return;
    }

    switch (updateRequest?.type) {
        case 'damage':
            if (!myCurrentPresence.dead && !state.replayMode) {
                const damageAmount = updateRequest.amount || 0;
                if (damageAmount > 0) {
                    console.log(`Received damage request (${damageAmount}) from ${fromClientId}`);
                     applyDamage(damageAmount, 'bullet'); 

                     const newHealth = Math.max(0, playerHealth - damageAmount); 
                     const isDead = newHealth <= 0;

                     room.updatePresence({
                         health: newHealth, 
                         dead: isDead,
                     });

                     if (isDead && !state.replayMode) {
                          console.log("Player died from received damage.");
                     }
                }
            } else {
                 console.log(`Ignoring damage request from ${fromClientId} (already dead or in replay).`);
            }
            break;
        default:
            console.warn(`Received unknown presence update request type: ${updateRequest?.type} from ${fromClientId}`);
            break;
    }
}

// --- Start the application ---
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init(); 
}