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
    lobbyType: 'private',
    spectatorMode: false,
    audioFile: null,
    audioFileName: ''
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
        ready: false,
        health: state.maxHealth,
        position: { x: 0, y: -5 },
        dead: false
    });
    
    // Initialize room state with public status more clearly
    multiplayerState.room.updateRoomState({
        gameStarted: false,
        settings: state.settings,
        hostId: multiplayerState.room.clientId,
        isPublic: isPublic,
        audioReady: false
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
            ready: false,
            health: state.maxHealth,
            position: { x: 0, y: -5 },
            dead: false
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
    
    // Check if audio is ready
    if (!multiplayerState.audioFile) {
        alert("Please upload an audio file first!");
        return false;
    }
    
    // Update room state to signal game start
    multiplayerState.room.updateRoomState({
        gameStarted: true,
        startTime: Date.now(),
        gameSeed: Date.now(), // Use same seed for all players
        settings: state.settings
    });
    
    return true;
}

// Join a game in progress
function joinGame(roomState) {
    console.log("Joining game with settings:", roomState.settings);
    
    // Apply synchronized settings
    if (roomState.settings) {
        Object.assign(state.settings, roomState.settings);
    }
    
    // Set game seed
    if (roomState.gameSeed) {
        state.gameSeed = roomState.gameSeed;
        UTILS.setSeed(state.gameSeed);
    }
    
    // Start the multiplayer game
    state.isMultiplayer = true;
    hideOverlay();
    hideLobbyUI();
    
    // If we're the host, we already have the audio file
    if (!multiplayerState.isHost) {
        // Load audio from the host
        loadHostAudio();
    } else {
        // Host already has audio loaded, just start
        startMultiplayerGameplay();
    }
}

// Upload and share audio for multiplayer
export function uploadMultiplayerAudio(file) {
    if (!multiplayerState.isConnected || !multiplayerState.isHost) return false;
    
    return new Promise(async (resolve, reject) => {
        try {
            // Upload to blob storage
            const url = await websim.upload(file);
            
            // Save audio file info
            multiplayerState.audioFile = url;
            multiplayerState.audioFileName = file.name;
            
            // Update room state with audio info
            multiplayerState.room.updateRoomState({
                audioUrl: url,
                audioFileName: file.name,
                audioReady: true
            });
            
            console.log("Audio uploaded for multiplayer:", url);
            resolve(true);
        } catch (error) {
            console.error("Failed to upload audio for multiplayer:", error);
            reject(error);
        }
    });
}

// Load audio from host
function loadHostAudio() {
    const audioUrl = multiplayerState.room.roomState.audioUrl;
    const audioFileName = multiplayerState.room.roomState.audioFileName;
    
    if (!audioUrl) {
        console.error("No audio URL found in room state");
        return;
    }
    
    console.log("Loading host audio:", audioUrl);
    
    const { audioPlayer, loadingMessage, overlayMessage } = UI.uiElements;
    
    if (loadingMessage) loadingMessage.style.display = 'block';
    if (overlayMessage) overlayMessage.textContent = "Loading host audio...";
    
    // Load the audio file
    fetch(audioUrl)
        .then(response => response.blob())
        .then(blob => {
            // Create a File object from the Blob
            const file = new File([blob], audioFileName || "host-audio.mp3", { type: blob.type });
            
            // Clean up previous audio object URL
            if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                URL.revokeObjectURL(audioPlayer.src);
            }
            
            const objectURL = URL.createObjectURL(file);
            audioPlayer.src = objectURL;
            
            audioPlayer.onloadedmetadata = () => {
                // Setup audio context
                const audioSetupResult = AUDIO.setupAudioContext(audioPlayer, null, overlayMessage);
                
                if (audioSetupResult) {
                    // Update game state with the new context details
                    state.audioContext = audioSetupResult.audioContext;
                    state.analyser = audioSetupResult.analyser;
                    state.source = audioSetupResult.source;
                    state.dataArray = audioSetupResult.dataArray;
                    
                    console.log("Host audio loaded and context ready");
                    
                    if (loadingMessage) loadingMessage.style.display = 'none';
                    if (overlayMessage) overlayMessage.textContent = `Ready to play: ${audioFileName}`;
                    
                    // Start the game
                    startMultiplayerGameplay();
                } else {
                    // Handle failure in initializeAudio
                    if (overlayMessage) overlayMessage.textContent = "Error initializing host audio processing.";
                    console.error("Failed to initialize audio from host");
                }
            };
            
            audioPlayer.onerror = (e) => {
                console.error("Host audio loading error:", e);
                if (loadingMessage) loadingMessage.style.display = 'none';
                if (overlayMessage) overlayMessage.textContent = "Error loading host audio.";
            };
        })
        .catch(error => {
            console.error("Failed to fetch host audio:", error);
            if (loadingMessage) loadingMessage.style.display = 'none';
            if (overlayMessage) overlayMessage.textContent = "Error loading host audio.";
        });
}

// Start the multiplayer gameplay
function startMultiplayerGameplay() {
    // Reset the game state
    resetGameState();
    
    // Start the game
    state.gameRunning = true;
    state.startTime = performance.now();
    state.lastRegenTime = state.startTime;
    state.lastFrameTime = 0;
    
    // Play audio
    const { audioPlayer } = UI.uiElements;
    if (audioPlayer) {
        audioPlayer.currentTime = 0;
        audioPlayer.play().then(() => {
            console.log("Multiplayer audio playback started.");
            if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
            state.animationFrameId = requestAnimationFrame(gameLoop);
        }).catch(e => {
            console.error("Error playing multiplayer audio:", e);
            alert(`Could not start multiplayer audio playback: ${e.message}`);
            stopGame("Audio Playback Error");
        });
    } else {
        console.error("Audio player not found, cannot start multiplayer game");
        stopGame("Audio Player Missing");
    }
}

// Subscribe to presence update requests (for damage etc.)
export function subscribeToPresenceRequests() {
    if (!multiplayerState.room) return;
    
    multiplayerState.room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
        if (updateRequest.type === 'damage') {
            const clientPresence = multiplayerState.room.presence[multiplayerState.room.clientId];
            if (!clientPresence) return;
            
            // Apply damage to this player
            const newHealth = Math.max(0, clientPresence.health - updateRequest.amount);
            const isDead = newHealth <= 0;
            
            // Update and broadcast updated presence
            multiplayerState.room.updatePresence({
                ...clientPresence,
                health: newHealth,
                dead: isDead
            });
            
            // Update local game state
            state.playerHealth = newHealth;
            
            // Handle visual feedback
            PLAYER.handlePlayerHit();
            UTILS.shakeCamera(0.15, 150);
            
            // If player died, enter spectator mode
            if (isDead && !multiplayerState.spectatorMode) {
                enterSpectatorMode();
            }
        }
    });
}

// Enter spectator mode
function enterSpectatorMode() {
    multiplayerState.spectatorMode = true;
    
    // Make player semi-transparent
    if (state.player && state.player.material) {
        state.player.material.transparent = true;
        state.player.material.opacity = 0.3;
    }
    
    // Show spectator notification
    const spectatorNotice = document.createElement('div');
    spectatorNotice.id = 'spectator-notice';
    spectatorNotice.textContent = 'SPECTATOR MODE';
    spectatorNotice.style.position = 'absolute';
    spectatorNotice.style.top = '60px';
    spectatorNotice.style.left = '50%';
    spectatorNotice.style.transform = 'translateX(-50%)';
    spectatorNotice.style.backgroundColor = 'rgba(255, 0, 0, 0.7)';
    spectatorNotice.style.color = 'white';
    spectatorNotice.style.padding = '5px 15px';
    spectatorNotice.style.borderRadius = '5px';
    spectatorNotice.style.fontFamily = 'var(--font-primary)';
    spectatorNotice.style.fontWeight = 'bold';
    spectatorNotice.style.zIndex = '100';
    
    UI.uiElements.gameContainer.appendChild(spectatorNotice);
    
    // Send event to notify others
    multiplayerState.room.send({
        type: "playerDeath",
        clientId: multiplayerState.room.clientId,
        username: multiplayerState.room.peers[multiplayerState.room.clientId]?.username || 'Unknown'
    });
}

// Update other players' positions
export function updateMultiplayerPositions() {
    if (!state.isMultiplayer || !multiplayerState.room) return;
    
    // Update our own position
    if (state.player) {
        multiplayerState.room.updatePresence({
            position: {
                x: state.player.position.x,
                y: state.player.position.y
            },
            health: state.playerHealth,
            dead: state.playerHealth <= 0
        });
    }
    
    // Create or update other players
    Object.keys(multiplayerState.room.presence).forEach(clientId => {
        // Skip our own client
        if (clientId === multiplayerState.room.clientId) return;
        
        const playerData = multiplayerState.room.presence[clientId];
        if (!playerData || !playerData.position) return;
        
        // Check if player already exists
        let otherPlayer = state.scene.getObjectByName(`player-${clientId}`);
        
        if (!otherPlayer) {
            // Create new player
            const otherPlayerGeometry = new THREE.CircleGeometry(0.15, 16);
            const otherPlayerMaterial = new THREE.MeshBasicMaterial({
                color: 0x00ff00,
                transparent: true,
                opacity: playerData.dead ? 0.3 : 1.0
            });
            
            otherPlayer = new THREE.Mesh(otherPlayerGeometry, otherPlayerMaterial);
            otherPlayer.name = `player-${clientId}`;
            
            // Add username label
            const username = multiplayerState.room.peers[clientId]?.username || 'Unknown';
            addPlayerLabel(otherPlayer, username);
            
            state.scene.add(otherPlayer);
        }
        
        // Update position
        otherPlayer.position.x = playerData.position.x;
        otherPlayer.position.y = playerData.position.y;
        
        // Update transparency if dead
        if (otherPlayer.material) {
            otherPlayer.material.opacity = playerData.dead ? 0.3 : 1.0;
        }
    });
}

// Add username label to player
function addPlayerLabel(player, username) {
    // Create a canvas for the text
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 256;
    canvas.height = 64;
    
    // Set text properties
    context.font = '24px Orbitron';
    context.fillStyle = 'white';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    
    // Draw text
    context.fillText(username, 128, 32);
    
    // Convert to texture
    const texture = new THREE.CanvasTexture(canvas);
    
    // Create sprite material
    const spriteMaterial = new THREE.SpriteMaterial({
        map: texture,
        transparent: true
    });
    
    // Create sprite
    const sprite = new THREE.Sprite(spriteMaterial);
    sprite.scale.set(0.8, 0.2, 1);
    sprite.position.y = 0.3; // Position above player
    
    player.add(sprite);
}

// Target a specific player with a bullet
export function getMultiplayerTarget() {
    if (!state.isMultiplayer || !multiplayerState.room) return null;
    
    // Collect all alive players (excluding self)
    const alivePlayers = Object.keys(multiplayerState.room.presence)
        .filter(clientId => {
            // Skip self or dead players
            if (clientId === multiplayerState.room.clientId) return false;
            const playerData = multiplayerState.room.presence[clientId];
            return playerData && !playerData.dead;
        })
        .map(clientId => {
            const playerData = multiplayerState.room.presence[clientId];
            return {
                clientId,
                position: new THREE.Vector3(playerData.position.x, playerData.position.y, 0)
            };
        });
    
    if (alivePlayers.length === 0) return null;
    
    // Choose a random target from alive players
    const targetIndex = Math.floor(state.bulletsCreated % alivePlayers.length);
    return alivePlayers[targetIndex];
}

// Handle bullet collision with other players
export function checkMultiplayerBulletCollisions(bullet) {
    if (!state.isMultiplayer || !multiplayerState.room || !bullet) return false;
    
    // Skip if in spectator mode (already dead)
    if (multiplayerState.spectatorMode) return false;
    
    // Check collision with our player
    const playerRadius = 0.15;
    const bulletRadius = bullet.userData?.radius || 0.1;
    const distanceSq = state.player.position.distanceToSquared(bullet.position);
    const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);
    
    if (distanceSq <= radiiSumSq) {
        const damage = bullet.userData?.damage || 5;
        
        // Apply damage locally (will be synced in updateMultiplayerPositions)
        state.playerHealth -= damage;
        state.playerHealth = Math.max(0, state.playerHealth);
        
        // Visual feedback
        PLAYER.handlePlayerHit();
        UTILS.shakeCamera(0.15, 150);
        
        // Check if player died
        if (state.playerHealth <= 0 && !multiplayerState.spectatorMode) {
            enterSpectatorMode();
        }
        
        return true; // Collision detected
    }
    
    return false; // No collision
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

export { subscribeToPresenceRequests, updateMultiplayerPositions, getMultiplayerTarget, checkMultiplayerBulletCollisions };