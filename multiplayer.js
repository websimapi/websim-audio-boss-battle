// --- Multiplayer Functionality ---
import { state, startGame, stopGame, resetGameState } from './game.js';
import * as UI from './ui.js';
import * as AUDIO from './audio.js';

// Multiplayer state
export const mpState = {
    room: null,             // WebsimSocket instance
    isHost: false,          // Whether the current user is the host
    isReady: false,         // Whether the current user is ready
    lobbyCode: '',          // The lobby code/room ID
    hostId: '',             // Client ID of the host
    audioObjectURL: null,   // Object URL for the audio file in multiplayer
    audioFilename: null,    // Name of the uploaded audio file
    songDuration: 0,        // Duration of the song
    gameStarted: false,     // Whether the multiplayer game has started
    joinedMidGame: false,   // Whether the user joined mid-game
};

// Cache UI elements for multiplayer functionality
export function cacheMPElements() {
    UI.uiElements.multiplayerButton = document.getElementById('multiplayer-button');
    UI.uiElements.multiplayerOverlay = document.getElementById('multiplayer-overlay');
    UI.uiElements.createLobbyButton = document.getElementById('create-lobby-button');
    UI.uiElements.joinLobbyButton = document.getElementById('join-lobby-button');
    UI.uiElements.joinForm = document.getElementById('join-form');
    UI.uiElements.lobbyCodeInput = document.getElementById('lobby-code-input');
    UI.uiElements.connectToLobbyButton = document.getElementById('connect-to-lobby-button');
    UI.uiElements.cancelJoinButton = document.getElementById('cancel-join-button');
    UI.uiElements.lobbyContainer = document.getElementById('lobby-container');
    UI.uiElements.hostControls = document.getElementById('host-controls');
    UI.uiElements.mpAudioUpload = document.getElementById('mp-audio-upload');
    UI.uiElements.mpStartGameButton = document.getElementById('mp-start-game-button');
    UI.uiElements.mpSettingsButton = document.getElementById('mp-settings-button');
    UI.uiElements.closeLobbyButton = document.getElementById('close-lobby-button');
    UI.uiElements.mpSettingsPanel = document.getElementById('mp-settings-panel');
    UI.uiElements.lobbyCode = document.getElementById('lobby-code');
    UI.uiElements.mpSongName = document.getElementById('mp-song-name');
    UI.uiElements.toggleReadyButton = document.getElementById('toggle-ready-button');
    UI.uiElements.leaveLobbyButton = document.getElementById('leave-lobby-button');
    UI.uiElements.connectedPlayers = document.getElementById('connected-players');
    UI.uiElements.backButton = document.getElementById('back-button');
    UI.uiElements.lobbyStatus = document.getElementById('lobby-status');
    UI.uiElements.createJoinSection = document.getElementById('create-join-section'); 
}

// Setup event listeners for multiplayer UI
export function setupMPEventListeners() {
    UI.uiElements.multiplayerButton?.addEventListener('click', showMultiplayerOverlay);
    UI.uiElements.createLobbyButton?.addEventListener('click', createLobby);
    UI.uiElements.joinLobbyButton?.addEventListener('click', showJoinForm);
    UI.uiElements.cancelJoinButton?.addEventListener('click', hideJoinForm);
    UI.uiElements.connectToLobbyButton?.addEventListener('click', joinLobby);
    UI.uiElements.mpAudioUpload?.addEventListener('change', handleMPAudioUpload);
    UI.uiElements.mpStartGameButton?.addEventListener('click', startMPGame);
    UI.uiElements.mpSettingsButton?.addEventListener('click', toggleSettingsPanel);
    UI.uiElements.closeLobbyButton?.addEventListener('click', closeLobby);
    UI.uiElements.toggleReadyButton?.addEventListener('click', toggleReady);
    UI.uiElements.leaveLobbyButton?.addEventListener('click', leaveLobby);
    UI.uiElements.backButton?.addEventListener('click', hideMultiplayerOverlay);
}

// Initialize settings panel by cloning the main game settings
function initSettingsPanel() {
    const mainSettings = document.getElementById('game-settings');
    if (mainSettings && UI.uiElements.mpSettingsPanel) {
        // Clone the game settings
        const settingsClone = mainSettings.cloneNode(true);
        settingsClone.id = 'mp-game-settings';
        
        // Clear any existing content
        UI.uiElements.mpSettingsPanel.innerHTML = '';
        UI.uiElements.mpSettingsPanel.appendChild(settingsClone);
        
        // Re-initialize event listeners for the cloned settings
        const difficultySlider = settingsClone.querySelector('#difficulty-slider');
        const bulletDensitySlider = settingsClone.querySelector('#bullet-density-slider');
        const patternComplexitySlider = settingsClone.querySelector('#pattern-complexity-slider');
        const startHealthSlider = settingsClone.querySelector('#start-health-slider');
        const regenRateSlider = settingsClone.querySelector('#regen-rate-slider');
        const controlSchemeRadios = settingsClone.querySelectorAll('input[name="control-scheme"]');
        const patternCheckboxes = settingsClone.querySelectorAll('#pattern-list input[type="checkbox"]');
        
        difficultySlider?.addEventListener('input', handleMPSettingChange);
        bulletDensitySlider?.addEventListener('input', handleMPSettingChange);
        patternComplexitySlider?.addEventListener('input', handleMPSettingChange);
        startHealthSlider?.addEventListener('input', handleMPSettingChange);
        regenRateSlider?.addEventListener('input', handleMPSettingChange);
        
        controlSchemeRadios.forEach(radio => radio.addEventListener('change', handleMPSettingChange));
        patternCheckboxes.forEach(checkbox => checkbox.addEventListener('change', handleMPPatternChange));
    }
}

// Handle multiplayer setting changes
function handleMPSettingChange(event) {
    // Similar to regular setting handler, but also updates room state
    const { id, value, type, name } = event.target;
    const parsedValue = type === 'range' ? parseFloat(value) : value;
    
    // Update local state first
    switch (id || name) {
        case 'difficulty-slider':
            state.settings.baseDifficulty = parsedValue;
            break;
        case 'bullet-density-slider':
            state.settings.bulletDensity = parsedValue;
            break;
        case 'pattern-complexity-slider':
            state.settings.patternComplexity = parsedValue;
            break;
        case 'start-health-slider':
            state.settings.startHealth = parseInt(value);
            state.maxHealth = state.settings.startHealth;
            break;
        case 'regen-rate-slider':
            state.settings.regenMultiplier = parsedValue;
            break;
        case 'control-scheme':
            state.settings.controlScheme = value;
            break;
    }
    
    // Update display (clone might have different IDs)
    UI.updateSettingsDisplay();
    
    // Broadcast the settings to other players
    if (mpState.room && mpState.isHost) {
        mpState.room.updateRoomState({
            settings: state.settings
        });
    }
}

// Handle pattern checkbox changes in multiplayer
function handleMPPatternChange(event) {
    if (event.target.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;
                        
        // Update local pattern state
        import('./config.js').then(CONFIG => {
            CONFIG.setPatternEnabled(patternName, isEnabled);
            
            // Broadcast the change to other players
            if (mpState.room && mpState.isHost) {
                mpState.room.updateRoomState({
                    patternStates: CONFIG.availablePatterns.reduce((obj, pattern) => {
                        obj[pattern.name] = pattern.enabled;
                        return obj;
                    }, {})
                });
            }
            
            // Validate pattern selection
            UI.validatePatternSelection();
        });
    }
}

// Show the multiplayer overlay
export function showMultiplayerOverlay() {
    UI.uiElements.overlay.style.display = 'none';
    UI.uiElements.multiplayerOverlay.style.display = 'flex';
    hideJoinForm();
    
    // Fetch available lobbies immediately
    fetchLobbies();
    
    // Initialize settings panel (do this each time to ensure settings are current)
    initSettingsPanel();
}

// Hide the multiplayer overlay and return to main menu
function hideMultiplayerOverlay() {
    UI.uiElements.multiplayerOverlay.style.display = 'none';
    UI.uiElements.overlay.style.display = 'flex';
    
    // If in a lobby, leave it
    if (mpState.room) {
        leaveLobby();
    }
}

// Show the join form and hide create/join buttons
function showJoinForm() {
    UI.uiElements.createJoinSection.style.display = 'none';
    UI.uiElements.joinForm.style.display = 'flex';
    UI.uiElements.lobbyCodeInput.focus();
}

// Hide the join form and show create/join buttons
function hideJoinForm() {
    if (!UI.uiElements.createJoinSection) {
        UI.uiElements.createJoinSection = document.getElementById('create-join-section');
    }
    UI.uiElements.createJoinSection.style.display = 'flex';
    UI.uiElements.joinForm.style.display = 'none';
    
    // Show lobby list instead
    if (!document.getElementById('lobbies-list')) {
        createLobbiesList();
    }
    document.getElementById('lobbies-list-container').style.display = 'block';
}

// Create the lobbies list UI
function createLobbiesList() {
    const lobbiesContainer = document.createElement('div');
    lobbiesContainer.id = 'lobbies-list-container';
    lobbiesContainer.innerHTML = `
        <h3>Available Lobbies</h3>
        <div id="lobbies-list" class="lobbies-list">
            <p>Loading lobbies...</p>
        </div>
        <button id="refresh-lobbies" class="button secondary-action">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
                <path d="M12 4C16.4183 4 20 7.58172 20 12C20 16.4183 16.4183 20 12 20C7.58172 20 4 16.4183 4 12C4 9.12613 5.4943 6.61796 7.6676 5.15625V7.5H9.6676V2.5H4.6676V4.5H6.36048C3.77639 6.20406 2 8.91027 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2V4Z"></path>
            </svg>
            Refresh
        </button>
    `;
    
    // Insert after create/join section
    UI.uiElements.createJoinSection.parentNode.insertBefore(
        lobbiesContainer,
        UI.uiElements.createJoinSection.nextSibling
    );
    
    // Add refresh event listener
    document.getElementById('refresh-lobbies').addEventListener('click', fetchLobbies);
}

// Fetch available lobbies
function fetchLobbies() {
    const lobbiesList = document.getElementById('lobbies-list');
    if (!lobbiesList) return;
    
    lobbiesList.innerHTML = '<p>Loading lobbies...</p>';
    
    // Simulate fetching lobbies (in a real impl, you'd call an API)
    // For this demo, we'll create a random number of dummy lobbies
    setTimeout(() => {
        // In a real implementation, this would be an API call to get available rooms
        // For this demo, we'll just simulate some random lobbies
        const dummyLobbies = [];
        const lobbyCount = Math.floor(Math.random() * 3) + 1; // 1-3 lobbies
        
        for (let i = 0; i < lobbyCount; i++) {
            dummyLobbies.push({
                id: `lobby-${Math.floor(Math.random() * 10000)}`,
                hostName: `Player${Math.floor(Math.random() * 100)}`,
                playerCount: Math.floor(Math.random() * 3) + 1,
                songName: `Song ${i+1}`,
                inProgress: Math.random() > 0.7 // 30% chance game is in progress
            });
        }
        
        if (dummyLobbies.length === 0) {
            lobbiesList.innerHTML = '<p>No active lobbies found.</p>';
            return;
        }
        
        lobbiesList.innerHTML = '';
        dummyLobbies.forEach(lobby => {
            const lobbyItem = document.createElement('div');
            lobbyItem.className = 'lobby-item';
            lobbyItem.innerHTML = `
                <div class="lobby-info">
                    <p class="lobby-name">Host: ${lobby.hostName}</p>
                    <p class="lobby-details">Players: ${lobby.playerCount} · Song: ${lobby.songName}</p>
                </div>
                <button class="button ${lobby.inProgress ? 'secondary-action' : 'primary-action'}">
                    ${lobby.inProgress ? 'Spectate' : 'Join'}
                </button>
            `;
            
            // Add join handler
            const joinButton = lobbyItem.querySelector('button');
            joinButton.addEventListener('click', () => {
                joinLobby(lobby.id);
            });
            
            lobbiesList.appendChild(lobbyItem);
        });
    }, 1000);
}

// Join a lobby by ID
function joinLobby(lobbyId) {
    UI.uiElements.lobbyStatus.textContent = 'Joining lobby...';
    
    try {
        // Initialize WebsimSocket with the specified room ID
        mpState.room = new WebsimSocket({ roomId: lobbyId });
        mpState.room.initialize().then(() => {
            // Set up event listeners for room events
            setupRoomEventListeners();
            
            mpState.isHost = false;
            mpState.lobbyCode = lobbyId;
            mpState.hostId = mpState.room.roomState.hostId || '';
            
            // Update UI
            UI.uiElements.lobbyCode.textContent = mpState.lobbyCode;
            UI.uiElements.hostControls.style.display = 'none';
            UI.uiElements.lobbyContainer.style.display = 'block';
            UI.uiElements.joinForm.style.display = 'none';
            document.getElementById('lobbies-list-container').style.display = 'none';
            
            // Check if the game has already started
            if (mpState.room.roomState.gameStarted) {
                // Join as spectator
                mpState.joinedMidGame = true;
                mpState.gameStarted = true;
                
                // Update status message
                UI.uiElements.lobbyStatus.textContent = 'Game in progress. Joining as spectator...';
                
                // Set presence as spectator
                mpState.room.updatePresence({
                    isReady: false,
                    isHost: false,
                    isSpectating: true,
                    health: state.settings.startHealth,
                    position: { x: 0, y: 0 }
                });
                
                // Start the game as spectator
                startMPGameAsSpectator();
            } else {
                // Normal join - not a spectator
                UI.uiElements.lobbyStatus.textContent = 'Joined lobby! Get ready for the game.';
                
                // Set initial presence
                mpState.room.updatePresence({
                    isReady: false,
                    isHost: false,
                    isSpectating: false,
                    health: state.settings.startHealth,
                    position: { x: 0, y: 0 }
                });
            }
            
            // Apply the host's settings
            if (mpState.room.roomState.settings) {
                Object.assign(state.settings, mpState.room.roomState.settings);
                UI.updateSettingsDisplay();
            }
            
            // Update song info if available
            if (mpState.room.roomState.songInfo) {
                UI.uiElements.mpSongName.textContent = mpState.room.roomState.songInfo.name || "No song selected";
                mpState.songDuration = mpState.room.roomState.songInfo.duration || 0;
            }
            
            // Update players list
            updatePlayersList();
        }).catch(error => {
            console.error('Failed to join lobby:', error);
            UI.uiElements.lobbyStatus.textContent = 'Failed to join lobby. Please try again.';
        });
        
    } catch (error) {
        console.error('Failed to join lobby:', error);
        UI.uiElements.lobbyStatus.textContent = 'Failed to join lobby. Please try again.';
    }
}

// Create a new lobby
async function createLobby() {
    UI.uiElements.lobbyStatus.textContent = 'Creating lobby...';
    
    try {
        // Initialize WebsimSocket
        mpState.room = new WebsimSocket();
        await mpState.room.initialize();
        
        // Set up event listeners for room events
        setupRoomEventListeners();
        
        // Set this client as the host
        mpState.isHost = true;
        mpState.hostId = mpState.room.clientId;
        mpState.lobbyCode = mpState.room.roomId;
        
        // Update UI
        UI.uiElements.lobbyCode.textContent = mpState.lobbyCode;
        UI.uiElements.hostControls.style.display = 'block';
        UI.uiElements.lobbyContainer.style.display = 'block';
        UI.uiElements.createJoinSection.style.display = 'none';
        UI.uiElements.lobbyStatus.textContent = 'Lobby created! Waiting for players...';
        
        // Initialize room state
        mpState.room.updateRoomState({
            settings: state.settings,
            gameStarted: false,
            hostId: mpState.room.clientId,
            songInfo: {
                name: "No song selected",
                duration: 0
            }
        });
        
        // Set initial presence
        mpState.room.updatePresence({
            isReady: false,
            isHost: true,
            isSpectating: false,
            health: state.settings.startHealth,
            position: { x: 0, y: 0 }
        });
        
        // Update players list
        updatePlayersList();
        
    } catch (error) {
        console.error('Failed to create lobby:', error);
        UI.uiElements.lobbyStatus.textContent = 'Failed to create lobby. Please try again.';
    }
}

// Join an existing lobby
async function joinLobby() {
    const lobbyCode = UI.uiElements.lobbyCodeInput.value.trim();
    
    if (!lobbyCode) {
        UI.uiElements.lobbyStatus.textContent = 'Please enter a lobby code.';
        return;
    }
    
    UI.uiElements.lobbyStatus.textContent = 'Joining lobby...';
    
    try {
        // Initialize WebsimSocket with the specified room ID
        mpState.room = new WebsimSocket({ roomId: lobbyCode });
        await mpState.room.initialize();
        
        // Set up event listeners for room events
        setupRoomEventListeners();
        
        mpState.isHost = false;
        mpState.lobbyCode = lobbyCode;
        mpState.hostId = mpState.room.roomState.hostId || '';
        
        // Update UI
        UI.uiElements.lobbyCode.textContent = mpState.lobbyCode;
        UI.uiElements.hostControls.style.display = 'none';
        UI.uiElements.lobbyContainer.style.display = 'block';
        UI.uiElements.joinForm.style.display = 'none';
        
        // Check if the game has already started
        if (mpState.room.roomState.gameStarted) {
            // Join as spectator
            mpState.joinedMidGame = true;
            mpState.gameStarted = true;
            
            // Update status message
            UI.uiElements.lobbyStatus.textContent = 'Game in progress. Joining as spectator...';
            
            // Set presence as spectator
            mpState.room.updatePresence({
                isReady: false,
                isHost: false,
                isSpectating: true,
                health: state.settings.startHealth,
                position: { x: 0, y: 0 }
            });
            
            // Start the game as spectator
            startMPGameAsSpectator();
        } else {
            // Normal join - not a spectator
            UI.uiElements.lobbyStatus.textContent = 'Joined lobby! Get ready for the game.';
            
            // Set initial presence
            mpState.room.updatePresence({
                isReady: false,
                isHost: false,
                isSpectating: false,
                health: state.settings.startHealth,
                position: { x: 0, y: 0 }
            });
        }
        
        // Apply the host's settings
        if (mpState.room.roomState.settings) {
            Object.assign(state.settings, mpState.room.roomState.settings);
            UI.updateSettingsDisplay();
        }
        
        // Update song info if available
        if (mpState.room.roomState.songInfo) {
            UI.uiElements.mpSongName.textContent = mpState.room.roomState.songInfo.name || "No song selected";
            mpState.songDuration = mpState.room.roomState.songInfo.duration || 0;
        }
        
        // Update players list
        updatePlayersList();
        
    } catch (error) {
        console.error('Failed to join lobby:', error);
        UI.uiElements.lobbyStatus.textContent = 'Failed to join lobby. Please check the code and try again.';
    }
}

// Set up WebsimSocket event listeners
function setupRoomEventListeners() {
    if (!mpState.room) return;
    
    // Subscribe to room state changes
    mpState.room.subscribeRoomState((currentRoomState) => {
        console.log('Room state updated:', currentRoomState);
        
        // Update host ID if it changed
        if (currentRoomState.hostId && currentRoomState.hostId !== mpState.hostId) {
            mpState.hostId = currentRoomState.hostId;
            
            // If this client became the host, update UI
            if (mpState.hostId === mpState.room.clientId && !mpState.isHost) {
                mpState.isHost = true;
                UI.uiElements.hostControls.style.display = 'block';
                
                // Update presence to reflect host status
                mpState.room.updatePresence({
                    isHost: true
                });
            }
        }
        
        // Update settings if they changed and we're not the host
        if (!mpState.isHost && currentRoomState.settings) {
            Object.assign(state.settings, currentRoomState.settings);
            UI.updateSettingsDisplay();
        }
        
        // Update pattern states if they changed and we're not the host
        if (!mpState.isHost && currentRoomState.patternStates) {
            import('./config.js').then(CONFIG => {
                Object.entries(currentRoomState.patternStates).forEach(([patternName, enabled]) => {
                    CONFIG.setPatternEnabled(patternName, enabled);
                });
                
                // Update checkboxes in UI to match
                const patternCheckboxes = document.querySelectorAll('#pattern-list input[type="checkbox"]');
                patternCheckboxes.forEach(checkbox => {
                    const patternName = checkbox.dataset.patternName;
                    if (patternName && currentRoomState.patternStates.hasOwnProperty(patternName)) {
                        checkbox.checked = currentRoomState.patternStates[patternName];
                    }
                });
                
                UI.validatePatternSelection();
            });
        }
        
        // Handle game start command from host
        if (currentRoomState.gameStarted && !mpState.gameStarted) {
            mpState.gameStarted = true;
            
            // Start the game if not a spectator
            if (!mpState.room.presence[mpState.room.clientId]?.isSpectating) {
                startMPGameAsPlayer();
            }
        }
        
        // Handle song info update
        if (currentRoomState.songInfo) {
            UI.uiElements.mpSongName.textContent = currentRoomState.songInfo.name || "No song selected";
            mpState.songDuration = currentRoomState.songInfo.duration || 0;
        }
        
        // Handle audio data update (if we don't have the audio yet)
        if (currentRoomState.audioData && !mpState.audioObjectURL && !mpState.isHost) {
            const dataURL = currentRoomState.audioData;
            if (dataURL) {
                // Convert data URL to Blob
                fetch(dataURL)
                    .then(res => res.blob())
                    .then(blob => {
                        const objectURL = URL.createObjectURL(blob);
                        mpState.audioObjectURL = objectURL;
                        UI.uiElements.audioPlayer.src = objectURL;
                        
                        // Enable start game button for host
                        if (mpState.isHost) {
                            UI.uiElements.mpStartGameButton.disabled = false;
                        }
                    })
                    .catch(error => {
                        console.error('Error loading audio data:', error);
                    });
            }
        }
    });
    
    // Subscribe to presence changes (player joins/leaves/updates)
    mpState.room.subscribePresence((currentPresence) => {
        console.log('Presence updated:', currentPresence);
        updatePlayersList();
        
        // Check if all players are ready (host only)
        if (mpState.isHost && !mpState.gameStarted) {
            checkAllPlayersReady();
        }
    });
    
    // Handle presence update requests (for in-game damage)
    mpState.room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
        if (updateRequest.type === 'damage' && !mpState.room.presence[mpState.room.clientId].isSpectating) {
            const currentHealth = mpState.room.presence[mpState.room.clientId].health || state.settings.startHealth;
            const newHealth = Math.max(0, currentHealth - updateRequest.amount);
            
            // Update local game state
            state.playerHealth = newHealth;
            
            // Update presence with new health
            mpState.room.updatePresence({
                health: newHealth,
                dead: newHealth <= 0
            });
            
            // Apply visual effects locally
            import('./player.js').then(PLAYER => {
                PLAYER.handlePlayerHit();
            });
        }
    });
    
    // Handle game events (audio position sync, bullet hits, etc.)
    mpState.room.onmessage = (event) => {
        const data = event.data;
        
        switch (data.type) {
            case "connected":
                console.log(`Player connected: ${data.clientId}, ${data.username}`);
                break;
                
            case "disconnected":
                console.log(`Player disconnected: ${data.clientId}, ${data.username}`);
                
                // If host disconnected, assign new host
                if (data.clientId === mpState.hostId) {
                    assignNewHost();
                }
                break;
                
            case "audioSync":
                // Sync the audio playback position when the host updates it
                if (!mpState.isHost && UI.uiElements.audioPlayer) {
                    UI.uiElements.audioPlayer.currentTime = data.position || 0;
                }
                break;
                
            case "gameOver":
                // Handle when a player is defeated or completes the song
                // Add player to spectator list
                break;
                
            case "bulletHit":
                // Render bullet hit effect at the specified position
                import('./utils.js').then(UTILS => {
                    UTILS.shakeCamera(data.intensity || 0.1, data.duration || 120);
                });
                break;
        }
    };
}

// Check if all players are ready
function checkAllPlayersReady() {
    if (!mpState.room || !mpState.isHost) return;
    
    const allPlayers = Object.entries(mpState.room.presence);
    const nonSpectators = allPlayers.filter(([_, data]) => !data.isSpectating);
    
    // Enable start button if we have audio, regardless of player count or ready status
    UI.uiElements.mpStartGameButton.disabled = !UI.uiElements.audioPlayer.src;
}

// Assign a new host if the current host disconnects
function assignNewHost() {
    if (!mpState.room) return;
    
    // Get all non-spectator players
    const nonSpectatorPlayers = Object.entries(mpState.room.presence)
        .filter(([_, data]) => !data.isSpectating);
    
    if (nonSpectatorPlayers.length > 0) {
        // Assign the first non-spectator player as the new host
        const [newHostId, _] = nonSpectatorPlayers[0];
        
        // If this client is the new host, update UI and state
        if (newHostId === mpState.room.clientId && !mpState.isHost) {
            mpState.isHost = true;
            mpState.hostId = newHostId;
            
            // Update UI
            UI.uiElements.hostControls.style.display = 'block';
            
            // Update room state
            mpState.room.updateRoomState({
                hostId: newHostId
            });
            
            // Update presence
            mpState.room.updatePresence({
                isHost: true
            });
            
            // Show notification
            UI.uiElements.lobbyStatus.textContent = 'You are now the host!';
        }
    }
}

// Update the players list in the UI
function updatePlayersList() {
    if (!mpState.room || !UI.uiElements.connectedPlayers) return;
    
    // Clear existing player list
    UI.uiElements.connectedPlayers.innerHTML = '';
    
    // Get all peers (players)
    const players = Object.entries(mpState.room.peers);
    
    // Sort by host first, then alphabetically
    players.sort(([idA, dataA], [idB, dataB]) => {
        // Host always first
        if (idA === mpState.hostId) return -1;
        if (idB === mpState.hostId) return 1;
        
        // Then sort by username
        return dataA.username.localeCompare(dataB.username);
    });
    
    // Add each player to the list
    players.forEach(([clientId, peerData]) => {
        const playerPresence = mpState.room.presence[clientId] || {};
        
        const playerItem = document.createElement('li');
        playerItem.className = 'player-item';
        playerItem.dataset.clientId = clientId;
        
        const playerAvatar = document.createElement('div');
        playerAvatar.className = 'player-avatar';
        
        const avatarImg = document.createElement('img');
        avatarImg.src = peerData.avatarUrl || 'https://via.placeholder.com/32';
        avatarImg.alt = 'Player Avatar';
        
        const playerInfo = document.createElement('div');
        playerInfo.className = 'player-info';
        
        const playerName = document.createElement('p');
        playerName.className = 'player-name';
        playerName.textContent = peerData.username || 'Unknown Player';
        
        const playerStatus = document.createElement('p');
        playerStatus.className = 'player-status';
        
        // Set status based on player's state
        if (clientId === mpState.hostId) {
            playerStatus.textContent = 'Host';
            playerStatus.classList.add('host');
        } else if (playerPresence.isSpectating) {
            playerStatus.textContent = 'Spectating';
            playerStatus.classList.add('spectating');
        } else if (playerPresence.isReady) {
            playerStatus.textContent = 'Ready';
            playerStatus.classList.add('ready');
        } else {
            playerStatus.textContent = 'Not Ready';
            playerStatus.classList.add('not-ready');
        }
        
        // Assemble the player item
        playerAvatar.appendChild(avatarImg);
        playerInfo.appendChild(playerName);
        playerInfo.appendChild(playerStatus);
        playerItem.appendChild(playerAvatar);
        playerItem.appendChild(playerInfo);
        
        UI.uiElements.connectedPlayers.appendChild(playerItem);
    });
}

// Toggle the ready status for this player
function toggleReady() {
    if (!mpState.room) return;
    
    mpState.isReady = !mpState.isReady;
    
    // Update UI
    if (mpState.isReady) {
        UI.uiElements.toggleReadyButton.textContent = 'Cancel Ready';
        UI.uiElements.toggleReadyButton.classList.add('ready');
    } else {
        UI.uiElements.toggleReadyButton.textContent = 'Ready';
        UI.uiElements.toggleReadyButton.classList.remove('ready');
    }
    
    // Update presence
    mpState.room.updatePresence({
        isReady: mpState.isReady
    });
}

// Toggle the settings panel visibility
function toggleSettingsPanel() {
    if (!UI.uiElements.mpSettingsPanel) return;
    
    const isVisible = UI.uiElements.mpSettingsPanel.style.display === 'block';
    UI.uiElements.mpSettingsPanel.style.display = isVisible ? 'none' : 'block';
}

// Handle audio upload for multiplayer
function handleMPAudioUpload(event) {
    if (!mpState.isHost || !mpState.room) return;
    
    const file = event.target.files[0];
    if (!file) return;
    
    // Update UI to show loading
    UI.uiElements.lobbyStatus.textContent = 'Uploading audio...';
    
    // Create an object URL for local use
    const objectURL = URL.createObjectURL(file);
    mpState.audioObjectURL = objectURL;
    mpState.audioFilename = file.name;
    
    // Set the audio player source
    UI.uiElements.audioPlayer.src = objectURL;
    
    // Wait for metadata to load
    UI.uiElements.audioPlayer.onloadedmetadata = () => {
        mpState.songDuration = UI.uiElements.audioPlayer.duration || 0;
        
        // Update room state with song info
        mpState.room.updateRoomState({
            songInfo: {
                name: file.name,
                duration: mpState.songDuration
            }
        });
        
        // Update UI
        UI.uiElements.mpSongName.textContent = file.name;
        UI.uiElements.lobbyStatus.textContent = `Song uploaded: ${file.name}`;
        
        // Try to initialize audio context
        initializeAudioContext();
        
        // Convert the file to data URL for sharing with other players
        const reader = new FileReader();
        reader.onload = (e) => {
            const dataURL = e.target.result;
            
            // Update room state with audio data
            mpState.room.updateRoomState({
                audioData: dataURL
            });
            
            // Check if all players are ready
            checkAllPlayersReady();
        };
        reader.onerror = () => {
            UI.uiElements.lobbyStatus.textContent = 'Error reading audio file.';
        };
        reader.readAsDataURL(file);
    };
    
    UI.uiElements.audioPlayer.onerror = () => {
        UI.uiElements.lobbyStatus.textContent = 'Error loading audio file.';
    };
}

// Initialize audio context for multiplayer
function initializeAudioContext() {
    if (!UI.uiElements.audioPlayer || !UI.uiElements.audioPlayer.src) return;
    
    const audioSetupResult = AUDIO.setupAudioContext(
        UI.uiElements.audioPlayer,
        UI.uiElements.mpStartGameButton,
        UI.uiElements.lobbyStatus
    );
    
    if (audioSetupResult) {
        state.audioContext = audioSetupResult.audioContext;
        state.analyser = audioSetupResult.analyser;
        state.source = audioSetupResult.source;
        state.dataArray = audioSetupResult.dataArray;
        
        console.log('Audio context initialized for multiplayer');
    } else {
        console.error('Failed to initialize audio context for multiplayer');
        UI.uiElements.lobbyStatus.textContent = 'Error setting up audio processing.';
    }
}

// Start the multiplayer game (host only)
function startMPGame() {
    if (!mpState.isHost || !mpState.room) return;
    
    // Ensure we have audio ready
    if (!UI.uiElements.audioPlayer || !UI.uiElements.audioPlayer.src) {
        UI.uiElements.lobbyStatus.textContent = 'Please select a song first.';
        return;
    }
    
    // Update room state to indicate game has started
    mpState.room.updateRoomState({
        gameStarted: true,
        gameStartTime: Date.now()
    });
    
    mpState.gameStarted = true;
    
    // Start the game locally
    startMPGameAsPlayer();
}

// Start the game as a regular player
function startMPGameAsPlayer() {
    // Hide the multiplayer overlay
    UI.uiElements.multiplayerOverlay.style.display = 'none';
    
    // Show game container
    UI.uiElements.gameContainer.style.display = 'block';
    
    // Reset game state but keep multiplayer connection
    resetGameState();
    
    // Initialize game with current settings
    state.maxHealth = state.settings.startHealth;
    state.playerHealth = state.settings.startHealth;
    
    // Start the game
    state.gameRunning = true;
    state.startTime = performance.now();
    
    // Play audio
    if (UI.uiElements.audioPlayer) {
        UI.uiElements.audioPlayer.currentTime = 0;
        UI.uiElements.audioPlayer.play().catch(error => {
            console.error('Error playing audio:', error);
            stopMPGame('Audio Playback Error');
        });
    }
    
    // Start game loop
    import('./game.js').then(GAME => {
        if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = requestAnimationFrame(GAME.gameLoop);
    });
    
    // Start position broadcast interval
    startPositionBroadcast();
}

// Start the game as a spectator (joining mid-game)
function startMPGameAsSpectator() {
    // Get current game time from host
    const gameStartTime = mpState.room.roomState.gameStartTime || 0;
    const currentTime = Date.now();
    const elapsedTime = (currentTime - gameStartTime) / 1000; // in seconds
    
    // Hide the multiplayer overlay
    UI.uiElements.multiplayerOverlay.style.display = 'none';
    
    // Show game container
    UI.uiElements.gameContainer.style.display = 'block';
    
    // Reset game state but keep multiplayer connection
    resetGameState();
    
    // Set as spectator
    state.spectatorMode = true;
    
    // Start the game
    state.gameRunning = true;
    state.startTime = performance.now() - (elapsedTime * 1000); // Adjust start time
    
    // Play audio from current position
    if (UI.uiElements.audioPlayer) {
        const targetTime = Math.min(
            elapsedTime,
            UI.uiElements.audioPlayer.duration || Infinity
        );
        UI.uiElements.audioPlayer.currentTime = Math.max(0, targetTime);
        UI.uiElements.audioPlayer.play().catch(error => {
            console.error('Error playing audio:', error);
            stopMPGame('Audio Playback Error');
        });
    }
    
    // Start game loop
    import('./game.js').then(GAME => {
        if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = requestAnimationFrame(GAME.gameLoop);
    });
    
    // Update UI to show spectator mode
    const spectatorInfo = document.createElement('div');
    spectatorInfo.id = 'spectator-info';
    spectatorInfo.textContent = 'SPECTATOR MODE';
    spectatorInfo.style.position = 'absolute';
    spectatorInfo.style.top = '15px';
    spectatorInfo.style.right = '15px';
    spectatorInfo.style.backgroundColor = 'rgba(255, 0, 255, 0.7)';
    spectatorInfo.style.padding = '8px 15px';
    spectatorInfo.style.borderRadius = '6px';
    spectatorInfo.style.color = '#fff';
    spectatorInfo.style.fontFamily = 'var(--font-primary)';
    spectatorInfo.style.zIndex = '20';
    UI.uiElements.gameContainer.appendChild(spectatorInfo);
}

// Broadcast player position at regular intervals
function startPositionBroadcast() {
    if (!mpState.room || !state.player) return;
    
    // Update presence with player position
    mpState.room.updatePresence({
        position: {
            x: state.player.position.x,
            y: state.player.position.y
        },
        health: state.playerHealth
    });
    
    // Schedule next update
    if (state.gameRunning && !mpState.room.presence[mpState.room.clientId]?.isSpectating) {
        setTimeout(startPositionBroadcast, 100); // Update 10 times per second
    }
}

// Stop the multiplayer game
function stopMPGame(reason = 'Game Over') {
    if (!mpState.gameStarted) return;
    
    // Stop the game
    state.gameRunning = false;
    
    // Stop animation frame
    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = null;
    }
    
    // Pause audio
    if (UI.uiElements.audioPlayer) {
        UI.uiElements.audioPlayer.pause();
    }
    
    // Update presence to indicate this player is now spectating
    if (mpState.room) {
        mpState.room.updatePresence({
            isSpectating: true,
            dead: state.playerHealth <= 0
        });
        
        // Broadcast game over message
        mpState.room.send({
            type: 'gameOver',
            clientId: mpState.room.clientId,
            reason: reason
        });
    }
    
    // Show multiplayer overlay
    UI.uiElements.gameContainer.style.display = 'none';
    UI.uiElements.multiplayerOverlay.style.display = 'flex';
    
    // Update status message
    UI.uiElements.lobbyStatus.textContent = `Game over: ${reason}`;
    
    // Remove spectator info if present
    const spectatorInfo = document.getElementById('spectator-info');
    if (spectatorInfo) spectatorInfo.remove();
}

// Leave the current lobby
function leaveLobby() {
    if (!mpState.room) return;
    
    // If this client is the host, assign a new host if possible
    if (mpState.isHost) {
        // Find first non-spectator player who isn't the current host
        const newHostCandidate = Object.entries(mpState.room.presence)
            .find(([clientId, data]) => !data.isSpectating && clientId !== mpState.room.clientId);
        
        if (newHostCandidate) {
            const [newHostId, _] = newHostCandidate;
            
            // Update room state before disconnecting
            mpState.room.updateRoomState({
                hostId: newHostId
            });
        }
    }
    
    // Close the WebsimSocket connection
    // This will trigger the disconnected event for other clients
    mpState.room = null;
    
    // Reset state
    mpState.isHost = false;
    mpState.isReady = false;
    mpState.lobbyCode = '';
    mpState.hostId = '';
    mpState.gameStarted = false;
    mpState.joinedMidGame = false;
    
    // Clean up audio
    if (mpState.audioObjectURL) {
        URL.revokeObjectURL(mpState.audioObjectURL);
        mpState.audioObjectURL = null;
    }
    mpState.audioFilename = null;
    mpState.songDuration = 0;
    
    // Hide lobby container
    UI.uiElements.lobbyContainer.style.display = 'none';
    UI.uiElements.mpSettingsPanel.style.display = 'none';
    UI.uiElements.createJoinSection.style.display = 'flex';
    UI.uiElements.joinForm.style.display = 'none';
    
    // Update status message
    UI.uiElements.lobbyStatus.textContent = 'Create or join a game!';
}

// Close the lobby (host only)
function closeLobby() {
    if (!mpState.isHost) return;
    
    // Update status
    UI.uiElements.lobbyStatus.textContent = 'Closing lobby...';
    
    // Clean up and reset UI
    leaveLobby();
}