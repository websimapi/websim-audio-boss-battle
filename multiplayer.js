// --- Multiplayer Logic using WebsimSocket ---
import { state } from './game.js';
import * as THREE from 'three'; // Need THREE for player object creation/update
import * as UI from './ui.js';
import * as CONFIG from './config.js';
import * as UTILS from './utils.js';
import * as AUDIO from './audio.js'; // Need audio setup
import { resetGameState, startGame as initiateGameStartSequence, stopGame } from './game.js'; // Import core game functions

// --- Websim Room Initialization ---
export const room = new WebsimSocket();

// --- State Enhancements for Multiplayer ---
// Add these properties to the existing 'state' object in game.js or manage them here
state.players = {}; // Object to store other players' data { clientId: { presenceData, mesh } }
state.isHost = false;
state.hostId = null;
state.gameStatus = 'lobby'; // lobby, loading, playing, gameOver
state.audioUrl = null; // URL of the uploaded audio file
state.localPlayerId = null; // Store this client's ID

// --- Initialization ---
export async function initializeMultiplayer() {
    try {
        await room.initialize();
        console.log("WebsimSocket Initialized. Client ID:", room.clientId);
        state.localPlayerId = room.clientId; // Store local client ID

        setupEventHandlers();
        subscribeToUpdates();
        UI.cacheMultiplayerUIElements(); // Cache lobby UI elements
        UI.setupMultiplayerUIEventListeners(toggleReady); // Setup lobby button listeners


        // Initial presence: not ready, not playing, maybe host if first player?
        const initialPresence = {
            // clientId: room.clientId, // Not needed, key is the clientId
            username: room.peers[room.clientId]?.username || `Player_${room.clientId.substring(0, 4)}`,
            avatarUrl: room.peers[room.clientId]?.avatarUrl || '', // Use Websim provided avatar
            isReady: false,
            isPlaying: false,
            isHost: false, // Will be updated by room state or first player logic
            x: state.player?.position.x ?? 0, // Use initial player position from game state
            y: state.player?.position.y ?? (state.camera?.bottom + CONFIG.PLAYER_RADIUS + 0.5) ?? -5,
            health: state.settings?.startHealth || CONFIG.defaultSettings.startHealth,
            maxHealth: state.settings?.startHealth || CONFIG.defaultSettings.startHealth,
            isDead: false,
            score: 0, // Or time survived, TBD
        };
        room.updatePresence(initialPresence);

        // Initial Room State (will be updated immediately if joining existing room)
        state.gameStatus = room.roomState?.gameStatus || 'lobby';
        state.hostId = room.roomState?.hostId || null;
        state.isHost = state.hostId === room.clientId;
        state.settings = room.roomState?.settings || { ...CONFIG.defaultSettings };
        state.audioUrl = room.roomState?.audioUrl || null;
        state.gameSeed = room.roomState?.gameSeed || null;
        state.startTime = room.roomState?.startTime || null;


        // Check if we are the first player, potentially becoming the host
        if (Object.keys(room.peers).length === 1 && !state.hostId) {
            console.log("First player, becoming host.");
            becomeHost();
        } else {
            // If joining, check roomState for existing host and settings
            console.log("Joined existing room. Host:", state.hostId);
            UI.setSettingsEnabled(false); // Clients can't change settings initially
            UI.setHostControlsEnabled(false);
            applyHostSettings(state.settings); // Apply settings received from initial room state
            if (state.audioUrl) {
                 loadAudioFromUrl(state.audioUrl);
            }
             handleGameStatusChange(state.gameStatus); // Handle initial game status
        }

        UI.showLobby(); // Display the lobby UI
        UI.updatePlayerListUI(); // Populate player list
        if(state.gameStatus === 'lobby') {
             UI.updateOverlayMessage("Connected to lobby. Ready up!");
        }


    } catch (error) {
        console.error("Failed to initialize WebsimSocket:", error);
        UI.showOverlay("Error connecting to server. Please refresh.", false);
        // Handle connection failure UI
    }
}

function setupEventHandlers() {
    room.onmessage = (event) => {
        const data = event.data;
        // console.log("Received message:", data); // Lower log level for messages
        switch (data.type) {
            case "connected":
                console.log(`Player connected: ${data.clientId}, ${data.username}`);
                // Add player mesh for the new peer
                addPlayerObject(data.clientId);
                 // Update player list UI
                UI.updatePlayerListUI();
                // Host might need to re-assert state if a new player joins mid-game or lobby
                if (state.isHost) {
                     // Ensure new player gets current settings, audio, etc.
                    room.updateRoomState({
                        gameStatus: state.gameStatus,
                        hostId: room.clientId,
                        settings: state.settings,
                        audioUrl: state.audioUrl,
                        gameSeed: state.gameSeed,
                        startTime: state.startTime, // Send start time if game is in progress
                    });
                }
                break;
            case "disconnected":
                console.log(`Player disconnected: ${data.clientId}, ${data.username}`);
                // Remove player mesh
                removePlayerObject(data.clientId);
                 UI.updatePlayerListUI();
                // If the host disconnected, need to handle host migration or end game
                if (data.clientId === state.hostId) {
                    console.warn("Host disconnected!");
                    handleHostDisconnect();
                }
                 // If player disconnected during game, mark them as 'dead' or remove?
                 if(state.players[data.clientId]) {
                     // Player data is removed via presence update, no need to manually delete here
                      console.log(`Player ${data.clientId} removed from state via disconnect.`);
                 }
                 checkGameOverCondition(); // Check if game should end
                break;

             // --- Custom Events ---
             case 'audioLoaded': // Event sent by clients when they finish loading audio
                 console.log(`Client ${data.clientId} finished loading audio.`);
                 // Host could potentially track this to enable Start button
                 break;
             case 'playerDied':
                  console.log(`Player ${data.clientId} reported death.`);
                  if (state.players[data.clientId]) {
                       // This should be handled by presence updates now (isDead=true)
                       console.log(`Death event for ${data.clientId} received, but relying on presence.`);
                  }
                   // checkGameOverCondition(); // Check if game should end now (handled by presence update)
                  break;

            default:
                // console.log("Received unhandled event type:", data.type); // Lower log level
                break;
        }
    };
}

function subscribeToUpdates() {
    // --- Presence Updates ---
    room.subscribePresence((presence) => {
        // Update local state cache of all players
        const previousPlayerIds = Object.keys(state.players);
        const currentPlayerIds = Object.keys(presence);

        // Update existing players and add new ones
        for (const clientId in presence) {
            if (!state.players[clientId]) {
                // New player joined (or we just connected)
                addPlayerObject(clientId); // Create mesh if it doesn't exist
            }
            // Update player data (position, health, ready status etc.)
            state.players[clientId] = { ...(state.players[clientId] || {}), ...presence[clientId] };
        }

        // Remove players who are no longer in presence
        const disconnectedPlayerIds = previousPlayerIds.filter(id => !currentPlayerIds.includes(id));
        disconnectedPlayerIds.forEach(clientId => {
            removePlayerObject(clientId);
        });


        // Update host status based on presence data
        const hostEntry = Object.values(state.players).find(p => p.isHost);
        if (hostEntry) {
             const newHostId = Object.keys(state.players).find(id => state.players[id].isHost);
             if (newHostId && newHostId !== state.hostId) {
                state.hostId = newHostId;
                state.isHost = room.clientId === state.hostId;
                console.log("Host updated via presence:", state.hostId, "Is local host:", state.isHost);
                 UI.setSettingsEnabled(state.isHost);
                 UI.setHostControlsEnabled(state.isHost);
             }
        } else if (!state.hostId && Object.keys(room.peers).length > 0 && state.gameStatus === 'lobby') {
             // If no host is set and peers exist in lobby, attempt host election
             attemptHostElection();
        }

        // Update UI based on presence changes
         UI.updatePlayerListUI();
         UI.updateMultiplayerGameStats(); // Update player count in game UI

        // Update player objects in the game world (position, health, visibility etc)
        updatePlayerObjects();

        // Check if all *playing* players are ready (for host to enable start)
        if (state.isHost && state.gameStatus === 'lobby') {
            checkIfAllReady();
        }
         // Check game over condition if someone's 'isDead' status changed
         checkGameOverCondition();
    });

    // --- Room State Updates ---
    room.subscribeRoomState((roomState) => {
        console.log("Room state updated:", roomState);
         const previousStatus = state.gameStatus;

        // Update Host ID from room state if present and different
         if (roomState.hostId && roomState.hostId !== state.hostId) {
             state.hostId = roomState.hostId;
             state.isHost = room.clientId === state.hostId;
             console.log("Host updated via roomState:", state.hostId, "Is local host:", state.isHost);
              UI.setSettingsEnabled(state.isHost);
              UI.setHostControlsEnabled(state.isHost);
              UI.updatePlayerListUI(); // Refresh list to show new host
         }

        // Apply settings if received from host AND different
        if (roomState.settings && !state.isHost && JSON.stringify(roomState.settings) !== JSON.stringify(state.settings)) {
            applyHostSettings(roomState.settings);
        }

         // Update game seed if received AND different
         if (roomState.gameSeed && roomState.gameSeed !== state.gameSeed) {
             state.gameSeed = roomState.gameSeed;
             console.log("Received game seed:", state.gameSeed);
             // Seed is set in handleGameStatusChange when moving to 'loading' or 'playing'
         }

         // Update audio URL if received and different
         if (roomState.audioUrl && roomState.audioUrl !== state.audioUrl) {
            state.audioUrl = roomState.audioUrl;
             console.log("Received audio URL:", state.audioUrl);
             // Clients load the audio
             if (!state.isHost) {
                 loadAudioFromUrl(state.audioUrl);
             }
         }

         // Update start time if received AND different
         if (roomState.startTime && roomState.startTime !== state.startTime) {
             state.startTime = roomState.startTime;
             console.log("Received game start time:", state.startTime);
             // Game loop might use this to sync elapsed time
         }

        // Handle game status changes (lobby, loading, playing, gameOver)
        if (roomState.gameStatus && roomState.gameStatus !== previousStatus) {
             handleGameStatusChange(roomState.gameStatus);
        }
    });

    // --- Presence Update Requests (e.g., dealing damage) ---
    // We handle damage locally based on deterministic bullet simulation.
    // Players broadcast their own health updates via presence.
}

// --- Player Object Management ---
function addPlayerObject(clientId) {
    if (!state.scene || !clientId || state.players[clientId]?.mesh) {
        // console.log("Skipping addPlayerObject for", clientId, "- scene not ready, no ID, or mesh exists");
        return; // Don't add if scene isn't ready or mesh already exists
    }
    console.log("Adding player object for:", clientId);

    const playerGeometry = new THREE.CircleGeometry(CONFIG.PLAYER_RADIUS, 16);
    const playerMaterial = new THREE.MeshBasicMaterial({
        color: state.players[clientId]?.isHost ? 0xffff00 : 0x00ddff, // Yellow for host, cyan for others
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85
    });
    const playerMesh = new THREE.Mesh(playerGeometry, playerMaterial);

    // Add username text above player
    // This requires more setup (font loader, TextGeometry or SpriteMaterial with Canvas)
    // Skipping for brevity, but this is where it would go.

    // Get initial position from presence data if available
    playerMesh.position.x = state.players[clientId]?.x ?? 0;
    playerMesh.position.y = state.players[clientId]?.y ?? (state.camera?.bottom + CONFIG.PLAYER_RADIUS + 0.5) ?? -5;
    playerMesh.position.z = 0; // Players are at z=0
    playerMesh.visible = state.players[clientId]?.isPlaying ?? false; // Initially hide if not playing

    state.players[clientId] = { ...(state.players[clientId] || {}), mesh: playerMesh }; // Store mesh reference
    state.scene.add(playerMesh);
}

function removePlayerObject(clientId) {
    if (state.players[clientId]?.mesh && state.scene) {
        console.log("Removing player object for:", clientId);
        state.scene.remove(state.players[clientId].mesh);
        state.players[clientId].mesh.geometry.dispose();
        state.players[clientId].mesh.material.dispose();
    }
    delete state.players[clientId]; // Remove from local cache
}

function updatePlayerObjects() {
    if (!state.gameRunning || state.gameStatus !== 'playing') {
        // Hide non-local player meshes when not actively playing
        for (const clientId in state.players) {
             if (clientId !== room.clientId && state.players[clientId]?.mesh) {
                 state.players[clientId].mesh.visible = false;
             }
        }
        return;
    }

    for (const clientId in state.players) {
        const playerData = state.players[clientId];
        const playerMesh = playerData?.mesh;

        if (clientId === room.clientId || !playerMesh) continue; // Skip local player or if mesh doesn't exist

        // Update visibility based on playing status and dead status
        playerMesh.visible = playerData.isPlaying && !playerData.isDead;

        if (playerMesh.visible) {
            // Smoothly interpolate position for other players
            playerMesh.position.lerp(new THREE.Vector3(playerData.x, playerData.y, 0), 0.2); // Adjust lerp factor as needed

            // Update color based on health/status (optional)
             const healthRatio = Math.max(0, Math.min(1, (playerData.health ?? playerData.maxHealth ?? 100) / (playerData.maxHealth ?? 100) ));
             const baseColor = playerData.isHost ? 0xffff00 : 0x00ddff;
             playerMesh.material.color.lerp(new THREE.Color(baseColor).lerp(new THREE.Color(0xff0000), 1 - healthRatio), 0.1);
             playerMesh.material.opacity = 0.6 + healthRatio * 0.4; // Fade out slightly at low health
        }
    }
}

// --- Host Logic ---
function becomeHost() {
    state.isHost = true;
    state.hostId = room.clientId;
    console.log("Setting self as host:", room.clientId);
     // Update own presence to reflect host status
     room.updatePresence({ isHost: true });
     // Initialize room state as the host
     room.updateRoomState({
         gameStatus: 'lobby',
         hostId: room.clientId,
         settings: state.settings, // Initial default settings
         audioUrl: null,
         gameSeed: null,
         startTime: null,
     });
     UI.setSettingsEnabled(true);
     UI.setHostControlsEnabled(true);
     UI.showLobby();
     UI.updatePlayerListUI();
     UI.updateOverlayMessage("You are the host. Upload audio and configure settings.");
}

function attemptHostElection() {
     // Simple election: first player (by sorted ID) in the peer list becomes host
     // More robust election might be needed in unreliable networks
     const playerIds = Object.keys(room.peers).sort();
     if (playerIds.length > 0 && !state.hostId) {
         if (playerIds[0] === room.clientId) {
             console.log("Attempting host election - becoming host.");
             becomeHost();
         } else {
             console.log(`Attempting host election - waiting for host ${playerIds[0]}`);
             // Assume the first player will claim host status via roomState or presence
             UI.setSettingsEnabled(false);
             UI.setHostControlsEnabled(false);
         }
     }
}


function handleHostDisconnect() {
     stopGame("Host disconnected"); // End the current game
     state.isHost = false;
     state.hostId = null;
     state.gameStatus = 'lobby'; // Reset status
     UI.showLobby();
     UI.showOverlay("Host disconnected. Returning to lobby...", false);
     // Attempt to elect a new host after a short delay
     setTimeout(() => {
         if (!state.hostId && Object.keys(room.peers).length > 0) {
             attemptHostElection();
         } else if (Object.keys(room.peers).length === 0) {
             // If everyone left, just wait
             UI.updateOverlayMessage("Room is empty.");
         } else {
             // A new host was likely elected via presence updates, update UI
             UI.updatePlayerListUI();
         }
     }, 2000); // Wait 2 seconds before attempting election
 }


export function hostUpdateSettings(newSettings) {
    if (!state.isHost) return;
    state.settings = { ...newSettings };
    state.maxHealth = state.settings.startHealth; // Update max health based on setting

    const presenceUpdate = { maxHealth: state.settings.startHealth };
    // Update local player health *only if changed and not playing*
    if (!state.gameRunning && state.playerHealth !== state.settings.startHealth) {
        state.playerHealth = state.settings.startHealth;
        presenceUpdate.health = state.settings.startHealth;
        UI.updateGameStatsUI();
        UI.updateHealthVisuals();
    }
    room.updatePresence(presenceUpdate); // Update own maxHealth (and possibly health)
    room.updateRoomState({ settings: state.settings }); // Broadcast new settings
    console.log("Host updated settings in room state:", state.settings);
}

export function hostUploadAudio(file) {
    if (!state.isHost) return;
    const { loadingMessage, startButton, overlayMessage } = UI.uiElements;

    loadingMessage.style.display = 'block';
    if(startButton) startButton.disabled = true;
    overlayMessage.textContent = "Uploading audio...";

    websim.upload(file)
        .then(url => {
            console.log("Audio uploaded successfully:", url);
            state.audioUrl = url;
             // Load audio locally for the host FIRST
             loadAudioFromUrl(url, true) // Pass true for isHost
                 .then(() => {
                    // Only update room state *after* host has loaded successfully
                    room.updateRoomState({ audioUrl: url });
                    overlayMessage.textContent = `Audio ready: ${file.name}. Waiting for players...`;
                    checkIfAllReady(); // Re-check if start button should be enabled
                 })
                 .catch(hostLoadError => {
                     console.error("Host failed to load the uploaded audio:", hostLoadError);
                     overlayMessage.textContent = "Error processing audio after upload. Please try another file.";
                     loadingMessage.style.display = 'none';
                     if(startButton) startButton.disabled = true;
                     state.audioUrl = null;
                     room.updateRoomState({ audioUrl: null }); // Clear URL if host failed
                 });
        })
        .catch(uploadError => {
            console.error("Error uploading audio:", uploadError);
            overlayMessage.textContent = "Audio upload failed. Please try again.";
            loadingMessage.style.display = 'none';
             if(startButton) startButton.disabled = true;
            state.audioUrl = null;
            room.updateRoomState({ audioUrl: null });
        });
}

export function hostStartGame() {
    if (!state.isHost || state.gameStatus !== 'lobby') return;

    if (!checkIfAllReady()) {
        console.warn("Host tried to start game, but not all players are ready or audio not loaded.");
        UI.updateOverlayMessage("Cannot start: Ensure audio is uploaded and all players are Ready.");
        return;
    }

     if (CONFIG.getEnabledPatternNames().length === 0) {
         console.error("Cannot start game: No bullet patterns selected.");
         UI.showOverlay("Please enable at least one bullet pattern in the settings.");
         return; // Prevent starting
     }

    console.log("Host is starting the game...");
    state.gameSeed = Date.now(); // Generate seed
    UTILS.setSeed(state.gameSeed);
    state.startTime = performance.now() + 1500; // Schedule start slightly in the future for sync

    // Update room state to trigger loading/start on all clients
    room.updateRoomState({
        gameStatus: 'loading',
        gameSeed: state.gameSeed,
        startTime: state.startTime, // Send planned start time
    });

    // Host also transitions state locally
    handleGameStatusChange('loading');

    // Short delay before actually starting the game loop locally
    // to allow clients time to receive the 'loading' status and seed.
    setTimeout(() => {
         if (state.gameStatus === 'loading') { // Check status hasn't changed again
             handleGameStatusChange('playing'); // Transition to playing
             room.updateRoomState({ gameStatus: 'playing' }); // Inform others game is now playing
         }
    }, 1500); // Match the scheduled start time offset
}

// --- Client Logic ---

function toggleReady() {
    if (state.gameStatus !== 'lobby') return; // Can only ready up in lobby

    const currentPresence = state.players[room.clientId];
    if (!currentPresence) {
        console.error("Cannot toggle ready: Local presence not found.");
        return;
    }
    const newReadyState = !currentPresence.isReady;
    room.updatePresence({ isReady: newReadyState });
    console.log(`Player ${room.clientId} toggled ready state to: ${newReadyState}`);
    // UI update will happen via presence subscription
}

function applyHostSettings(hostSettings) {
    if (!hostSettings) return;
    console.log("Applying settings from host:", hostSettings);
    state.settings = { ...hostSettings };
    state.maxHealth = state.settings.startHealth;
    // Update UI elements to reflect host settings
    UI.updateSettingsSlidersFromState(); // Make sliders match state
    UI.updateSettingsDisplay(); // Update text values
    UI.updatePatternCheckboxesFromState(); // Update pattern checkboxes
     // Update own presence maxHealth (and potentially health if not playing)
     const presenceUpdate = { maxHealth: state.settings.startHealth };
     if (!state.gameRunning && state.playerHealth !== state.settings.startHealth) {
        state.playerHealth = state.settings.startHealth;
        presenceUpdate.health = state.settings.startHealth;
     }
     room.updatePresence(presenceUpdate);
}

async function loadAudioFromUrl(url, isHost = false) {
     const { audioPlayer, loadingMessage, startButton, overlayMessage } = UI.uiElements;
     if (!audioPlayer || !url) return Promise.reject("Audio player or URL missing");

     console.log(`${isHost ? "Host" : "Client"} loading audio from URL:`, url);
     if(loadingMessage) loadingMessage.style.display = 'block';
     if(startButton && !isHost) startButton.disabled = true; // Clients can't start
     if(overlayMessage && !isHost) overlayMessage.textContent = "Loading audio from host...";

     // Reset previous audio state
     AUDIO.closeAudioContext();
     if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
         URL.revokeObjectURL(audioPlayer.src);
     }
     audioPlayer.removeAttribute('src'); // Clear src before setting new one
     await new Promise(resolve => setTimeout(resolve, 50)); // Short delay

     // Use the direct URL - Requires CORS headers on the server hosting the audio
     // If using websim.upload, CORS should be handled.
     audioPlayer.crossOrigin = "anonymous";
     audioPlayer.src = url;

     return new Promise((resolve, reject) => {
         audioPlayer.onloadedmetadata = () => {
            console.log("Audio metadata loaded.");
             const audioSetupResult = AUDIO.setupAudioContext(audioPlayer, startButton, overlayMessage);
             if (audioSetupResult) {
                 state.audioContext = audioSetupResult.audioContext;
                 state.analyser = audioSetupResult.analyser;
                 state.source = audioSetupResult.source;
                 state.dataArray = audioSetupResult.dataArray;
                 if(loadingMessage) loadingMessage.style.display = 'none';
                  if (isHost) {
                      overlayMessage.textContent = `Audio ready. Waiting for players...`;
                      checkIfAllReady(); // Host checks readiness again
                  } else {
                      overlayMessage.textContent = "Audio loaded. Ready up when ready!";
                      // Client sends confirmation
                      room.send({ type: 'audioLoaded' });
                  }
                 resolve(); // Resolve promise on successful load & setup
             } else {
                 console.error("Failed to setup audio context after loading metadata.");
                 if(loadingMessage) loadingMessage.style.display = 'none';
                 overlayMessage.textContent = "Error initializing audio processing.";
                  if(startButton) startButton.disabled = true;
                 reject(new Error("Audio context setup failed"));
             }
         };

         audioPlayer.onerror = (e) => {
            console.error("Error loading audio from URL:", e);
             if(loadingMessage) loadingMessage.style.display = 'none';
             overlayMessage.textContent = "Error loading audio from host.";
             if(startButton) startButton.disabled = true;
             reject(new Error("Audio loading failed"));
         };

         audioPlayer.load(); // Explicitly call load
     });
}

// --- Game State Synchronization ---

function handleGameStatusChange(newStatus) {
     console.log(`Game status changing from ${state.gameStatus} to ${newStatus}`);
     state.gameStatus = newStatus;

     switch (newStatus) {
         case 'lobby':
             stopGame("Returning to lobby"); // Ensure game loop stops cleanly
             resetGameState(); // Reset positions, health, etc.
             UI.showLobby();
             UI.hideReplayControls(); // Ensure replay controls hidden
             UI.setHostControlsEnabled(state.isHost); // Re-enable host controls
              UI.setSettingsEnabled(state.isHost); // Only host can change settings in lobby
              room.updatePresence({ isPlaying: false, isReady: false, isDead: false, health: state.maxHealth }); // Reset presence status
              // Make all player meshes invisible in lobby
             for (const clientId in state.players) {
                  if (state.players[clientId]?.mesh) {
                      state.players[clientId].mesh.visible = false;
                  }
              }
             break;
         case 'loading':
             UI.hideLobby(); // Hide lobby UI
             UI.showOverlay("Loading game...", false); // Show loading screen
             // Set seed for deterministic simulation
             if (state.gameSeed) {
                 UTILS.setSeed(state.gameSeed);
             } else if (state.isHost) {
                  // Should not happen if hostStartGame was called, but safety check
                  state.gameSeed = Date.now();
                  UTILS.setSeed(state.gameSeed);
                  room.updateRoomState({ gameSeed: state.gameSeed });
             } else {
                  console.error("Client entered loading state without a game seed!");
                  // Request seed? or wait? For now, log error.
             }
             resetGameState(); // Reset game state but keep settings/seed
             break;
         case 'playing':
             if (state.audioUrl && state.gameSeed) {
                  console.log("Initiating game start sequence...");
                  // Ensure seed is set just before starting
                  UTILS.setSeed(state.gameSeed);
                  // Make own player mesh visible
                  if (state.player) state.player.visible = true;
                  // Set isPlaying status
                  room.updatePresence({ isPlaying: true, isDead: false, health: state.maxHealth }); // Reset health/dead status at start
                  // Initiate the actual game start (loads audio context, starts loop)
                  initiateGameStartSequence(true); // Pass flag to indicate multiplayer start
             } else {
                  console.error("Cannot start playing: Missing audio URL or game seed.");
                  handleGameStatusChange('lobby'); // Go back to lobby if prerequisites missing
                  if (state.isHost) room.updateRoomState({ gameStatus: 'lobby' });
             }
             break;
         case 'gameOver':
             // Stop game loop locally (stopGame handles overlay)
             stopGame("Game Over");
             // Could show a scoreboard here
             UI.showLobby(); // For now, just return to lobby UI elements
             UI.updateOverlayMessage("Game Over! Return to lobby.");
             break;
     }
}

// Called periodically by host in lobby
function checkIfAllReady() {
    if (!state.isHost || state.gameStatus !== 'lobby') return false;

    const { startButton } = UI.uiElements;
    if (!startButton) return false;

    const playersArray = Object.values(state.players);
    const allReady = playersArray.length > 0 && playersArray.every(p => p.isReady);
    const audioLoaded = !!state.audioUrl; // Check if host has processed an audio file

    const canStart = allReady && audioLoaded;
    startButton.disabled = !canStart;

    if (canStart) {
        UI.updateOverlayMessage("All players ready. Press Start!");
    } else if (!audioLoaded) {
        UI.updateOverlayMessage("Host needs to upload audio.");
    } else {
        UI.updateOverlayMessage("Waiting for all players to be Ready...");
    }
    return canStart;
}

// Check if only one player (or none) is left alive
function checkGameOverCondition() {
    if (state.gameStatus !== 'playing') return;

    const alivePlayers = Object.values(state.players).filter(p => p.isPlaying && !p.isDead);

    // Game ends if 0 or 1 players are left alive
    if (alivePlayers.length <= 1) {
        console.log("Game over condition met. Players left:", alivePlayers.length);
        if (state.isHost) {
            // Host declares game over
            room.updateRoomState({ gameStatus: 'gameOver' });
            handleGameStatusChange('gameOver'); // Host transitions locally too
        }
        // Clients will transition via roomState update
    }
}


// Player reports their own death via presence update
export function reportDeath() {
    if (state.gameStatus !== 'playing' || state.players[room.clientId]?.isDead) return;

     console.log(`Player ${room.clientId} reporting death.`);
     room.updatePresence({ isDead: true, isPlaying: false }); // Update presence
     // isPlaying=false stops local updates and hides mesh via updatePlayerObjects

     // Optionally send an event (though presence handles the state)
     // room.send({ type: 'playerDied' });

     // Game over check will happen naturally via presence update subscription
}


// Update loop for sending local player presence
// Call this periodically from the main game loop (e.g., every 100ms)
let lastPresenceUpdateTime = 0;
const PRESENCE_UPDATE_INTERVAL = 100; // ms

export function sendPresenceUpdate(force = false) {
     const now = performance.now();
     if (!force && now - lastPresenceUpdateTime < PRESENCE_UPDATE_INTERVAL) {
         return; // Throttle updates
     }
     if (!room.clientId || !state.players[room.clientId] || state.gameStatus !== 'playing') {
         return; // Don't send if not playing or data missing
     }

     lastPresenceUpdateTime = now;
     const localPlayer = state.players[room.clientId];
     const presenceData = {
         x: state.player.position.x,
         y: state.player.position.y,
         health: state.playerHealth,
         isDead: state.playerHealth <= 0, // Ensure isDead is accurate
         // Only include fields that change frequently during gameplay
     };

     // Include isPlaying only if it changed (shouldn't change often mid