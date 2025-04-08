// Handles multiplayer lobby and game synchronization
import { state } from './game.js';
import { showOverlay, hideOverlay, updateGameStatsUI } from './ui.js';

// Multiplayer state
export const multiplayerState = {
    room: null,
    isHost: false,
    players: {},
    roomCode: '',
    isConnected: false,
    lobbyPlayers: [],
    gameStarted: false,
    lobbyType: 'private' // Add new property to track lobby type
};

// Initialize WebsimSocket connection
export async function initializeMultiplayer() {
    try {
        multiplayerState.room = new WebsimSocket();
        await multiplayerState.room.initialize();
        
        // Set up room subscriptions
        multiplayerState.room.subscribePresence(handlePresenceUpdate);
        multiplayerState.room.subscribeRoomState(handleRoomStateUpdate);
        multiplayerState.room.onmessage = handleMessage;
        
        multiplayerState.isConnected = true;
        multiplayerState.roomCode = multiplayerState.room.clientId.substring(0, 6);
        
        console.log(`Connected to multiplayer. Your room code: ${multiplayerState.roomCode}`);
        return true;
    } catch (error) {
        console.error("Failed to initialize multiplayer:", error);
        return false;
    }
}

// Handle presence updates (player joins/leaves)
function handlePresenceUpdate(presenceData) {
    console.log("Presence update:", presenceData);
    
    // Update player list
    multiplayerState.lobbyPlayers = Object.keys(presenceData)
        .map(clientId => {
            return {
                id: clientId,
                username: multiplayerState.room.peers[clientId]?.username || 'Unknown',
                avatar: multiplayerState.room.peers[clientId]?.avatarUrl || '',
                ready: presenceData[clientId]?.ready || false,
                isHost: presenceData[clientId]?.isHost || false
            };
        });
    
    // Update UI
    updateLobbyUI();
}

// Handle room state updates
function handleRoomStateUpdate(roomState) {
    console.log("Room state update:", roomState);
    
    // Check if game has started
    if (roomState.gameStarted && !multiplayerState.gameStarted) {
        multiplayerState.gameStarted = true;
        joinGame(roomState);
    }
    
    // Update game settings if provided
    if (roomState.settings) {
        Object.assign(state.settings, roomState.settings);
    }
}

// Handle incoming messages
function handleMessage(event) {
    const data = event.data;
    
    switch (data.type) {
        case "connected":
            console.log(`Player connected: ${data.username} (${data.clientId})`);
            break;
        case "disconnected":
            console.log(`Player disconnected: ${data.username} (${data.clientId})`);
            break;
        case "chat":
            addChatMessage(data.username, data.message);
            break;
        default:
            console.log("Received event:", data);
    }
}

// Create a new game lobby
export function createLobby(isPublic = false) {
    if (!multiplayerState.isConnected) return false;
    
    // Set self as host
    multiplayerState.isHost = true;
    multiplayerState.lobbyType = isPublic ? 'public' : 'private';
    
    // Update presence to show as host
    multiplayerState.room.updatePresence({
        isHost: true,
        ready: false
    });
    
    // Initialize room state with public status more clearly
    multiplayerState.room.updateRoomState({
        gameStarted: false,
        settings: state.settings,
        hostId: multiplayerState.room.clientId,
        isPublic: isPublic // Make sure this flag is properly set
    });
    
    // Set the room code
    multiplayerState.roomCode = multiplayerState.room.clientId.substring(0, 6);
    
    showLobbyUI();
    return true;
}

// Join an existing lobby by room code
export async function joinLobby(roomCode) {
    if (!multiplayerState.isConnected) return false;
    
    try {
        // Update presence
        multiplayerState.room.updatePresence({
            isHost: false,
            ready: false
        });
        
        showLobbyUI();
        return true;
    } catch (error) {
        console.error("Failed to join lobby:", error);
        return false;
    }
}

// Find and join a public lobby
export async function joinPublicLobby() {
    if (!multiplayerState.isConnected) return false;
    
    try {
        const publicLobbies = await getPublicLobbies();
        
        if (publicLobbies.length > 0) {
            // We're now showing the selection UI instead of auto-joining
            return true;
        } else {
            return false;
        }
    } catch (error) {
        console.error("Failed to find public lobbies:", error);
        return false;
    }
}

// Add this new function to get public lobbies
export async function getPublicLobbies() {
    if (!multiplayerState.isConnected) return [];
    
    const publicLobbies = [];
    
    // Loop through the peers to find public lobbies
    Object.keys(multiplayerState.room.peers).forEach(peerId => {
        // Skip our own client
        if (peerId === multiplayerState.room.clientId) return;
        
        // Check if this peer has set up a public lobby in the room state
        const roomState = multiplayerState.room.roomState;
        if (roomState && roomState.isPublic && roomState.hostId && !roomState.gameStarted) {
            publicLobbies.push({
                hostId: roomState.hostId,
                hostName: multiplayerState.room.peers[roomState.hostId]?.username || 'Unknown',
                hostAvatar: multiplayerState.room.peers[roomState.hostId]?.avatarUrl || '',
                playerCount: Object.keys(multiplayerState.room.presence || {}).length || 1
            });
        }
    });
    
    return publicLobbies;
}

// Toggle ready status
export function toggleReady() {
    if (!multiplayerState.isConnected) return;
    
    const currentPresence = multiplayerState.room.presence[multiplayerState.room.clientId] || {};
    multiplayerState.room.updatePresence({
        ...currentPresence,
        ready: !currentPresence.ready
    });
}

// Start the game (host only)
export function startMultiplayerGame() {
    if (!multiplayerState.isConnected || !multiplayerState.isHost) return false;
    
    // Check if all players are ready
    const allReady = multiplayerState.lobbyPlayers.every(player => 
        player.isHost || player.ready
    );
    
    if (!allReady) {
        alert("Not all players are ready!");
        return false;
    }
    
    // Update room state to signal game start
    multiplayerState.room.updateRoomState({
        gameStarted: true,
        startTime: Date.now(),
        gameSeed: Date.now() // Use same seed for all players
    });
    
    return true;
}

// Join a game in progress
function joinGame(roomState) {
    // Implementation will be added later
    console.log("Joining game with settings:", roomState.settings);
    hideOverlay();
    hideLobbyUI();
    
    // Start game with synchronized settings
    // We'll implement this in the next phase
}

// Send chat message
export function sendChatMessage(message) {
    if (!multiplayerState.isConnected || !message) return;
    
    multiplayerState.room.send({
        type: "chat",
        message: message
    });
}

// UI Functions
export function showLobbyUI() {
    const lobbyElement = document.getElementById('multiplayer-lobby');
    if (lobbyElement) {
        lobbyElement.style.display = 'flex';
    }
    updateLobbyUI();
}

export function hideLobbyUI() {
    const lobbyElement = document.getElementById('multiplayer-lobby');
    if (lobbyElement) {
        lobbyElement.style.display = 'none';
    }
}

function updateLobbyUI() {
    const playerListElement = document.getElementById('lobby-player-list');
    if (!playerListElement) return;
    
    // Clear current list
    playerListElement.innerHTML = '';
    
    // Add each player to the list
    multiplayerState.lobbyPlayers.forEach(player => {
        const playerElement = document.createElement('div');
        playerElement.className = 'lobby-player';
        
        const avatarElement = document.createElement('img');
        avatarElement.src = player.avatar || 'https://via.placeholder.com/32';
        avatarElement.alt = 'Avatar';
        avatarElement.className = 'player-avatar';
        
        const nameElement = document.createElement('span');
        nameElement.textContent = player.username;
        if (player.isHost) nameElement.textContent += ' (Host)';
        
        const statusElement = document.createElement('div');
        statusElement.className = `player-status ${player.ready ? 'ready' : 'not-ready'}`;
        statusElement.textContent = player.ready ? 'Ready' : 'Not Ready';
        
        playerElement.appendChild(avatarElement);
        playerElement.appendChild(nameElement);
        playerElement.appendChild(statusElement);
        
        playerListElement.appendChild(playerElement);
    });
    
    // Update room code display
    const roomCodeElement = document.getElementById('room-code');
    if (roomCodeElement) {
        roomCodeElement.textContent = multiplayerState.roomCode;
    }
    
    // Update lobby visibility indicator
    const lobbyVisibilityIndicator = document.getElementById('lobby-visibility-indicator');
    if (lobbyVisibilityIndicator) {
        const isPublic = multiplayerState.room.roomState.isPublic;
        lobbyVisibilityIndicator.textContent = isPublic ? 'Public' : 'Private';
        lobbyVisibilityIndicator.className = `lobby-visibility ${isPublic ? 'public' : 'private'}`;
    }
    
    // Update start button visibility (host only)
    const startGameButton = document.getElementById('start-multiplayer-game');
    if (startGameButton) {
        startGameButton.style.display = multiplayerState.isHost ? 'block' : 'none';
    }
}

function addChatMessage(username, message) {
    const chatLog = document.getElementById('chat-log');
    if (!chatLog) return;
    
    const messageElement = document.createElement('div');
    messageElement.className = 'chat-message';
    
    const nameSpan = document.createElement('span');
    nameSpan.className = 'chat-username';
    nameSpan.textContent = username + ': ';
    
    const messageText = document.createTextNode(message);
    
    messageElement.appendChild(nameSpan);
    messageElement.appendChild(messageText);
    
    chatLog.appendChild(messageElement);
    chatLog.scrollTop = chatLog.scrollHeight; // Auto-scroll to bottom
}