// --- Multiplayer Lobby Logic ---
import { state, stopGame, startGame as startSinglePlayerGame } from './game.js'; // Import game state and control functions
import { showLobby, hideLobby, uiElements } from './ui.js'; // Import UI functions and elements

let room = null; // Holds the WebsimSocket instance
let isReady = false; // Local ready state

// --- Initialization ---
export function initializeLobby() {
    console.log("Initializing lobby connection...");
    if (room) {
        console.warn("Lobby already initialized.");
        return;
    }

    // Disable start button while connecting to lobby
    if (uiElements.startButton) uiElements.startButton.disabled = true;

    room = new WebsimSocket(); // Global provided by websim.js
    state.room = room; // Store in game state

    room.initialize().then(() => {
        console.log("Websim connection initialized. Client ID:", room.clientId);
        state.isInLobby = true; // Confirm we are in lobby state

        // Update local player state (initial presence)
        room.updatePresence({
            ready: isReady,
            // Add other initial player states for lobby if needed later
            // e.g., preferredColor: '#ff0000'
        });

        // Subscribe to changes
        room.subscribePresence(handlePresenceUpdate);
        room.subscribeRoomState(handleRoomStateUpdate);
        room.subscribePresenceUpdateRequests(handlePresenceUpdateRequest);

        // Handle messages (like game start commands)
        room.onmessage = handleLobbyMessage;

        // Update UI immediately with initial data
        updatePlayerList();
        updateReadyButton();

    }).catch(err => {
        console.error("Failed to initialize Websim connection:", err);
        alert("Failed to connect to lobby. Please try again.");
        hideLobby(); // Hide the lobby UI
        if (uiElements.startButton) uiElements.startButton.disabled = false; // Re-enable start button
        room = null; // Clear room instance
        state.room = null;
        state.isInLobby = false;
    });
}

// --- Event Handlers ---

function handlePresenceUpdate(presence) {
    // console.log("Presence updated:", presence);
    updatePlayerList(); // Update the UI whenever presence changes
    // Potentially check if everyone is ready to enable a host start button later
}

function handleRoomStateUpdate(roomState) {
    console.log("Room state updated:", roomState);
    // Handle changes like game settings syncing, game state changes (e.g., 'starting', 'playing')
    if (roomState.gameState === 'starting') {
        // TODO: Start the countdown or transition to game view
        console.log("Game starting!");
        // hideLobby(); // Hide lobby UI
        // startMultiplayerGame(roomState.settings); // Pass settings if synced
    }
}

function handlePresenceUpdateRequest(updateRequest, fromClientId) {
    console.log("Received presence update request from", fromClientId, ":", updateRequest);
    // Handle requests like 'kickPlayer', 'forceReady', etc. (if implemented)
}

function handleLobbyMessage(event) {
    const data = event.data;
    console.log("Received message:", data);
    switch (data.type) {
        case "connected":
            console.log(`Client ${data.clientId} (${data.username}) connected.`);
            // Update player list is handled by subscribePresence
            break;
        case "disconnected":
            console.log(`Client ${data.clientId} (${data.username}) disconnected.`);
            // Update player list is handled by subscribePresence
            break;
        case "startGame": // Custom event triggered by host (presumably)
            console.log("Received startGame command with settings:", data.settings);
            // TODO: Validate if this client should start
            hideLobby();
            startMultiplayerGame(data.settings); // Function to be created
            break;
        // Handle other custom lobby messages
        default:
            console.log("Received unhandled message type:", data.type);
    }
}

// --- UI Update Functions ---

function updatePlayerList() {
    if (!room || !state.isInLobby || !uiElements.lobbyPlayerList || !uiElements.playerCount) return;

    const playerList = uiElements.lobbyPlayerList;
    playerList.innerHTML = ''; // Clear existing list

    const peers = room.peers || {};
    const presence = room.presence || {};
    const peerIds = Object.keys(peers);

    uiElements.playerCount.textContent = peerIds.length;

    peerIds.forEach(clientId => {
        const peerInfo = peers[clientId];
        const playerPresence = presence[clientId] || {}; // Get presence data for this peer

        const playerEntry = document.createElement('li');
        playerEntry.classList.add('player-entry');
        playerEntry.dataset.clientId = clientId;

        // Ready status class
        if (playerPresence.ready) {
            playerEntry.classList.add('ready');
        }

        // Host indicator (simple: first player is host, or implement proper logic)
        // For now, let's assume the first connected player is host for simplicity
        // A robust system would store hostId in roomState
        const isHost = peerIds.length > 0 && clientId === peerIds[0]; // Simplistic host check
        if (isHost) {
            playerEntry.classList.add('host');
        }

        // Avatar
        const avatar = document.createElement('img');
        avatar.classList.add('player-avatar');
        avatar.src = peerInfo.avatarUrl || 'default-avatar.png'; // Use a default avatar
        avatar.alt = `${peerInfo.username}'s avatar`;

        // Player Info Div
        const infoDiv = document.createElement('div');
        infoDiv.classList.add('player-info');

        // Username
        const usernameSpan = document.createElement('span');
        usernameSpan.classList.add('player-username');
        usernameSpan.textContent = peerInfo.username || 'Joining...';
        if (clientId === room.clientId) {
            usernameSpan.classList.add('you'); // Highlight own username
            usernameSpan.textContent += " (You)";
        }

        // Status (Ready/Not Ready)
        const statusSpan = document.createElement('span');
        statusSpan.classList.add('player-status');
        statusSpan.textContent = playerPresence.ready ? 'Ready' : 'Not Ready';
        if (playerPresence.ready) {
            statusSpan.classList.add('ready');
        }

        infoDiv.appendChild(usernameSpan);
        infoDiv.appendChild(statusSpan);

        playerEntry.appendChild(avatar);
        playerEntry.appendChild(infoDiv);

        // Add Host Tag if applicable
        if (isHost) {
            const hostTag = document.createElement('span');
            hostTag.classList.add('player-host-indicator');
            hostTag.textContent = 'Host';
            playerEntry.appendChild(hostTag);
        }


        playerList.appendChild(playerEntry);
    });
}

function updateReadyButton() {
    if (!uiElements.readyButton) return;
    const buttonText = uiElements.readyButton.querySelector('#ready-button-text');
    if (!buttonText) return;

    if (isReady) {
        buttonText.textContent = "Unready";
        uiElements.readyButton.classList.add('ready'); // Add class for potential styling
    } else {
        buttonText.textContent = "Ready Up";
        uiElements.readyButton.classList.remove('ready');
    }
}


// --- Actions ---

export function handleReadyClick() {
    if (!room || !state.isInLobby) return;

    isReady = !isReady;
    console.log(`Setting ready state to: ${isReady}`);
    room.updatePresence({ ready: isReady });
    updateReadyButton(); // Update button text/style immediately
}

export function handleLeaveLobbyClick() {
    console.log("Leave lobby clicked.");
    leaveLobby();
}

export function leaveLobby() {
    console.log("Leaving lobby...");
    if (!room || !state.isInLobby) return;

    // Unsubscribe might be handled implicitly by disconnect, but good practice:
    // (Need to store unsubscribe functions from initializeLobby)
    // unsubscribePresence?.();
    // unsubscribeRoomState?.();
    // unsubscribePresenceUpdates?.();

    room.disconnect(); // Disconnect from the room
    console.log("Websim disconnected.");

    room = null;
    state.room = null;
    isReady = false; // Reset local ready state
    state.isInLobby = false; // Update game state

    // Don't call hideLobby directly. Call stopGame to transition UI.
    stopGame("Left Lobby");
}

// Placeholder for starting multiplayer game
function startMultiplayerGame(settings) {
    console.log("Starting multiplayer game with settings:", settings);
    state.isInLobby = false; // No longer in lobby state
    // TODO:
    // 1. Apply received settings (override local state.settings)
    // 2. Modify startGame or create a new function to handle multiplayer specifics:
    //    - Seed synchronization (likely provided in settings or roomState)
    //    - Player object creation for all peers
    //    - Syncing game events (hits, powerups, etc.) via room.send or state updates
    //    - Handling game over conditions for multiple players
    alert("Multiplayer game start not fully implemented yet!");
    // For now, fallback to single player or show overlay
    // stopGame("Multiplayer Start Pending");
    hideLobby(); // Hide the lobby
    startSinglePlayerGame(); // TEMP: Start single player for now
}