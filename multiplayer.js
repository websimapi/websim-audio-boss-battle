// --- Multiplayer Functionality using WebsimSocket ---
import { state } from './game.js';
import * as UI from './ui.js';
import * as AUDIO from './audio.js';
import * as THREE from 'three';
import { PLAYER_RADIUS, PLAYER_COLOR_NORMAL } from './config.js';
import * as BULLET from './bullet.js';
import { shakeCamera } from './utils.js';

// Multiplayer State
export const mpState = {
    room: null,               // WebsimSocket instance
    isConnected: false,       // Connected to a room?
    isHost: false,            // Is current client the host?
    isReady: false,           // Is current client ready?
    lobbyId: null,            // Current lobby ID
    gameRunning: false,       // Is a multiplayer game running?
    audioUrl: null,           // URL of the audio file for the game
    audioBlob: null,          // Blob of the audio file
    playerData: {},           // Player data including avatars, health, etc.
    spectatorMode: false,     // Is current client a spectator?
    gameSettings: {},         // Game settings for the multiplayer match
    otherPlayerMeshes: {},    // Store other player meshes for rendering
    lastTargetUpdate: 0,      // Time since last target player update (for bullet targeting)
    syncedBullets: {},        // Store synced bullet data from host
    lastBulletSync: 0,        // Timestamp of last bullet sync
    bulletIdCounter: 0,       // Counter for generating unique bullet IDs
    lastBulletHitTime: 0,     // Track last hit time to prevent bullet spam
    currentTargetIndex: 0,    // Current target index for round-robin targeting
};

// Initialize WebsimSocket
export async function initializeMultiplayer() {
    if (!window.WebsimSocket) {
        console.error("WebsimSocket not available. Make sure it's loaded properly.");
        UI.showNotification("Multiplayer functionality not available", "error");
        return false;
    }

    try {
        mpState.room = new WebsimSocket();
        await mpState.room.initialize();
        setupRoomListeners();
        console.log("Multiplayer initialized successfully");
        return true;
    } catch (error) {
        console.error("Failed to initialize multiplayer:", error);
        UI.showNotification("Failed to connect to multiplayer service", "error");
        return false;
    }
}

// Setup WebsimSocket event listeners
function setupRoomListeners() {
    const { room } = mpState;
    
    // Listen for presence updates (players joining/leaving/updating)
    room.subscribePresence(handlePresenceUpdate);
    
    // Listen for room state updates (game state)
    room.subscribeRoomState(handleRoomStateUpdate);
    
    // Listen for presence update requests (from host or for damage)
    room.subscribePresenceUpdateRequests(handlePresenceUpdateRequest);
    
    // Listen for messages (chat, game events)
    room.onmessage = handleRoomMessage;
}

// Handle player presence updates
function handlePresenceUpdate(presence) {
    const allPlayers = Object.keys(presence);
    console.log("Presence update:", presence);
    
    // Update player list in UI
    updatePlayersList(presence);
    
    // Update player count in UI if game is running
    if (mpState.gameRunning) {
        UI.updateMultiplayerDisplay(presence);
    }
    
    // Check if host left and we're next in line
    if (mpState.isConnected && !mpState.isHost) {
        const currentHostId = findHostId(presence);
        if (!currentHostId && allPlayers.length > 0) {
            // No host found, assign host to the first player (which could be us)
            const newHostId = allPlayers[0];
            if (newHostId === mpState.room.clientId) {
                becomeHost();
            }
        }
    }
}

// Handle room state updates
function handleRoomStateUpdate(roomState) {
    console.log("Room state update:", roomState);
    
    // Update game settings if they've changed
    if (roomState.gameSettings && JSON.stringify(mpState.gameSettings) !== JSON.stringify(roomState.gameSettings)) {
        mpState.gameSettings = roomState.gameSettings;
        applyMultiplayerGameSettings(roomState.gameSettings);
    }
    
    // Check if game has started or ended
    if (roomState.gameRunning !== mpState.gameRunning) {
        mpState.gameRunning = roomState.gameRunning;
        
        if (mpState.gameRunning) {
            // Game has started
            if (!state.gameRunning) {
                joinRunningGame(roomState);
            }
        } else {
            // Game has ended
            if (state.gameRunning) {
                handleMultiplayerGameEnd();
            }
        }
    }
    
    // Update audio URL if it's changed
    if (roomState.audioUrl && roomState.audioUrl !== mpState.audioUrl) {
        mpState.audioUrl = roomState.audioUrl;
        if (mpState.gameRunning || (!mpState.isHost && roomState.audioUrl)) {
            loadAudioFromUrl(roomState.audioUrl);
        }
    }
    
    // Handle synced bullets from host (clients only, host manages bullets directly)
    if (roomState.bullets && !mpState.isHost) {
        processSyncedBullets(roomState.bullets);
    }
    
    // Handle bullets from clients (host only)
    if (roomState.clientBullets && mpState.isHost) {
        processClientBullets(roomState.clientBullets);
    }
}

// Handle presence update requests
function handlePresenceUpdateRequest(updateRequest, fromClientId) {
    console.log("Presence update request from", fromClientId, ":", updateRequest);
    
    // Handle damage received from other players or bullets
    if (updateRequest.type === 'damage' && state.gameRunning && !state.replayMode) {
        // Apply damage to local player
        const clientPresence = mpState.room.presence[mpState.room.clientId];
        if (clientPresence) {
            // Get current health
            const currentHealth = state.playerHealth;
            const newHealth = Math.max(0, currentHealth - updateRequest.amount);
            
            console.log(`Taking damage: ${updateRequest.amount}, Health: ${currentHealth} -> ${newHealth}`);
            
            // Update local state
            state.playerHealth = newHealth;
            
            // Update presence for other players
            mpState.room.updatePresence({
                health: newHealth,
                dead: newHealth <= 0,
                x: state.player ? state.player.position.x : 0,
                y: state.player ? state.player.position.y : 0
            });
            
            // Handle player hit visuals
            import('./player.js').then(PLAYER => {
                PLAYER.handlePlayerHit();
            });
            
            // Add camera shake
            shakeCamera(updateRequest.amount * 0.01, 150);
            
            // If player died, handle game over
            if (newHealth <= 0 && state.gameRunning) {
                handlePlayerDeath();
            }
        }
    }
}

// Process synced bullets from the host
function processSyncedBullets(syncedBullets) {
    if (!syncedBullets || !state.scene) return;
    
    // Process each bullet from the host
    Object.entries(syncedBullets).forEach(([bulletId, bulletData]) => {
        // Skip if we already have this bullet
        if (mpState.syncedBullets[bulletId]) return;
        
        // Create new bullet based on host data
        if (bulletData && bulletData.position) {
            const bulletConfig = {
                position: new THREE.Vector3(bulletData.position.x, bulletData.position.y, 0),
                velocity: new THREE.Vector3(bulletData.velocity.x, bulletData.velocity.y, 0),
                size: bulletData.size || 0.1,
                color: new THREE.Color(bulletData.color || 0xffa500),
                damage: bulletData.damage || 5,
                createdAt: bulletData.createdAt || performance.now()
            };
            
            // Create the bullet using BULLET.createSyncedBullet
            const bullet = BULLET.createSyncedBullet(bulletConfig);
            if (bullet) {
                // Store reference to the synced bullet
                mpState.syncedBullets[bulletId] = {
                    mesh: bullet,
                    data: bulletData
                };
                
                // Add to scene and bullet array
                state.scene.add(bullet);
                state.bullets.push(bullet);
            }
        }
    });
}

// Process bullets from clients (host only)
function processClientBullets(clientBullets) {
    if (!mpState.isHost || !clientBullets || !state.scene) return;
    
    // Process each client's bullets
    Object.entries(clientBullets).forEach(([clientId, bullets]) => {
        if (clientId === mpState.room.clientId) return; // Skip own bullets
        
        // Process each bullet from this client
        Object.entries(bullets).forEach(([bulletId, bulletData]) => {
            // Skip if we already have this bullet
            if (mpState.syncedBullets[bulletId]) return;
            
            // Create new bullet based on client data
            if (bulletData && bulletData.position) {
                const bulletConfig = {
                    position: new THREE.Vector3(bulletData.position.x, bulletData.position.y, 0),
                    velocity: new THREE.Vector3(bulletData.velocity.x, bulletData.velocity.y, 0),
                    size: bulletData.size || 0.1,
                    color: new THREE.Color(bulletData.color || 0xffa500),
                    damage: bulletData.damage || 5,
                    createdAt: bulletData.createdAt || performance.now(),
                    fromClient: clientId
                };
                
                // Create the bullet
                const bullet = BULLET.createSyncedBullet(bulletConfig);
                if (bullet) {
                    // Store reference to the synced bullet
                    mpState.syncedBullets[bulletId] = {
                        mesh: bullet,
                        data: bulletData,
                        fromClient: clientId
                    };
                    
                    // Add to scene and bullet array
                    state.scene.add(bullet);
                    state.bullets.push(bullet);
                    
                    // Include in the next sync to all clients
                    addBulletToSyncQueue(bulletId, bulletData);
                }
            }
        });
    });
}

// Add a bullet to the sync queue for the next broadcast
function addBulletToSyncQueue(bulletId, bulletData) {
    // Will be included in the next syncBulletsToClients call
    if (!state.syncQueue) state.syncQueue = {};
    state.syncQueue[bulletId] = bulletData;
}

// Sync bullets in both directions - from clients to host and host to clients
export function syncBulletsToClients() {
    if (!mpState.isConnected || !state.gameRunning) return;
    
    // Only sync every 100ms to reduce network traffic
    const now = performance.now();
    if (now - mpState.lastBulletSync < 100) return;
    mpState.lastBulletSync = now;
    
    if (mpState.isHost) {
        // Host syncs bullets to all clients
        const bulletsToSync = {};
        
        // Include sync queue bullets (from clients)
        if (state.syncQueue) {
            Object.assign(bulletsToSync, state.syncQueue);
        }
        
        // Include host bullets
        state.bullets.forEach(bullet => {
            // Skip already synced bullets
            if (bullet.userData.synced) return;
            
            // Ensure bullet has an ID
            if (!bullet.userData.syncId) {
                bullet.userData.syncId = `bullet_host_${mpState.bulletIdCounter++}`;
            }
            
            // Add bullet data to sync object
            bulletsToSync[bullet.userData.syncId] = {
                position: {
                    x: bullet.position.x,
                    y: bullet.position.y
                },
                velocity: {
                    x: bullet.userData.velocity.x,
                    y: bullet.userData.velocity.y
                },
                size: bullet.userData.radius || 0.1,
                color: bullet.material.uniforms?.u_color?.value.getHex() || 0xffa500,
                damage: bullet.userData.damage || 5,
                createdAt: bullet.userData.spawnTime || now,
                fromHost: true
            };
            
            // Mark as synced
            bullet.userData.synced = true;
        });
        
        // Update room state with bullets if there are any to sync
        if (Object.keys(bulletsToSync).length > 0) {
            mpState.room.updateRoomState({
                bullets: bulletsToSync
            });
        }
        
        // Clear sync queue
        state.syncQueue = {};
    } else {
        // Clients sync their bullets to the host
        const clientBullets = {};
        
        // Find all bullets from this client
        state.bullets.forEach(bullet => {
            // Skip synced or from-host bullets
            if (bullet.userData.synced || bullet.userData.fromHost) return;
            
            // Ensure bullet has an ID
            if (!bullet.userData.syncId) {
                bullet.userData.syncId = `bullet_client_${mpState.room.clientId}_${mpState.bulletIdCounter++}`;
            }
            
            // Add bullet data to sync object
            clientBullets[bullet.userData.syncId] = {
                position: {
                    x: bullet.position.x,
                    y: bullet.position.y
                },
                velocity: {
                    x: bullet.userData.velocity.x,
                    y: bullet.userData.velocity.y
                },
                size: bullet.userData.radius || 0.1,
                color: bullet.material.uniforms?.u_color?.value.getHex() || 0xffa500,
                damage: bullet.userData.damage || 5,
                createdAt: bullet.userData.spawnTime || now
            };
            
            // Mark as synced
            bullet.userData.synced = true;
        });
        
        // Update room state with client bullets if there are any
        if (Object.keys(clientBullets).length > 0) {
            // Get the current clientBullets state or initialize it
            const currentClientBullets = mpState.room.roomState.clientBullets || {};
            
            // Update room state with client bullets under the client's ID
            mpState.room.updateRoomState({
                clientBullets: {
                    ...currentClientBullets,
                    [mpState.room.clientId]: clientBullets
                }
            });
        }
    }
}

// Check collisions for multiplayer specifically
export function checkMultiplayerCollisions() {
    if (!mpState.isConnected || !state.gameRunning || state.replayMode) return;
    
    // Only detect collisions if we're not a spectator and have a player
    if (mpState.spectatorMode || !state.player || state.playerHealth <= 0) return;
    
    const playerRadius = PLAYER_RADIUS;
    const playerCenter = state.player.position;
    
    // Implement bullet hit cooldown to prevent double-hits
    const now = performance.now();
    const hitCooldown = 100; // 100ms between hits
    
    // Check each bullet
    for (let i = state.bullets.length - 1; i >= 0; i--) {
        const bullet = state.bullets[i];
        if (!bullet) continue;
        
        // Skip if this bullet is from this client
        if (bullet.userData && bullet.userData.fromClient === mpState.room.clientId) continue;
        if (mpState.isHost && bullet.userData && !bullet.userData.fromClient && !bullet.userData.synced) continue;
        
        // Get bullet radius
        const bulletRadius = bullet.userData && typeof bullet.userData.radius === 'number' 
            ? bullet.userData.radius : 0.1;
        
        // Simple distance check
        const distanceSq = playerCenter.distanceToSquared(bullet.position);
        const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);
        
        if (distanceSq <= radiiSumSq && now - mpState.lastBulletHitTime >= hitCooldown) {
            // Collision detected!
            mpState.lastBulletHitTime = now;
            
            const damage = bullet.userData && typeof bullet.userData.damage === 'number' 
                ? bullet.userData.damage : 5;
            
            console.log(`Hit by bullet! Taking ${damage} damage`);
            
            // Apply damage to self
            const currentHealth = state.playerHealth;
            const newHealth = Math.max(0, currentHealth - damage);
            
            // Update local state
            state.playerHealth = newHealth;
            
            // Update presence
            mpState.room.updatePresence({
                health: newHealth,
                dead: newHealth <= 0,
                x: state.player.position.x,
                y: state.player.position.y
            });
            
            // Handle player hit visuals
            import('./player.js').then(PLAYER => {
                PLAYER.handlePlayerHit();
            });
            
            // Add camera shake
            shakeCamera(damage * 0.01, 150);
            
            // Clean up the bullet
            if (bullet.material && bullet.material.uniforms) {
                Object.values(bullet.material.uniforms).forEach(uniform => {
                    if (uniform.value && typeof uniform.value.dispose === 'function') {
                        uniform.value.dispose();
                    }
                });
            }
            if (bullet.parent) state.scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            state.bullets.splice(i, 1);
            
            // Remove from synced bullets record if it exists
            if (bullet.userData && bullet.userData.syncId) {
                delete mpState.syncedBullets[bullet.userData.syncId];
            }
            
            // If player died, handle game over
            if (newHealth <= 0 && state.gameRunning) {
                handlePlayerDeath();
            }
            
            break; // Exit loop after taking damage from one bullet
        }
    }
    
    // Also check collision with other players' bullets
    checkOtherPlayerCollisions();
}

// Check collisions between bullets and other player meshes
function checkOtherPlayerCollisions() {
    if (mpState.isHost) {
        Object.entries(mpState.otherPlayerMeshes).forEach(([clientId, playerInfo]) => {
            if (!playerInfo || !playerInfo.mesh || playerInfo.dead) return;
            
            const playerRadius = PLAYER_RADIUS;
            const playerCenter = playerInfo.mesh.position;
            
            for (let i = state.bullets.length - 1; i >= 0; i--) {
                const bullet = state.bullets[i];
                if (!bullet) continue;
                
                // Skip if this bullet is from this player
                if (bullet.userData && bullet.userData.fromClient === clientId) continue;
                
                // Get bullet radius
                const bulletRadius = bullet.userData && typeof bullet.userData.radius === 'number' 
                    ? bullet.userData.radius : 0.1;
                
                // Distance check
                const distanceSq = playerCenter.distanceToSquared(bullet.position);
                const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);
                
                if (distanceSq <= radiiSumSq) {
                    // Collision detected with other player!
                    const damage = bullet.userData && typeof bullet.userData.damage === 'number' 
                        ? bullet.userData.damage : 5;
                    
                    console.log(`Player ${clientId} hit by bullet! Taking ${damage} damage`);
                    
                    // Request presence update for the hit player
                    mpState.room.requestPresenceUpdate(clientId, {
                        type: 'damage',
                        amount: damage
                    });
                    
                    // Clean up the bullet
                    if (bullet.material && bullet.material.uniforms) {
                        Object.values(bullet.material.uniforms).forEach(uniform => {
                            if (uniform.value && typeof uniform.value.dispose === 'function') {
                                uniform.value.dispose();
                            }
                        });
                    }
                    if (bullet.parent) state.scene.remove(bullet);
                    if (bullet.geometry) bullet.geometry.dispose();
                    if (bullet.material) bullet.material.dispose();
                    state.bullets.splice(i, 1);
                    
                    // Remove from synced bullets if needed
                    if (bullet.userData && bullet.userData.syncId) {
                        delete mpState.syncedBullets[bullet.userData.syncId];
                    }
                    
                    break; // Exit loop after one hit per player
                }
            }
        });
    }
}

// Handle room messages
function handleRoomMessage(event) {
    const data = event.data;
    
    switch (data.type) {
        case "connected":
            console.log(`Player connected: ${data.clientId}, ${data.username}`);
            addChatMessage(`${data.username} joined the lobby.`, "system");
            break;
            
        case "disconnected":
            console.log(`Player disconnected: ${data.clientId}, ${data.username}`);
            addChatMessage(`${data.username} left the lobby.`, "system");
            break;
            
        case "chat":
            addChatMessage(data.message, "user", data.username);
            break;
            
        case "gameEvent":
            handleGameEvent(data);
            break;
            
        default:
            console.log("Received event:", data);
    }
}

// Create a new multiplayer lobby
export async function createLobby() {
    if (!mpState.room) {
        const initialized = await initializeMultiplayer();
        if (!initialized) return;
    }
    
    try {
        // Set initial presence
        mpState.room.updatePresence({
            isHost: true,
            isReady: false,
            health: 100,
            dead: false
        });
        
        // Set initial room state
        mpState.room.updateRoomState({
            gameRunning: false,
            gameSettings: {
                ...state.settings
            },
            audioUrl: null
        });
        
        mpState.isConnected = true;
        mpState.isHost = true;
        mpState.lobbyId = mpState.room.clientId;
        
        // Update UI
        UI.showLobbyDetails(mpState.lobbyId, true);
        addChatMessage("You created a lobby. Share the Lobby ID with friends to join!", "system");
        
        return true;
    } catch (error) {
        console.error("Failed to create lobby:", error);
        UI.showNotification("Failed to create lobby", "error");
        return false;
    }
}

// Join an existing lobby
export async function joinLobby(lobbyId) {
    if (!mpState.room) {
        const initialized = await initializeMultiplayer();
        if (!initialized) return;
    }
    
    try {
        // Set initial presence
        mpState.room.updatePresence({
            isHost: false,
            isReady: false,
            health: 100,
            dead: false
        });
        
        mpState.isConnected = true;
        mpState.isHost = false;
        mpState.lobbyId = lobbyId;
        
        // Update UI
        UI.showLobbyDetails(mpState.lobbyId, false);
        addChatMessage("You joined the lobby.", "system");
        
        // Check if a game is already running
        if (mpState.room.roomState.gameRunning) {
            mpState.spectatorMode = true;
            mpState.room.updatePresence({
                isSpectator: true
            });
            addChatMessage("Game is in progress. You've joined as a spectator.", "system");
            
            // Join the running game
            joinRunningGame(mpState.room.roomState);
        }
        
        return true;
    } catch (error) {
        console.error("Failed to join lobby:", error);
        UI.showNotification("Failed to join lobby", "error");
        return false;
    }
}

// Leave current lobby
export function leaveLobby() {
    if (!mpState.isConnected) return;
    
    try {
        // If we're the host and there are other players, transfer host
        if (mpState.isHost) {
            const otherPlayers = Object.keys(mpState.room.presence).filter(id => id !== mpState.room.clientId);
            if (otherPlayers.length > 0) {
                // Transfer host to next player
                const newHostId = otherPlayers[0];
                mpState.room.requestPresenceUpdate(newHostId, {
                    type: 'becomeHost'
                });
                
                // Update room state to indicate host transfer
                mpState.room.updateRoomState({
                    hostId: newHostId
                });
            }
        }
        
        // Reset multiplayer state
        mpState.isConnected = false;
        mpState.isHost = false;
        mpState.isReady = false;
        mpState.lobbyId = null;
        mpState.gameRunning = false;
        mpState.spectatorMode = false;
        mpState.audioUrl = null;
        mpState.audioBlob = null;
        
        // Update UI
        UI.hideLobbyDetails();
        UI.showMultiplayerOptions();
        
        return true;
    } catch (error) {
        console.error("Error leaving lobby:", error);
        return false;
    }
}

// Toggle ready status
export function toggleReady() {
    if (!mpState.isConnected) return;
    
    mpState.isReady = !mpState.isReady;
    
    // Update presence
    mpState.room.updatePresence({
        isReady: mpState.isReady
    });
    
    // Update UI
    UI.updateReadyButton(mpState.isReady);
    
    return mpState.isReady;
}

// Start a multiplayer game (host only)
export async function startMultiplayerGame() {
    if (!mpState.isConnected || !mpState.isHost) return false;
    
    try {
        // Check if audio is uploaded
        if (!mpState.audioUrl || !UI.uiElements.audioPlayer.src) {
            UI.showNotification("Please upload an audio file first", "error");
            return false;
        }
        
        // Check if all players are ready
        const allPlayers = Object.values(mpState.room.presence);
        const nonHostPlayers = allPlayers.filter(p => !p.isHost);
        const allReady = nonHostPlayers.length === 0 || nonHostPlayers.every(p => p.isReady);
        
        if (!allReady) {
            UI.showNotification("Not all players are ready", "warning");
            return false;
        }
        
        // Update room state to start the game
        mpState.room.updateRoomState({
            gameRunning: true,
            gameSettings: {...state.settings},
            gameStartTime: Date.now(),
            gameSeed: Date.now() // Use the same seed for all clients
        });
        
        // Set up the game locally
        await startLocalMultiplayerGame();
        
        // Notify all players
        mpState.room.send({
            type: "gameEvent",
            event: "gameStarted",
            hostId: mpState.room.clientId
        });
        
        return true;
    } catch (error) {
        console.error("Failed to start multiplayer game:", error);
        UI.showNotification("Failed to start game", "error");
        return false;
    }
}

// Start the game locally
async function startLocalMultiplayerGame() {
    // Set the game seed for consistent random patterns
    const gameSeed = mpState.room.roomState.gameSeed || Date.now();
    import('./utils.js').then(UTILS => {
        UTILS.setSeed(gameSeed);
    });
    
    // Update player presence with initial game state
    mpState.room.updatePresence({
        health: state.settings.startHealth,
        dead: false,
        x: 0,
        y: -5 // Initial y position
    });
    
    // Hide lobby UI and show game UI
    UI.hideOverlay();
    UI.showMultiplayerDisplay();
    
    // Start the game using the game.js startGame function
    import('./game.js').then(GAME => {
        GAME.startGame();
        mpState.gameRunning = true;
    });
}

// Join a game that's already in progress
async function joinRunningGame(roomState) {
    if (!roomState.gameRunning) return;
    
    try {
        // Set spectator mode
        mpState.spectatorMode = true;
        mpState.gameRunning = true;
        
        // Load the game settings
        if (roomState.gameSettings) {
            applyMultiplayerGameSettings(roomState.gameSettings);
        }
        
        // Load the audio if needed
        if (roomState.audioUrl && roomState.audioUrl !== UI.uiElements.audioPlayer.src) {
            await loadAudioFromUrl(roomState.audioUrl);
            
            // Calculate how far into the audio we should start
            if (roomState.gameStartTime) {
                const elapsedTime = (Date.now() - roomState.gameStartTime) / 1000;
                UI.uiElements.audioPlayer.currentTime = Math.min(
                    elapsedTime, 
                    UI.uiElements.audioPlayer.duration || 0
                );
            }
        }
        
        // Update presence to indicate spectator status
        mpState.room.updatePresence({
            isSpectator: true,
            health: 0,
            dead: false
        });
        
        // Hide lobby UI and show game UI
        UI.hideOverlay();
        UI.showMultiplayerDisplay();
        
        // Start the game as a spectator
        import('./game.js').then(GAME => {
            state.multiplayerSpectator = true;
            GAME.startGame();
        });
        
        // Notify user
        UI.showNotification("Joined as spectator. Game in progress.", "info");
    } catch (error) {
        console.error("Error joining running game:", error);
        UI.showNotification("Failed to join the game in progress", "error");
    }
}

// Apply multiplayer game settings to local state
function applyMultiplayerGameSettings(settings) {
    if (!settings) return;
    
    // Update local settings
    state.settings = {
        ...state.settings,
        ...settings
    };
    
    // Update UI if needed
    if (!state.gameRunning) {
        UI.updateSettingsDisplay();
    }
}

// Upload audio for multiplayer (host only)
export async function uploadMultiplayerAudio(file) {
    if (!mpState.isConnected || !mpState.isHost || !file) return false;
    
    try {
        UI.showLoadingIndicator("Uploading audio...");
        
        // Upload file to get URL
        const url = await websim.upload(file);
        
        // Update local state
        mpState.audioUrl = url;
        mpState.audioBlob = file;
        
        // Update room state with audio URL
        mpState.room.updateRoomState({
            audioUrl: url
        });
        
        // Load the audio locally
        await loadAudioFile(file);
        
        UI.hideLoadingIndicator();
        UI.showNotification("Audio uploaded successfully", "success");
        
        // Enable start button
        UI.enableMultiplayerStartButton();
        
        return true;
    } catch (error) {
        console.error("Failed to upload audio:", error);
        UI.hideLoadingIndicator();
        UI.showNotification("Failed to upload audio", "error");
        return false;
    }
}

// Load audio from URL (for non-host players)
async function loadAudioFromUrl(url) {
    if (!url) return false;
    
    try {
        UI.showLoadingIndicator("Loading audio...");
        
        // Fetch the audio file
        const response = await fetch(url);
        if (!response.ok) throw new Error("Failed to fetch audio");
        
        const blob = await response.blob();
        await loadAudioFile(blob);
        
        UI.hideLoadingIndicator();
        return true;
    } catch (error) {
        console.error("Failed to load audio from URL:", error);
        UI.hideLoadingIndicator();
        UI.showNotification("Failed to load game audio", "error");
        return false;
    }
}

// Load audio file into the audio player
function loadAudioFile(file) {
    return new Promise((resolve, reject) => {
        const audioPlayer = UI.uiElements.audioPlayer;
        
        // Clean up previous audio
        if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioPlayer.src);
        }
        
        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;
        
        // Set up event handlers
        audioPlayer.onloadedmetadata = () => {
            // Initialize audio processing
            const setupResult = AUDIO.setupAudioContext(audioPlayer);
            
            if (setupResult) {
                state.audioContext = setupResult.audioContext;
                state.analyser = setupResult.analyser;
                state.source = setupResult.source;
                state.dataArray = setupResult.dataArray;
                resolve(true);
            } else {
                reject(new Error("Failed to set up audio context"));
            }
        };
        
        audioPlayer.onerror = (err) => {
            reject(new Error(`Audio error: ${err.message || "Unknown error"}`));
        };
    });
}

// Become the host (when current host leaves)
function becomeHost() {
    mpState.isHost = true;
    
    // Update presence
    mpState.room.updatePresence({
        isHost: true
    });
    
    // Update UI
    UI.updateHostControls(true);
    addChatMessage("You are now the host.", "system");
}

// Update player positions during gameplay
export function updatePlayerPosition() {
    if (!mpState.isConnected || !state.gameRunning || state.replayMode) return;
    
    // Only update if player object exists and position has changed
    if (state.player) {
        // Check if position or health has changed before updating
        const currentPresence = mpState.room.presence[mpState.room.clientId] || {};
        const hasPositionChanged = 
            !currentPresence.x || 
            !currentPresence.y || 
            Math.abs(currentPresence.x - state.player.position.x) > 0.01 ||
            Math.abs(currentPresence.y - state.player.position.y) > 0.01;
        
        const hasHealthChanged = currentPresence.health !== state.playerHealth;
        
        if (hasPositionChanged || hasHealthChanged) {
            mpState.room.updatePresence({
                x: state.player.position.x,
                y: state.player.position.y,
                health: state.playerHealth,
                dead: state.playerHealth <= 0
            });
        }
    }
}

// Create and update other player meshes
export function updateOtherPlayers() {
    if (!mpState.isConnected || !state.scene) return;
    
    const players = mpState.room.presence;
    const clientIds = Object.keys(players);
    
    // Remove players that disconnected
    Object.keys(mpState.otherPlayerMeshes).forEach(id => {
        if (!clientIds.includes(id) || id === mpState.room.clientId) {
            if (mpState.otherPlayerMeshes[id] && mpState.otherPlayerMeshes[id].mesh) {
                state.scene.remove(mpState.otherPlayerMeshes[id].mesh);
                if (mpState.otherPlayerMeshes[id].mesh.geometry) {
                    mpState.otherPlayerMeshes[id].mesh.geometry.dispose();
                }
                if (mpState.otherPlayerMeshes[id].mesh.material) {
                    mpState.otherPlayerMeshes[id].mesh.material.dispose();
                }
            }
            delete mpState.otherPlayerMeshes[id];
        }
    });
    
    // Update or create meshes for other players
    clientIds.forEach(id => {
        if (id === mpState.room.clientId) return; // Skip self
        
        const playerData = players[id];
        if (!playerData || !playerData.x || !playerData.y) return; // Skip if missing position data
        
        // Create mesh if it doesn't exist
        if (!mpState.otherPlayerMeshes[id]) {
            const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16);
            const playerMaterial = new THREE.MeshBasicMaterial({
                color: PLAYER_COLOR_NORMAL,
                transparent: true,
                opacity: 0.7
            });
            
            const playerMesh = new THREE.Mesh(playerGeometry, playerMaterial);
            playerMesh.position.set(playerData.x, playerData.y, 0);
            state.scene.add(playerMesh);
            
            const username = mpState.room.peers[id]?.username || 'Player';
            
            mpState.otherPlayerMeshes[id] = {
                mesh: playerMesh,
                username: username,
                health: playerData.health || 0,
                dead: playerData.dead || false
            };
        }
        
        // Update position and health
        const otherPlayer = mpState.otherPlayerMeshes[id];
        if (otherPlayer && otherPlayer.mesh) {
            // Update position with lerping for smoother movement
            otherPlayer.mesh.position.lerp(
                new THREE.Vector3(playerData.x, playerData.y, 0),
                0.3 // Adjust lerp factor as needed
            );
            
            // Update health and death state
            otherPlayer.health = playerData.health || 0;
            otherPlayer.dead = playerData.dead || false;
            
            // Update appearance based on health/dead status
            if (otherPlayer.dead) {
                otherPlayer.mesh.material.color.set(0xff0000); // Red for dead players
                otherPlayer.mesh.material.opacity = 0.4;
            } else {
                // Color based on health percentage
                const healthPercent = Math.max(0, Math.min(1, otherPlayer.health / state.maxHealth));
                const color = new THREE.Color().setHSL(
                    healthPercent * 0.3, // Hue (0.3 = green, 0 = red)
                    0.8, // Saturation
                    0.5  // Lightness
                );
                otherPlayer.mesh.material.color.copy(color);
                otherPlayer.mesh.material.opacity = 0.7;
            }
        }
    });
}

// Get a list of valid target players for bullets
export function getValidTargetPlayers() {
    if (!mpState.isConnected) return [state.player]; // Single player mode
    
    const players = [];
    
    // Add local player if alive
    if (state.player && state.playerHealth > 0 && !state.multiplayerSpectator) {
        players.push(state.player);
    }
    
    // Add other players that are alive
    Object.entries(mpState.otherPlayerMeshes).forEach(([id, playerInfo]) => {
        if (playerInfo && playerInfo.mesh && !playerInfo.dead) {
            players.push(playerInfo.mesh);
        }
    });
    
    return players;
}

// Get a random target player
export function getRandomTargetPlayer() {
    const players = getValidTargetPlayers();
    
    // If no valid targets, return self as fallback
    if (players.length === 0) return state.player;
    
    // Pick a random player from the list
    return players[Math.floor(Math.random() * players.length)];
}

// Get the next target player using round-robin approach
export function getNextTargetPlayer() {
    const players = getValidTargetPlayers();
    
    // If no valid targets, return self as fallback
    if (players.length === 0) return state.player;
    
    // If just one player, return that player
    if (players.length === 1) return players[0];
    
    // Check if it's time to update target (every 0.5-2 seconds)
    const now = performance.now();
    if (now - mpState.lastTargetUpdate > (500 + Math.random() * 1500)) {
        mpState.lastTargetUpdate = now;
        mpState.currentTargetIndex = (mpState.currentTargetIndex + 1) % players.length;
    }
    
    // If currentTargetIndex is undefined, initialize it
    if (typeof mpState.currentTargetIndex === 'undefined') {
        mpState.currentTargetIndex = Math.floor(Math.random() * players.length);
    }
    
    return players[mpState.currentTargetIndex];
}

// Clean up resources when leaving a game
export function cleanupMultiplayerResources() {
    // Clean up other player meshes
    Object.keys(mpState.otherPlayerMeshes).forEach(id => {
        if (mpState.otherPlayerMeshes[id] && mpState.otherPlayerMeshes[id].mesh) {
            state.scene.remove(mpState.otherPlayerMeshes[id].mesh);
            if (mpState.otherPlayerMeshes[id].mesh.geometry) {
                mpState.otherPlayerMeshes[id].mesh.geometry.dispose();
            }
            if (mpState.otherPlayerMeshes[id].mesh.material) {
                mpState.otherPlayerMeshes[id].mesh.material.dispose();
            }
        }
    });
    mpState.otherPlayerMeshes = {};
}

// Handle player death in multiplayer
function handlePlayerDeath() {
    if (!mpState.isConnected || !state.gameRunning) return;
    
    mpState.room.updatePresence({
        dead: true
    });
    
    // Convert to spectator
    mpState.spectatorMode = true;
    
    // Send death event
    mpState.room.send({
        type: "gameEvent",
        event: "playerDied",
        playerId: mpState.room.clientId
    });
}

// Handle multiplayer game end
function handleMultiplayerGameEnd() {
    mpState.gameRunning = false;
    
    // Reset player state
    mpState.room.updatePresence({
        health: 100,
        dead: false,
        isReady: false
    });
    
    // Update local state
    mpState.isReady = false;
    mpState.spectatorMode = false;
    
    // Return to lobby UI
    import('./game.js').then(GAME => {
        GAME.stopGame("Multiplayer match ended");
    });
    
    UI.hideMultiplayerDisplay();
    UI.updateReadyButton(false);
}

// Find the host ID from presence data
function findHostId(presence) {
    for (const [clientId, data] of Object.entries(presence)) {
        if (data.isHost) return clientId;
    }
    return null;
}

// Update the players list in UI
function updatePlayersList(presence) {
    const playersList = document.getElementById('players-list');
    if (!playersList) return;
    
    playersList.innerHTML = '';
    
    Object.entries(mpState.room.peers).forEach(([clientId, peerInfo]) => {
        const playerData = presence[clientId] || {};
        const isHost = playerData.isHost || false;
        const isReady = playerData.isReady || false;
        const isSpectator = playerData.isSpectator || false;
        const isSelf = clientId === mpState.room.clientId;
        
        const playerItem = document.createElement('li');
        playerItem.className = 'player-item';
        playerItem.dataset.clientId = clientId;
        
        // Create avatar
        const avatarDiv = document.createElement('div');
        avatarDiv.className = 'player-avatar';
        if (peerInfo.avatarUrl) {
            const avatarImg = document.createElement('img');
            avatarImg.src = peerInfo.avatarUrl;
            avatarImg.alt = peerInfo.username || 'Player';
            avatarDiv.appendChild(avatarImg);
        }
        
        // Create player info
        const infoDiv = document.createElement('div');
        infoDiv.className = 'player-info';
        
        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-name';
        nameSpan.textContent = `${peerInfo.username || 'Player'}${isSelf ? ' (You)' : ''}`;
        
        infoDiv.appendChild(nameSpan);
        
        // Create status indicator
        const statusSpan = document.createElement('span');
        statusSpan.className = 'player-status';
        
        if (isHost) {
            statusSpan.textContent = 'Host';
            statusSpan.classList.add('host');
        } else if (isSpectator) {
            statusSpan.textContent = 'Spectator';
        } else if (isReady) {
            statusSpan.textContent = 'Ready';
            statusSpan.classList.add('ready');
        } else {
            statusSpan.textContent = 'Not Ready';
        }
        
        // Build player item
        playerItem.appendChild(avatarDiv);
        playerItem.appendChild(infoDiv);
        playerItem.appendChild(statusSpan);
        
        playersList.appendChild(playerItem);
    });
}

// Add message to chat
export function addChatMessage(message, type = "user", username = null) {
    const chatMessages = document.getElementById('chat-messages');
    if (!chatMessages) return;
    
    const messageDiv = document.createElement('div');
    messageDiv.className = 'chat-message';
    
    if (type === "system") {
        messageDiv.classList.add('chat-system');
        messageDiv.textContent = message;
    } else {
        const usernameSpan = document.createElement('span');
        usernameSpan.className = 'chat-username';
        usernameSpan.textContent = username || "Unknown";
        
        const messageSpan = document.createElement('span');
        messageSpan.className = 'chat-text';
        messageSpan.textContent = `: ${message}`;
        
        messageDiv.appendChild(usernameSpan);
        messageDiv.appendChild(messageSpan);
    }
    
    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight; // Auto-scroll to bottom
}

// Send chat message
export function sendChatMessage(message) {
    if (!mpState.isConnected || !message.trim()) return;
    
    try {
        mpState.room.send({
            type: "chat",
            message: message.trim(),
            username: mpState.room.peers[mpState.room.clientId]?.username || "Unknown"
        });
        
        return true;
    } catch (error) {
        console.error("Failed to send chat message:", error);
        return false;
    }
}

// Handle game events
function handleGameEvent(data) {
    switch(data.event) {
        case "gameStarted":
            if (!state.gameRunning && !mpState.spectatorMode) {
                startLocalMultiplayerGame();
            }
            break;
            
        case "playerDied":
            if (data.playerId !== mpState.room.clientId) {
                // Update UI to show player died
                UI.updatePlayerDeathStatus(data.playerId);
            }
            break;
            
        default:
            console.log("Unknown game event:", data.event);
    }
}