// Multiplayer Game Management

import { state, startGame, stopGame, resetGameState } from './game.js';
import * as UI from './ui.js';
import { setupAudioContext } from './audio.js';
import { setSeed } from './utils.js';

// Multiplayer state management
export const multiplayerState = {
    room: null,             // WebsimSocket instance
    isHost: false,          // Whether the current client is the host
    isReady: false,         // Whether the current client is ready
    isSpectating: false,    // Whether the current client is spectating
    roomId: null,           // Current room ID
    gameInProgress: false,  // Whether a game is currently in progress
    hostId: null,           // ID of the host client
    audioLoaded: false,     // Whether the host's audio is loaded
    audioUrl: null,         // URL for the audio file
    hostSettings: null,     // Game settings from the host
    hostPatterns: null,     // Enabled bullet patterns from the host
    hostStartTime: 0,       // When the host started the game (server time)
    localStartDelay: 0,     // Delay between receiving the start signal and starting locally
};

let uiElements = {};

// Initialize multiplayer components and UI
export function initMultiplayer() {
    cacheMultiplayerUIElements();
    setupMultiplayerEventListeners();
}

// Cache all the multiplayer UI elements
function cacheMultiplayerUIElements() {
    uiElements = {
        multiplayerButton: document.getElementById('multiplayer-button'),
        multiplayerOverlay: document.getElementById('multiplayer-overlay'),
        createRoomButton: document.getElementById('create-room-button'),
        joinRoomButton: document.getElementById('join-room-button'),
        joinRoomId: document.getElementById('join-room-id'),
        readyButton: document.getElementById('ready-button'),
        leaveRoomButton: document.getElementById('leave-room-button'),
        backToMainButton: document.getElementById('back-to-main-button'),
        roomIdDisplay: document.getElementById('room-id').querySelector('span'),
        playerCountDisplay: document.getElementById('player-count').querySelector('span'),
        lobbyPlayersList: document.getElementById('lobby-players-list'),
        lobbyStatus: document.getElementById('lobby-status'),
        connectedPlayers: document.getElementById('connected-players'),
        playersList: document.getElementById('players-list')
    };
}

// Set up event listeners for multiplayer controls
function setupMultiplayerEventListeners() {
    uiElements.multiplayerButton?.addEventListener('click', () => showMultiplayerOverlay());
    uiElements.createRoomButton?.addEventListener('click', createRoom);
    uiElements.joinRoomButton?.addEventListener('click', () => {
        const roomId = uiElements.joinRoomId?.value.trim();
        if (roomId) joinRoom(roomId);
    });
    uiElements.readyButton?.addEventListener('click', toggleReady);
    uiElements.leaveRoomButton?.addEventListener('click', leaveRoom);
    uiElements.backToMainButton?.addEventListener('click', hideMultiplayerOverlay);
}

// Show the multiplayer lobby overlay
export function showMultiplayerOverlay() {
    if (uiElements.multiplayerOverlay) {
        uiElements.multiplayerOverlay.style.display = 'flex';
    }
    if (UI.uiElements.overlay) {
        UI.uiElements.overlay.style.display = 'none';
    }
    updateLobbyUI();
}

// Hide the multiplayer lobby overlay
export function hideMultiplayerOverlay() {
    if (uiElements.multiplayerOverlay) {
        uiElements.multiplayerOverlay.style.display = 'none';
    }
    if (UI.uiElements.overlay) {
        UI.uiElements.overlay.style.display = 'flex';
    }
}

// Create a new multiplayer room
async function createRoom() {
    try {
        if (multiplayerState.room) {
            await multiplayerState.room.disconnect();
        }
        
        multiplayerState.room = new WebsimSocket();
        await multiplayerState.room.initialize();
        
        multiplayerState.isHost = true;
        multiplayerState.isReady = false;
        multiplayerState.isSpectating = false;
        multiplayerState.roomId = multiplayerState.room.roomId;
        multiplayerState.gameInProgress = false;
        multiplayerState.hostId = multiplayerState.room.clientId;
        
        // Initialize room state
        await multiplayerState.room.updateRoomState({
            gameInProgress: false,
            hostId: multiplayerState.room.clientId,
            audioLoaded: false,
            audioUrl: null,
            gameSeed: Date.now(), // Generate a random seed
            gameSettings: null,
            enabledPatterns: null,
            startTime: 0
        });
        
        // Initialize presence
        await multiplayerState.room.updatePresence({
            isHost: true,
            isReady: false,
            isSpectating: false,
            playerHealth: 100,
            playerPosition: { x: 0, y: 0 }
        });
        
        // Subscribe to presence changes
        multiplayerState.room.subscribePresence(handlePresenceUpdate);
        
        // Subscribe to room state changes
        multiplayerState.room.subscribeRoomState(handleRoomStateUpdate);
        
        // Subscribe to presence update requests
        multiplayerState.room.subscribePresenceUpdateRequests(handlePresenceUpdateRequest);
        
        // Handle messages
        multiplayerState.room.onmessage = handleRoomMessage;
        
        updateLobbyUI();
        
        // Update status
        setLobbyStatus(`Room created! Share the Room ID: ${multiplayerState.roomId}`);
    } catch (error) {
        console.error('Error creating room:', error);
        setLobbyStatus(`Error creating room: ${error.message}`);
    }
}

// Join an existing multiplayer room
async function joinRoom(roomId) {
    try {
        if (multiplayerState.room) {
            await multiplayerState.room.disconnect();
        }
        
        multiplayerState.room = new WebsimSocket({ roomId });
        await multiplayerState.room.initialize();
        
        multiplayerState.isHost = false;
        multiplayerState.isReady = false;
        multiplayerState.roomId = roomId;
        
        // Check if game is in progress to set spectating status
        const gameInProgress = multiplayerState.room.roomState.gameInProgress;
        multiplayerState.isSpectating = gameInProgress;
        multiplayerState.gameInProgress = gameInProgress;
        multiplayerState.hostId = multiplayerState.room.roomState.hostId;
        
        // Initialize presence
        await multiplayerState.room.updatePresence({
            isHost: false,
            isReady: false,
            isSpectating: gameInProgress,
            playerHealth: 100,
            playerPosition: { x: 0, y: 0 }
        });
        
        // Subscribe to presence changes
        multiplayerState.room.subscribePresence(handlePresenceUpdate);
        
        // Subscribe to room state changes
        multiplayerState.room.subscribeRoomState(handleRoomStateUpdate);
        
        // Subscribe to presence update requests
        multiplayerState.room.subscribePresenceUpdateRequests(handlePresenceUpdateRequest);
        
        // Handle messages
        multiplayerState.room.onmessage = handleRoomMessage;
        
        updateLobbyUI();
        
        // If joining a game in progress, handle spectator mode
        if (gameInProgress) {
            prepareSpectatorMode();
        }
        
        // Update status
        setLobbyStatus(gameInProgress 
            ? `Joined as a spectator. Game in progress!` 
            : `Joined room. Waiting for host to start the game.`);
    } catch (error) {
        console.error('Error joining room:', error);
        setLobbyStatus(`Error joining room: ${error.message}`);
    }
}

// Toggle player ready status
async function toggleReady() {
    if (!multiplayerState.room) return;
    
    multiplayerState.isReady = !multiplayerState.isReady;
    
    await multiplayerState.room.updatePresence({
        isReady: multiplayerState.isReady
    });
    
    updateLobbyUI();
    
    // If host and all players are ready, start the game
    if (multiplayerState.isHost && multiplayerState.isReady) {
        checkAllPlayersReady();
    }
}

// Check if all non-spectating players are ready and start the game if so
function checkAllPlayersReady() {
    if (!multiplayerState.isHost || !multiplayerState.room) return;
    
    const allReady = Object.values(multiplayerState.room.presence)
        .filter(player => !player.isSpectating) // Only consider non-spectating players
        .every(player => player.isReady);
    
    // Also check if the host has uploaded audio
    const audioLoaded = multiplayerState.room.roomState.audioLoaded;
    
    if (allReady && audioLoaded) {
        startMultiplayerGame();
    }
}

// Leave the current room
async function leaveRoom() {
    if (!multiplayerState.room) return;
    
    try {
        await multiplayerState.room.disconnect();
        
        // Reset multiplayer state
        multiplayerState.room = null;
        multiplayerState.isHost = false;
        multiplayerState.isReady = false;
        multiplayerState.isSpectating = false;
        multiplayerState.roomId = null;
        multiplayerState.gameInProgress = false;
        multiplayerState.hostId = null;
        
        updateLobbyUI();
        setLobbyStatus(`Left the room.`);
        
        // If in a game, return to main menu
        if (state.gameRunning) {
            stopGame("Left multiplayer room");
        }
        
        // Hide in-game player list
        hideConnectedPlayers();
    } catch (error) {
        console.error('Error leaving room:', error);
    }
}

// Prepare to spectate a game in progress
function prepareSpectatorMode() {
    const { roomState } = multiplayerState.room;
    
    if (!roomState.gameInProgress) return;
    
    // Get host settings and seed
    multiplayerState.hostSettings = roomState.gameSettings;
    multiplayerState.hostPatterns = roomState.enabledPatterns;
    multiplayerState.audioUrl = roomState.audioUrl;
    multiplayerState.hostStartTime = roomState.startTime;
    
    // Load audio from the host's URL
    if (multiplayerState.audioUrl) {
        loadAudioFromUrl(multiplayerState.audioUrl);
    }
    
    // Set game seed
    if (roomState.gameSeed) {
        setSeed(roomState.gameSeed);
    }
    
    setLobbyStatus(`Game is in progress. Preparing to join as spectator...`);
}

// Upload and share audio with other players
export async function uploadMultiplayerAudio(file) {
    if (!multiplayerState.isHost || !multiplayerState.room) return;
    
    try {
        // Upload to S3 (Returns the URL of the uploaded file)
        const url = await websim.upload(file);
        
        // Update room state with the audio URL
        await multiplayerState.room.updateRoomState({
            audioUrl: url,
            audioLoaded: true
        });
        
        setLobbyStatus(`Audio uploaded and shared with the room!`);
        
        return url;
    } catch (error) {
        console.error('Error uploading audio:', error);
        setLobbyStatus(`Error uploading audio: ${error.message}`);
        throw error;
    }
}

// Load audio from a URL
function loadAudioFromUrl(url) {
    const { audioPlayer } = UI.uiElements;
    
    if (!audioPlayer) return;
    
    // Show loading message
    setLobbyStatus('Loading audio from host...');
    
    // Clean up previous audio object URL
    if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
        URL.revokeObjectURL(audioPlayer.src);
    }
    
    // Set the new URL
    audioPlayer.src = url;
    
    // Handle errors and loading
    audioPlayer.onerror = (e) => {
        console.error("Error loading shared audio:", e);
        setLobbyStatus(`Error loading shared audio. You may not be able to spectate.`);
    };
    
    audioPlayer.onloadedmetadata = () => {
        // Setup audio context
        const audioSetupResult = setupAudioContext(audioPlayer);
        
        if (audioSetupResult) {
            // Update game state with the new context details
            state.audioContext = audioSetupResult.audioContext;
            state.analyser = audioSetupResult.analyser;
            state.source = audioSetupResult.source;
            state.dataArray = audioSetupResult.dataArray;
            
            setLobbyStatus('Audio loaded successfully. Ready to spectate!');
            
            // If the game is already in progress, join as spectator
            if (multiplayerState.gameInProgress) {
                joinGameInProgress();
            }
        } else {
            setLobbyStatus('Error initializing audio. Spectator mode may not work correctly.');
        }
    };
}

// Start a multiplayer game (host only)
async function startMultiplayerGame() {
    if (!multiplayerState.isHost || !multiplayerState.room) return;
    
    try {
        // Get current settings from state
        const gameSettings = { ...state.settings };
        
        // Get enabled patterns
        const enabledPatterns = Array.from(document.querySelectorAll('#pattern-list input[type="checkbox"]:checked'))
            .map(cb => cb.dataset.patternName);
        
        // Calculate server start time (now + a buffer to allow all clients to prepare)
        const startDelay = 3000; // 3 seconds buffer
        const serverTime = Date.now();
        const startTime = serverTime + startDelay;
        
        // Update room state with game start info
        await multiplayerState.room.updateRoomState({
            gameInProgress: true,
            gameSettings: gameSettings,
            enabledPatterns: enabledPatterns,
            startTime: startTime,
            // Seed and audio URL should already be set
        });
        
        // Broadcast start game event
        multiplayerState.room.send({
            type: "gameStarting",
            startTime: startTime,
            currentServerTime: serverTime
        });
        
        multiplayerState.gameInProgress = true;
        
        // Update the UI
        setLobbyStatus(`Game starting in ${startDelay/1000} seconds!`);
        updateLobbyUI();
        
        // Calculate local start delay
        multiplayerState.localStartDelay = startTime - Date.now();
        
        // Start the game locally after the delay
        setTimeout(() => {
            hideMultiplayerOverlay();
            applyHostSettings(gameSettings, enabledPatterns);
            startGame();
            showConnectedPlayers();
        }, multiplayerState.localStartDelay);
        
    } catch (error) {
        console.error('Error starting multiplayer game:', error);
        setLobbyStatus(`Error starting game: ${error.message}`);
    }
}

// Join a game that's already in progress as a spectator
function joinGameInProgress() {
    if (!multiplayerState.room || !multiplayerState.gameInProgress) return;
    
    try {
        const { roomState } = multiplayerState.room;
        const currentTime = Date.now();
        
        // Calculate how far into the game we are
        const gameElapsedTime = currentTime - roomState.startTime;
        
        if (gameElapsedTime < 0) {
            // Game hasn't started yet, wait for it
            setTimeout(() => joinGameInProgress(), Math.abs(gameElapsedTime) + 100);
            setLobbyStatus(`Game starts in ${Math.abs(gameElapsedTime)/1000} seconds...`);
            return;
        }
        
        // Apply host settings
        applyHostSettings(roomState.gameSettings, roomState.enabledPatterns);
        
        // Start the audio at the correct position
        const { audioPlayer } = UI.uiElements;
        if (audioPlayer) {
            const secondsElapsed = gameElapsedTime / 1000;
            audioPlayer.currentTime = secondsElapsed;
        }
        
        // Hide lobby and show game
        hideMultiplayerOverlay();
        showConnectedPlayers();
        
        // Start the game in spectator mode
        state.multiplayerSpectating = true;
        startGame();
        
        // Update presence to indicate spectating
        multiplayerState.room.updatePresence({
            isSpectating: true
        });
        
    } catch (error) {
        console.error('Error joining game in progress:', error);
        setLobbyStatus(`Error joining game: ${error.message}`);
    }
}

// Apply settings from the host
function applyHostSettings(settings, enabledPatterns) {
    if (!settings || !enabledPatterns) return;
    
    // Apply game settings
    state.settings = { ...settings };
    state.maxHealth = settings.startHealth;
    state.playerHealth = settings.startHealth;
    
    // Apply pattern settings
    const patternCheckboxes = document.querySelectorAll('#pattern-list input[type="checkbox"]');
    patternCheckboxes.forEach(checkbox => {
        const patternName = checkbox.dataset.patternName;
        checkbox.checked = enabledPatterns.includes(patternName);
    });
    
    // Update settings UI to match
    UI.updateSettingsDisplay();
}

// Handle presence updates from other clients
function handlePresenceUpdate(presence) {
    updateLobbyPlayersList();
    updateConnectedPlayersList();
    
    // If host, check if all players are ready
    if (multiplayerState.isHost) {
        checkAllPlayersReady();
    }
}

// Handle the room state update
function handleRoomStateUpdate(roomState) {
    // Update local state based on room state
    multiplayerState.gameInProgress = roomState.gameInProgress;
    multiplayerState.hostId = roomState.hostId;
    
    // If the game is now in progress and we're not the host (who triggered it),
    // and we're not already spectating, prepare to join
    if (roomState.gameInProgress && !multiplayerState.isHost && !multiplayerState.isSpectating) {
        multiplayerState.isSpectating = true;
        prepareSpectatorMode();
    }
}

// Handle presence update requests (e.g., for damage)
function handlePresenceUpdateRequest(updateRequest, fromClientId) {
    const clientId = multiplayerState.room.clientId;
    
    // Handle damage from bullets or boss
    if (updateRequest.type === 'damage' && !state.multiplayerSpectating) {
        const clientPresence = multiplayerState.room.presence[clientId];
        if (clientPresence) {
            const newHealth = Math.max(0, clientPresence.playerHealth - updateRequest.amount);
            
            // Update and broadcast the updated presence
            multiplayerState.room.updatePresence({
                playerHealth: newHealth,
                dead: newHealth <= 0
            });
            
            // Update local game state
            state.playerHealth = newHealth;
            
            // Update UI
            UI.updateGameStatsUI();
            UI.updateHealthVisuals();
        }
    }
}

// Handle the room message (event)
function handleRoomMessage(event) {
    const data = event.data;
    
    switch (data.type) {
        case "connected":
            console.log(`Client ${data.clientId} (${data.username}) connected`);
            updateLobbyPlayersList();
            updateConnectedPlayersList();
            break;
            
        case "disconnected":
            console.log(`Client ${data.clientId} (${data.username}) disconnected`);
            
            // If the host disconnected, handle that special case
            if (data.clientId === multiplayerState.hostId) {
                handleHostDisconnect();
            }
            
            updateLobbyPlayersList();
            updateConnectedPlayersList();
            break;
            
        case "gameStarting":
            // Non-host clients receive this to synchronize game start
            if (!multiplayerState.isHost) {
                const clientTime = Date.now();
                const serverTimeOffset = data.currentServerTime - clientTime;
                const adjustedStartTime = data.startTime - serverTimeOffset;
                
                multiplayerState.localStartDelay = adjustedStartTime - clientTime;
                
                setLobbyStatus(`Game starting in ${multiplayerState.localStartDelay/1000} seconds!`);
                
                // Start the game locally after the delay
                setTimeout(() => {
                    if (!multiplayerState.isSpectating) {
                        hideMultiplayerOverlay();
                        startGame();
                        showConnectedPlayers();
                    }
                }, multiplayerState.localStartDelay);
            }
            break;
            
        case "playerHit":
            // Visual/audio effects when another player is hit
            // (Implement as needed)
            break;
            
        case "gameOver":
            // Handle when a player broadcasts game over
            break;
            
        default:
            console.log("Received unknown event:", data);
    }
}

// Handle the host disconnection
function handleHostDisconnect() {
    if (multiplayerState.isHost) return; // Not applicable if we are the host
    
    setLobbyStatus(`Host disconnected. Game session ended.`);
    
    // End the game if it was running
    if (state.gameRunning) {
        stopGame("Host disconnected");
    }
    
    // Offer option to become the new host or leave
    const becomeHostHTML = `
        <div class="host-disconnect-prompt">
            <p>The host disconnected. Would you like to become the new host?</p>
            <button id="become-host-button" class="button primary-action">Become Host</button>
            <button id="leave-after-host-disconnect" class="button secondary-action">Leave Room</button>
        </div>
    `;
    
    const lobbyStatusEl = document.getElementById('lobby-status');
    if (lobbyStatusEl) {
        lobbyStatusEl.innerHTML = becomeHostHTML;
        
        // Add event listeners
        document.getElementById('become-host-button')?.addEventListener('click', becomeNewHost);
        document.getElementById('leave-after-host-disconnect')?.addEventListener('click', leaveRoom);
    }
}

// Become the new host after the previous host disconnected
async function becomeNewHost() {
    if (!multiplayerState.room) return;
    
    try {
        multiplayerState.isHost = true;
        multiplayerState.hostId = multiplayerState.room.clientId;
        
        // Update room state
        await multiplayerState.room.updateRoomState({
            hostId: multiplayerState.room.clientId,
            gameInProgress: false, // Reset game state
        });
        
        // Update presence
        await multiplayerState.room.updatePresence({
            isHost: true,
            isReady: false,
            isSpectating: false
        });
        
        setLobbyStatus(`You are now the host. Upload audio to start a new game.`);
        updateLobbyUI();
    } catch (error) {
        console.error('Error becoming new host:', error);
        setLobbyStatus(`Error becoming host: ${error.message}`);
    }
}

// Update player position in multiplayer
export function updatePlayerPosition(x, y, health) {
    if (!multiplayerState.room || state.multiplayerSpectating) return;
    
    multiplayerState.room.updatePresence({
        playerPosition: { x, y },
        playerHealth: health
    });
}

// Apply damage in multiplayer
export function applyMultiplayerDamage(targetClientId, amount, source) {
    if (!multiplayerState.room) return;
    
    multiplayerState.room.requestPresenceUpdate(targetClientId, {
        type: 'damage',
        amount: amount,
        source: source
    });
}

// Helper functions for the lobby UI

// Update the lobby UI based on current state
function updateLobbyUI() {
    // Update room ID display
    if (uiElements.roomIdDisplay) {
        uiElements.roomIdDisplay.textContent = multiplayerState.roomId || 'Not in a room';
    }
    
    // Update player count
    if (uiElements.playerCountDisplay && multiplayerState.room) {
        const playerCount = Object.keys(multiplayerState.room.presence).length;
        uiElements.playerCountDisplay.textContent = playerCount;
    } else if (uiElements.playerCountDisplay) {
        uiElements.playerCountDisplay.textContent = '0';
    }
    
    // Show/hide appropriate buttons
    if (uiElements.createRoomButton) {
        uiElements.createRoomButton.style.display = multiplayerState.room ? 'none' : 'block';
    }
    
    if (uiElements.joinRoomControls) {
        uiElements.joinRoomControls.style.display = multiplayerState.room ? 'none' : 'flex';
    }
    
    if (uiElements.readyButton) {
        uiElements.readyButton.style.display = (multiplayerState.room && !multiplayerState.isSpectating) ? 'block' : 'none';
        uiElements.readyButton.textContent = multiplayerState.isReady ? 'Not Ready' : 'Ready';
        uiElements.readyButton.classList.toggle('success-action', !multiplayerState.isReady);
        uiElements.readyButton.classList.toggle('danger-action', multiplayerState.isReady);
    }
    
    if (uiElements.leaveRoomButton) {
        uiElements.leaveRoomButton.style.display = multiplayerState.room ? 'block' : 'none';
    }
    
    // Update players list
    updateLobbyPlayersList();
}

// Update the list of players in the lobby
function updateLobbyPlayersList() {
    if (!uiElements.lobbyPlayersList || !multiplayerState.room) return;
    
    const { presence, peers, clientId } = multiplayerState.room;
    uiElements.lobbyPlayersList.innerHTML = '';
    
    Object.entries(presence).forEach(([peerId, playerData]) => {
        const peer = peers[peerId] || { username: 'Unknown', avatarUrl: '' };
        const isCurrentUser = peerId === clientId;
        const playerElement = document.createElement('li');
        
        let statusClass = '';
        let statusText = '';
        
        if (playerData.isHost) {
            statusClass = 'status-host';
            statusText = 'Host';
        } else if (playerData.isSpectating) {
            statusClass = 'status-spectating';
            statusText = 'Spectating';
        } else {
            statusClass = 'status-lobby';
            statusText = 'Waiting';
        }
        
        playerElement.innerHTML = `
            <span class="player-name">
                ${isCurrentUser ? '👤 ' : ''}
                <img src="${peer.avatarUrl}" alt="" class="player-avatar" onerror="this.style.display='none'">
                ${peer.username}${isCurrentUser ? ' (You)' : ''}
            </span>
            <span class="player-status ${statusClass}">${statusText}</span>
        `;
        
        uiElements.lobbyPlayersList.appendChild(playerElement);
    });
}

// Update the list of connected players in-game
function updateConnectedPlayersList() {
    if (!uiElements.playersList || !multiplayerState.room) return;
    
    const { presence, peers, clientId } = multiplayerState.room;
    uiElements.playersList.innerHTML = '';
    
    Object.entries(presence).forEach(([peerId, playerData]) => {
        const peer = peers[peerId] || { username: 'Unknown', avatarUrl: '' };
        const isCurrentUser = peerId === clientId;
        const playerElement = document.createElement('li');
        
        let indicatorClass = '';
        
        if (playerData.isHost) {
            indicatorClass = 'player-host';
        } else if (isCurrentUser) {
            indicatorClass = 'player-you';
        } else if (playerData.isSpectating) {
            indicatorClass = 'player-spectator';
        }
        
        // Add health display if available
        const healthDisplay = playerData.playerHealth !== undefined 
            ? `<span class="player-health">${Math.max(0, Math.round(playerData.playerHealth))}</span>`
            : '';
        
        playerElement.innerHTML = `
            <div>
                <span class="player-indicator ${indicatorClass}"></span>
                ${peer.username}${isCurrentUser ? ' (You)' : ''}
            </div>
            ${healthDisplay}
        `;
        
        uiElements.playersList.appendChild(playerElement);
    });
}

// Show the connected players list during gameplay
function showConnectedPlayers() {
    if (uiElements.connectedPlayers) {
        uiElements.connectedPlayers.style.display = 'block';
        updateConnectedPlayersList();
    }
}

// Hide the connected players list
function hideConnectedPlayers() {
    if (uiElements.connectedPlayers) {
        uiElements.connectedPlayers.style.display = 'none';
    }
}

// Set the lobby status message
function setLobbyStatus(message) {
    if (uiElements.lobbyStatus) {
        uiElements.lobbyStatus.textContent = message;
    }
}