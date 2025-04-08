// --- Multiplayer Logic using WebsimSocket ---
import { state } from './game.js';
import * as UI from './ui.js';
import * as CONFIG from './config.js';
import * as UTILS from './utils.js';
import { resetGameState, startGame as initiateGameStartSequence, stopGame } from './game.js'; // Import core game functions

// --- Websim Room Initialization ---
export const room = new WebsimSocket();

export async function initializeMultiplayer() {
    try {
        await room.initialize();
        console.log("WebsimSocket Initialized. Client ID:", room.clientId);

        setupEventHandlers();
        subscribeToUpdates();

        // Initial presence: not ready, not playing, maybe host if first player?
        const initialPresence = {
            clientId: room.clientId,
            username: room.peers[room.clientId]?.username || 'Player',
            avatarUrl: room.peers[room.clientId]?.avatarUrl || '',
            isReady: false,
            isPlaying: false,
            isHost: false, // Will be updated by room state or first player logic
            x: 0,
            y: -5, // Initial position (will be updated)
            health: state.settings.startHealth || CONFIG.defaultSettings.startHealth,
            isDead: false,
            score: 0,
        };
        room.updatePresence(initialPresence);
        state.localPlayerId = room.clientId; // Store local client ID

        // Check if we are the first player, potentially making us the host
        if (Object.keys(room.peers).length === 1) {
            console.log("First player, becoming host.");
            becomeHost();
        } else {
            // If joining, check roomState for existing host and settings
             console.log("Joined existing room. Waiting for host state...");
             UI.setSettingsEnabled(false); // Clients can't change settings initially
             UI.setHostControlsEnabled(false);
             UI.showLobby();
             UI.updatePlayerListUI();
             if(room.roomState?.settings) {
                 console.log("Applying existing room settings:", room.roomState.settings);
                 applyHostSettings(room.roomState.settings);
             }
             if (room.roomState?.gameStatus) {
                 handleGameStatusChange(room.roomState.gameStatus);
             }
        }
         UI.updateOverlayMessage("Connected to lobby. Ready up!");


    } catch (error) {
        console.error("Failed to initialize WebsimSocket:", error);
        UI.showOverlay("Error connecting to server. Please refresh.", false);
        // Handle connection failure UI
    }
}

function setupEventHandlers() {
    room.onmessage = (event) => {
        const data = event.data;
        console.log("Received message:", data);
        switch (data.type) {
            case "connected":
                console.log(`Player connected: ${data.clientId}, ${data.username}`);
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
                UI.updatePlayerListUI();
                break;
            case "disconnected":
                console.log(`Player disconnected: ${data.clientId}, ${data.username}`);
                 UI.updatePlayerListUI();
                // If the host disconnected, need to handle host migration or end game
                if (data.clientId === state.hostId) {
                    console.warn("Host disconnected!");
                    handleHostDisconnect();
                }
                 // If player disconnected during game, mark them as 'dead' or remove?
                 if(state.players[data.clientId]) {
                     state.players[data.clientId].isPlaying = false;
                     state.players[data.clientId].isDead = true; // Mark as dead
                     if(state.players[data.clientId].mesh) {
                        state.scene?.remove(state.players[data.clientId].mesh); // Remove mesh from scene
                     }
                      delete state.players[data.clientId]; // Remove from active players state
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
                      state.players[data.clientId].isDead = true;
                      state.players[data.clientId].isPlaying = false; // Stop moving etc.
                      // Optionally hide or change appearance of the player mesh
                      if(state.players[data.clientId].mesh) {
                          state.players[data.clientId].mesh.visible = false;
                      }
                  }
                   checkGameOverCondition(); // Check if game should end now
                  break;

            default:
                console.log("Received unhandled event type:", data.type);
        }
    };
}

function subscribeToUpdates() {
    // --- Presence Updates ---
    room.subscribePresence((presence) => {
        state.players = { ...presence }; // Update local state cache of all players
        // Update host status based on presence data
        const hostEntry = Object.values(state.players).find(p => p.isHost);
        if (hostEntry) {
            state.hostId = hostEntry.clientId;
            state.isHost = room.clientId === state.hostId;
        } else if (!state.hostId && Object.keys(room.peers).length > 0 && !state.gameRunning) {
             // If no host is set and peers exist, attempt host election (e.g., first player)
             attemptHostElection();
        }

        // Update UI based on presence changes
         UI.updatePlayerListUI();
         UI.updateMultiplayerGameStats(); // Update player count in game UI

        // Update player objects in the game world (position, health, ready status etc)
        updatePlayerObjects();

        // Check if all *playing* players are ready (for host to enable start)
        if (state.isHost && state.gameStatus === 'lobby') {
            checkIfAllReady();
        }
    });

    // --- Room State Updates ---
    room.subscribeRoomState((roomState) => {
        console.log("Room state updated:", roomState);

        // Apply settings if received from host
        if (roomState.settings && !state.isHost) {
            applyHostSettings(roomState.settings);
        }

         // Update game seed if received
         if (roomState.gameSeed && roomState.gameSeed !== state.gameSeed) {
             state.gameSeed = roomState.gameSeed;
             console.log("Received game seed:", state.gameSeed);
             UTILS.setSeed(state.gameSeed); // Set seed for deterministic simulation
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

         // Update start time if received
         if (roomState.startTime && roomState.startTime !== state.startTime) {
             state.startTime = roomState.startTime;
             console.log("Received game start time:", state.startTime);
             // Game loop might use this to sync elapsed time
         }

        // Handle game status changes (lobby, loading, playing, gameOver)
        if (roomState.gameStatus && roomState.gameStatus !== state.gameStatus) {
            handleGameStatusChange(roomState.gameStatus);
        }

         // Update Host ID from room state if present
         if (roomState.hostId && roomState.hostId !== state.hostId) {
             state.hostId = roomState.hostId;
             state.isHost = room.clientId === state.hostId;
             console.log("Host updated via roomState:", state.hostId, "Is local host:", state.isHost);
              UI.setSettingsEnabled(state.isHost);
              UI.setHostControlsEnabled(state.isHost);
              UI.updatePlayerListUI(); // Refresh list to show new host
         }

    });

    // --- Presence Update Requests (e.g., dealing damage) ---
    // In this game, damage comes from bullets/boss, which are deterministic based on seed.
    // Players update their OWN health via updatePresence when hit.
    // So, requestPresenceUpdate might not be needed for damage, unless players could shoot each other.
    // Let's keep it simple for now and have players manage their own health updates.
    /*
    room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
        // Handle requests like 'takeDamage', 'applyBuff', etc.
        // This client would then calculate the effect and call room.updatePresence()
    });
    */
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
     // Simple election: first player in the peer list becomes host
     // More robust election might be needed in unreliable networks
     const playerIds = Object.keys(room.peers).sort();
     if (playerIds.length > 0 && playerIds[0] === room.clientId) {
         console.log("Attempting host election - becoming host.");
         becomeHost();
     } else if (playerIds.length > 0) {
         console.log(`Attempting host election - waiting for host ${playerIds[0]}`);
         // Assume the first player will claim host status via roomState or presence
          UI.setSettingsEnabled(false);
          UI.setHostControlsEnabled(false);
     }
}


function handleHostDisconnect() {
     stopGame("Host disconnected"); // End the current game
     state.isHost = false;
     state.hostId = null;
     UI.showOverlay("Host disconnected. Returning to lobby...", false);
     // Attempt to elect a new host after a short delay
     setTimeout(() => {
         if (!state.hostId && Object.keys(room.peers).length > 0) {
             attemptHostElection();
         } else if (Object.keys(room.peers).length === 0) {
             // If everyone left, just wait
             UI.updateOverlayMessage("Room is empty.");
         }
     }, 2000); // Wait 2 seconds before attempting election
 }


export function hostUpdateSettings(newSettings) {
    if (!state.isHost) return;
    state.settings = { ...newSettings };
    state.maxHealth = state.settings.startHealth; // Update max health based on setting
    // Ensure local player health matches if changed before game start
    if (state.gameStatus !== 'playing' && state.players[room.clientId]) {
         state.players[room.clientId].health = state.settings.startHealth;
         room.updatePresence({ health: state.settings.startHealth });
         state.playerHealth = state.settings.startHealth; // Also update the global state used by UI
         UI.updateGameStatsUI();
    }
    room.updateRoomState({ settings: state.settings });
    console.log("Host updated settings in room state:", state.settings);
}

export function hostUploadAudio(file) {
    if (!state.isHost) return;
    const { loadingMessage, startButton, overlayMessage } = UI.uiElements;

    loadingMessage.style.display = 'block';
    startButton.disabled = true;
    overlayMessage.textContent = "Uploading audio...";

    websim.upload(file)
        .then(url => {
            console.log("Audio uploaded successfully:", url);
            state.audioUrl = url;
            room.updateRoomState({ audioUrl: url });
            overlayMessage.textContent = `Audio ready: ${file.name}. Waiting for players...`;
             // Load audio locally for the host
             loadAudioFromUrl(url, true); // Pass true for isHost
        })
        .catch(error => {
            console.error("Error uploading audio:", error);
            overlayMessage.textContent = "Audio upload failed. Please try again.";
            loadingMessage.style.display = 'none';
            startButton.disabled = true;
            state.audioUrl = null;
            room.updateRoomState({ audioUrl: null });
        });
}

export function hostStartGame()

