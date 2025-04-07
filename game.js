// --- Imports ---
import * as THREE from 'three';
import * as CONFIG from './config.js';
import * as PLAYER from './player.js';
import * as BOSS from './boss.js';
import * as BULLET from './bullet.js';
import * as AUDIO from './audio.js';
import * as UI from './ui.js';
import * as UTILS from './utils.js';

// --- Multiplayer Setup ---
const room = new WebsimSocket();

// --- Game State Object ---
export const state = {
    // Multiplayer State
    room: room, 
    clientId: null, 
    isHost: false,
    otherPlayers: {}, 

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
    audioData: { 
        average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0,
        smoothedIntensity: 0, smoothedBass: 0, smoothedTreble: 0, smoothedLowMid: 0, smoothedHighMid: 0,
    },

    // Game Flow
    gameRunning: false, 
    gameStatus: 'connecting', 
    animationFrameId: null,
    startTime: 0, 
    serverStartTime: 0, 
    elapsedTime: 0, 
    lastFrameTime: 0,

    // Local Player State
    playerHealth: CONFIG.defaultSettings.startHealth,
    maxHealth: CONFIG.defaultSettings.startHealth, 
    lastRegenTime: 0,
    isDead: false,
    isSpectating: false, 

    // Input State
    keys: {}, 
    mousePosition: new THREE.Vector2(), 
    mouseTargetWorldPosition: new THREE.Vector3(), 

    // Difficulty & Patterns (synced from roomState)
    difficultyFactor: 0, 
    lastBulletSpawnTime: 0,
    lastPatternChangeTime: 0,
    currentBulletPattern: CONFIG.availablePatterns.find(p => p.enabled)?.name || 'randomSpread', 
    spiralAngle: 0, 
    wallDirection: 1, 

    // Effects State
    cameraShakeIntensity: 0,
    cameraShakeDuration: 0,
    cameraShakeStartTime: 0,

    // Settings (synced from roomState, host controls)
    settings: { ...CONFIG.defaultSettings },

    // Replay State (Potentially offline only or separate feature)
    replayMode: false,
    replayData: [],
    replayIndex: 0,
    gameSeed: 0, 
};

// Store original camera position for shake reset
export const originalCameraPos = new THREE.Vector3();

// --- Initialization ---
async function init() {
    console.log("Initializing game and connecting...");
    UI.cacheUIElements(); 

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
    originalCameraPos.copy(state.camera.position);

    // Renderer Setup
    state.renderer = new THREE.WebGLRenderer({
        canvas: UI.uiElements.canvas,
        antialias: true,
        alpha: true
    });
    state.renderer.setClearColor(0x000000, 0);
    if (UI.uiElements.gameContainer) {
        state.renderer.setSize(UI.uiElements.gameContainer.clientWidth, UI.uiElements.gameContainer.clientHeight);
    }

    // Lighting
    state.ambientLight = new THREE.AmbientLight(0x404060, 1);
    state.scene.add(state.ambientLight);
    state.bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5);
    state.scene.add(state.bossLight);

    // Create Local Player Object (initially hidden until game starts)
    state.player = PLAYER.createPlayer(state.scene);
    state.player.visible = false; 

    // Create Boss (initially hidden)
    state.boss = BOSS.createBoss(state.scene);
    state.boss.visible = false; 

    // Event Listeners
    window.addEventListener('resize', onWindowResize, false);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    UI.uiElements.gameContainer?.addEventListener('mousemove', handleMouseMove, false);
    UI.uiElements.gameContainer?.addEventListener('mouseleave', handleMouseLeave, false);
    UI.setupUIEventListeners(); 

    // Initial state setup
    onWindowResize();
    UI.updateSettingsDisplay(); 
    UI.hideReplayControls();
    UI.showOverlay("Connecting to lobby...", false); 
    UI.setHostControlsEnabled(false); 

    // Connect to Websim room
    try {
        await room.initialize();
        state.clientId = room.clientId;
        console.log("Connected to room! Client ID:", state.clientId);
        console.log("Initial Peers:", room.peers);
        console.log("Initial Room State:", room.roomState);
        console.log("Initial Presence:", room.presence);

        setupWebsimListeners();

        // Initial state sync after connection
        handleRoomStateUpdate(room.roomState); 
        handlePresenceUpdate(room.presence); 

    } catch (error) {
        console.error("Failed to initialize Websim connection:", error);
        UI.showOverlay("Connection Error. Please refresh.", false);
        UI.setHostControlsEnabled(false);
    }
}

// --- Websim Listeners Setup ---
function setupWebsimListeners() {
    room.subscribeRoomState(handleRoomStateUpdate);
    room.subscribePresence(handlePresenceUpdate);
    room.subscribePresenceUpdateRequests(handlePresenceRequest);

    room.onmessage = (event) => {
        console.log("Received message:", event);
        switch (event.data.type) {
            case "connected":
                console.log(`Client ${event.data.clientId} (${event.data.username}) connected.`);
                break;
            case "disconnected":
                console.log(`Client ${event.data.clientId} (${event.data.username}) disconnected.`);
                break;
            case 'audio_sync':
                if (!state.isHost && state.gameStatus === 'playing' && UI.uiElements.audioPlayer) {
                     const targetTime = event.data.currentTime;
                     const diff = Math.abs(UI.uiElements.audioPlayer.currentTime - targetTime);
                     if (diff > 0.5) {
                         console.log(`Audio Sync: Adjusting time from ${UI.uiElements.audioPlayer.currentTime.toFixed(2)} to ${targetTime.toFixed(2)}`);
                         UI.uiElements.audioPlayer.currentTime = targetTime;
                     }
                }
                break;
             case 'damage_taken_effect': 
                if (event.data.clientId === state.clientId) { 
                    PLAYER.handlePlayerHit(); 
                    UTILS.shakeCamera(CONFIG.CAMERA_SHAKE_BULLET_INTENSITY, CONFIG.CAMERA_SHAKE_BULLET_DURATION);
                }
                break;
            default:
                console.log("Received custom event:", event.data);
        }
    };
}

// --- Websim Update Handlers ---

function handleRoomStateUpdate(roomState) {
    console.log("Room state updated:", roomState);
    const previousStatus = state.gameStatus;
    const newStatus = roomState.gameStatus || 'lobby'; 

    state.gameStatus = newStatus;

    // Update Host Status
    state.isHost = roomState.hostClientId === state.clientId;

    // Sync Settings if they exist in roomState
    if (roomState.gameSettings) {
        if (JSON.stringify(state.settings) !== JSON.stringify(roomState.gameSettings)) {
            console.log("Applying settings from room state:", roomState.gameSettings);
            state.settings = { ...roomState.gameSettings };
            state.maxHealth = state.settings.startHealth;
             UI.updateSettingsDisplay(); 
             UI.populatePatternList(); 
        }
    } else if (state.isHost && newStatus === 'lobby') {
         room.updateRoomState({ gameSettings: state.settings });
    }

    // Sync Game Seed
    if (roomState.gameSeed) {
        state.gameSeed = roomState.gameSeed;
        UTILS.setSeed(state.gameSeed); 
    }

    // Sync Server Start Time
    if (roomState.serverStartTime) {
        state.serverStartTime = roomState.serverStartTime;
    }

    // Handle Status Changes
    if (newStatus !== previousStatus) {
        console.log(`Game status changed from ${previousStatus} to ${newStatus}`);
        switch (newStatus) {
            case 'lobby':
                stopGame("Returning to lobby"); 
                UI.showOverlay("In Lobby. Waiting for host...", false);
                UI.setHostControlsEnabled(state.isHost); 
                UI.updateLobbyUI(room.peers, room.presence, roomState); 
                break;
            case 'playing':
                if (previousStatus !== 'playing') { 
                    const joinTime = performance.now();
                    state.isSpectating = state.isDead || (state.serverStartTime > 0 && (state.startTime === 0)); 

                    console.log(`Status changed to 'playing'. Local player is ${state.isSpectating ? 'SPECTATING' : 'PLAYING'}.`);
                    startGameProcedure(roomState.audioUrl, roomState.audioCurrentTime || 0);
                }
                break;
            case 'ended':
                stopGame("Game ended by host");
                UI.showOverlay("Game Over! Returning to lobby...", false);
                 if (state.isHost) { 
                     room.updateRoomState({ gameStatus: 'lobby', audioUrl: null, gameSeed: null, serverStartTime: 0, audioCurrentTime: 0 });
                }
                break;
        }
    } else if (newStatus === 'lobby') {
         UI.setHostControlsEnabled(state.isHost);
         UI.updateLobbyUI(room.peers, room.presence, roomState);
    }

    // Sync Audio URL for host controls
    if (state.isHost && UI.uiElements.startButton) {
        const audioReady = !!roomState.audioUrl;
        const patternsValid = CONFIG.getEnabledPatternNames().length > 0;

        UI.uiElements.startButton.disabled = !audioReady || !patternsValid;
         if (newStatus === 'lobby' && !audioReady) {
             UI.updateOverlayStatus("Host needs to upload an audio file.");
        } else if (newStatus === 'lobby' && audioReady && !patternsValid) {
             UI.updateOverlayStatus("Host needs to enable at least one pattern.");
        } else if (newStatus === 'lobby' && audioReady && patternsValid) {
            UI.updateOverlayStatus("Host can start the game when ready.");
        }
    }
}


function handlePresenceUpdate(presence) {
    console.log("Presence updated:", presence);

    const currentPeerIds = Object.keys(room.peers);
    const knownPlayerIds = Object.keys(state.otherPlayers);
    const localClientId = state.clientId;

    let playerCount = 0;
    let spectatorCount = 0;

    for (const clientId in presence) {
        if (clientId === localClientId) {
             if (!presence[clientId].isSpectating && !presence[clientId].isDead) {
                playerCount++;
            } else {
                spectatorCount++;
            }
            continue; 
        }

        const peerData = room.peers[clientId]; 
        const playerData = presence[clientId];

        if (!peerData) { 
            console.warn(`Peer data for client ${clientId} not found yet.`);
            continue;
        }

        if (!playerData.isSpectating && !playerData.isDead) {
            playerCount++;
        } else {
            spectatorCount++;
        }

        if (!state.otherPlayers[clientId]) {
            state.otherPlayers[clientId] = PLAYER.createOtherPlayer(state.scene, peerData);
        }

        const playerRep = state.otherPlayers[clientId];
        if (playerRep && playerRep.mesh) {
            playerRep.mesh.position.x = playerData.x || 0;
            playerRep.mesh.position.y = playerData.y || 0;
            playerRep.mesh.visible = state.gameStatus === 'playing' && !playerData.isSpectating && !playerData.isDead; 
            PLAYER.updateOtherPlayerVisuals(playerRep, playerData);
        }
    }

    for (const clientId of knownPlayerIds) {
        if (!presence[clientId]) {
            console.log(`Removing representation for player ${clientId}`);
            PLAYER.removeOtherPlayer(state.scene, state.otherPlayers[clientId]);
            delete state.otherPlayers[clientId];
        }
    }

    UI.updatePlayerCounts(playerCount, spectatorCount);

    if (state.gameStatus === 'lobby') {
        UI.updateLobbyUI(room.peers, presence, room.roomState);
    }
}

function handlePresenceRequest(updateRequest, fromClientId) {
    console.log(`Received presence update request from ${fromClientId}:`, updateRequest);
    const localPresence = room.presence[state.clientId] || {};
    const currentHealth = localPresence.health ?? state.playerHealth; 

    switch (updateRequest.type) {
        case 'damage':
            if (!state.isDead && !state.isSpectating && currentHealth > 0) {
                const damageAmount = updateRequest.amount || 0;
                const newHealth = Math.max(0, currentHealth - damageAmount);
                const newIsDead = newHealth <= 0;

                console.log(`Applying damage ${damageAmount}. Health ${currentHealth} -> ${newHealth}`);

                state.playerHealth = newHealth;
                state.isDead = newIsDead;

                 room.updatePresence({
                     health: newHealth,
                     isDead: newIsDead,
                     isSpectating: localPresence.isSpectating || newIsDead
                 });

                room.send({
                     type: 'damage_taken_effect',
                     clientId: state.clientId, 
                     echo: false 
                });

                if (newIsDead && !state.isSpectating) {
                     becomeSpectatorLocal();
                }
            } else {
                console.log("Ignoring damage request: Player is dead, spectating, or health unavailable.");
            }
            break;
        default:
            console.warn("Received unknown presence update request type:", updateRequest.type);
    }
}

// --- Game Loop ---
function gameLoop(timestamp) {
    if (!state.gameRunning) return;

    state.animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = performance.now();
    const deltaTime = (state.lastFrameTime > 0) ? Math.min((currentTime - state.lastFrameTime) / 1000, 0.1) : 0.016;
    state.lastFrameTime = currentTime;

    if (state.serverStartTime > 0) {
        state.elapsedTime = (state.startTime > 0) ? (currentTime - state.startTime) / 1000 : 0;
    } else {
        state.elapsedTime = 0; 
    }

    if (state.isHost && state.elapsedTime > 0 && Math.random() < 0.05) { 
        if (UI.uiElements.audioPlayer && !UI.uiElements.audioPlayer.paused) {
             room.send({ type: 'audio_sync', currentTime: UI.uiElements.audioPlayer.currentTime });
        }
    }

    const effectiveElapsedTime = state.elapsedTime * state.settings.baseDifficulty;
    const timeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / CONFIG.MAX_DIFFICULTY_TIME, CONFIG.DIFFICULTY_POWER_SCALE));
    state.difficultyFactor = timeDifficulty * (1 + (state.settings.baseDifficulty - 1) * 0.5);
    state.difficultyFactor = Math.max(0, Math.min(2.0, state.difficultyFactor));

    if (state.analyser) {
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
    }

    if (!state.isSpectating && !state.isDead) {
        PLAYER.updatePlayer(deltaTime, state.player, state.camera, state.renderer, state.mouseTargetWorldPosition);
        if (Math.random() < 0.5) { 
            room.updatePresence({
                x: state.player.position.x,
                y: state.player.position.y
            });
        }
    }

    if (state.boss.visible) {
         BOSS.updateBoss(deltaTime, state.elapsedTime, state.boss, state.camera, state.renderer, state.bossLight);
    }
     BULLET.updateBullets(deltaTime, state.elapsedTime); 

    if (!state.isSpectating && !state.isDead) {
        PLAYER.handleRegeneration(currentTime); 
        checkCollisions(); 
    }

    UI.updateGameStatsUI(); 
    UI.updateHealthVisuals(); 
    UI.updateEnvironmentVisuals(deltaTime); 
    UTILS.applyCameraShake(currentTime); 

    state.renderer.render(state.scene, state.camera);

    if (UI.uiElements.audioPlayer?.ended && state.gameRunning && state.isHost) {
        console.log("Host detected audio ended.");
        room.updateRoomState({ gameStatus: 'ended' }); 
        return;
    }
}

// --- Game State Management Functions ---

function startGameProcedure(audioUrl, startTimeOffset = 0) {
    console.log(`Starting game procedure. Audio: ${audioUrl}, Offset: ${startTimeOffset}`);
    const { audioPlayer } = UI.uiElements;

    if (!audioUrl) {
        console.error("Cannot start game: Missing audio URL from room state.");
        UI.showOverlay("Error: Audio not set by host.", false);
         UI.setHostControlsEnabled(true);
        return;
    }

    state.maxHealth = state.settings.startHealth;
    state.playerHealth = state.maxHealth; 
    state.isDead = false;
    state.isSpectating = state.isDead || (state.serverStartTime > 0 && (state.startTime === 0)); 

    console.log("Applying synced settings:", state.settings);
    console.log("Using synced seed:", state.gameSeed);
    UTILS.setSeed(state.gameSeed); 

    resetGameStateVisuals(); 

    if (audioPlayer) {
        if (audioPlayer.src !== audioUrl) {
            console.log("Setting audio source to:", audioUrl);
            audioPlayer.src = audioUrl;
            audioPlayer.load(); 
        }

        const playAudio = () => {
            try {
                 if (startTimeOffset > 0 && startTimeOffset < audioPlayer.duration) {
                     audioPlayer.currentTime = startTimeOffset;
                     console.log(`Set audio currentTime to ${startTimeOffset}`);
                 } else {
                     audioPlayer.currentTime = 0;
                 }
            } catch (e) {
                console.warn("Could not set audio currentTime:", e);
            }

            audioPlayer.play().then(() => {
                console.log("Audio playback started for game.");

                if (!state.audioContext) {
                     const setupSuccess = AUDIO.setupAudioContext(audioPlayer, null, null); 
                    if (setupSuccess) {
                        state.audioContext = setupSuccess.audioContext;
                        state.analyser = setupSuccess.analyser;
                        state.source = setupSuccess.source;
                        state.dataArray = setupSuccess.dataArray;
                        console.log("Audio context initialized for non-host.");
                    } else {
                         console.error("Failed to initialize audio context for non-host.");
                    }
                }

                 state.gameRunning = true;
                state.startTime = performance.now(); 
                state.lastRegenTime = state.startTime;
                state.lastFrameTime = 0;

                if (state.player) state.player.visible = !state.isSpectating; 
                if (state.boss) state.boss.visible = true;
                UI.hideOverlay();
                UI.toggleSpectatorMessage(state.isSpectating);

                if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
                state.animationFrameId = requestAnimationFrame(gameLoop);

            }).catch(e => {
                console.error("Error playing audio:", e);
                alert(`Could not start audio playback automatically: ${e.message}.`);
                stopGame("Audio Playback Error");
            });
        };

        if (audioPlayer.readyState >= audioPlayer.HAVE_ENOUGH_DATA) {
            playAudio();
        } else {
            console.log("Waiting for audio to be ready...");
            audioPlayer.oncanplaythrough = () => {
                 console.log("Audio ready, playing now.");
                 audioPlayer.oncanplaythrough = null; 
                 playAudio();
            };
             audioPlayer.onerror = (e) => {
                 console.error("Audio loading error during start:", e);
                 alert("Error loading audio file for game start.");
                 stopGame("Audio Load Error");
             };
        }

    } else {
        console.error("Audio player element not found!");
        stopGame("Audio Player Missing");
    }
}


export function hostStartGame() {
    if (!state.isHost) return;

    const { audioPlayer } = UI.uiElements;
    const audioUrl = room.roomState.audioUrl; 
    const patternsValid = CONFIG.getEnabledPatternNames().length > 0;

    if (!audioUrl) {
        alert("Host: Please upload an audio file first.");
        return;
    }
     if (!patternsValid) {
        alert("Host: Please enable at least one bullet pattern in settings.");
        return;
    }

    console.log("Host starting game...");
    const gameSeed = Date.now(); 
    const serverStartTime = Date.now(); 

    room.updateRoomState({
        gameStatus: 'playing',
        gameSeed: gameSeed,
        serverStartTime: serverStartTime,
        gameSettings: state.settings, 
        audioCurrentTime: 0 
    });
}

export function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = state.gameRunning;

    if (!wasRunning && state.animationFrameId === null && state.gameStatus !== 'playing') {
        console.log("stopGame called but game already stopped/in lobby.");
        return; 
    }

    state.gameRunning = false; 

    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = null;
    }

    const { audioPlayer } = UI.uiElements;
    if (audioPlayer && !audioPlayer.paused) {
        audioPlayer.pause();
    }

    if (state.gameStatus !== 'lobby' && state.gameStatus !== 'ended') {
         resetGameStateVisuals(); 
    }

     if (state.gameStatus !== 'lobby' && state.gameStatus !== 'ended') {
        let message = reason;
         UI.showOverlay(message, false);
         UI.setHostControlsEnabled(state.isHost); 
     }

     UI.hideReplayControls();
     UI.toggleSpectatorMessage(false);
}

function resetGameStateVisuals() {
    console.log("Resetting game visuals and temporary state...");

    state.elapsedTime = 0;
    state.lastFrameTime = 0;
    state.difficultyFactor = 0;
    state.lastBulletSpawnTime = 0;
    state.lastPatternChangeTime = 0;

    if (state.player) {
        state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
        state.player.position.x = 0;
        state.player.visible = false; 
    }
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0;
         state.boss.visible = false; 
         if (state.bossLight) state.bossLight.intensity = 0;
    }
     for (const clientId in state.otherPlayers) {
        const playerRep = state.otherPlayers[clientId];
        if (playerRep && playerRep.mesh) {
             playerRep.mesh.visible = false;
        }
     }

    BULLET.cleanupBullets();

    state.cameraShakeDuration = 0;
    state.cameraShakeIntensity = 0;
    state.cameraShakeStartTime = 0;
    if (state.camera) state.camera.position.copy(originalCameraPos);

    state.currentBulletPattern = CONFIG.getEnabledPatternNames()[0] || 'randomSpread';
    state.spiralAngle = 0;
    state.wallDirection = UTILS.seededRandom() > 0.5 ? 1 : -1; 

    Object.keys(state.keys).forEach(key => state.keys[key] = false);
    state.mousePosition.set(0, 0);

    UI.updateGameStatsUI();
    UI.updateHealthVisuals(); 
}

function becomeSpectatorLocal() {
    console.log("Local player died, becoming spectator.");
    state.isSpectating = true;
    state.isDead = true; 
    if (state.player) {
        state.player.visible = false; 
    }
     UI.toggleSpectatorMessage(true); 
     room.updatePresence({ isSpectating: true, isDead: true });
}

// --- Collision Handling ---
function checkCollisions() {
    if (state.isSpectating || state.isDead) return; 

    const playerPresences = {};
     for(const clientId in room.presence) {
         if (!room.presence[clientId].isSpectating && !room.presence[clientId].isDead) {
             playerPresences[clientId] = room.presence[clientId];
         }
     }
     playerPresences[state.clientId] = {
        x: state.player.position.x,
        y: state.player.position.y,
        health: state.playerHealth,
        isDead: state.isDead,
        isSpectating: state.isSpectating,
     };


    const collisions = BULLET.checkBulletCollisions(playerPresences, state.clientId); 

    collisions.forEach(({ victimId, damage }) => {
        if (victimId === state.clientId) {
             room.requestPresenceUpdate(state.clientId, { type: 'damage', amount: damage });
        } else {
            room.requestPresenceUpdate(victimId, { type: 'damage', amount: damage });
        }
    });


    PLAYER.checkBossCollision(state.player, state.boss); 
}

// --- Event Handlers ---
function handleKeyDown(event) {
    if (state.isSpectating || state.isDead) return; 
    if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
     if (state.isSpectating || state.isDead) return;
     if (state.settings.controlScheme === 'wasd') {
        state.keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
     if (state.isSpectating || state.isDead) return;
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
     if (state.isSpectating || state.isDead) return;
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

    if (!state.gameRunning) {
        resetObjectPositions(); 
    }

    originalCameraPos.set(state.camera.position.x, state.camera.position.y, state.camera.position.z);
    console.log("Window resized, camera updated.");
}

function resetObjectPositions() {
    if (!state.camera) return;
    if (state.player) {
         state.player.position.y = state.camera.bottom + CONFIG.PLAYER_RADIUS + 0.5;
         state.player.position.x = 0;
    }
    if (state.boss) {
        state.boss.position.y = state.camera.top - 1.5;
        state.boss.position.x = 0;
        if (state.bossLight) state.bossLight.position.copy(state.boss.position).setZ(2);
    }
}

// --- Start the application ---
init();