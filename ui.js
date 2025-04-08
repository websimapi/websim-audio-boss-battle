// --- UI Interactions and Element Management ---
import * as THREE from 'three';
import { availablePatterns, setPatternEnabled, getEnabledPatternNames, defaultSettings } from './config.js';
import { setupAudioContext as initializeAudio, closeAudioContext } from './audio.js';
import { state, startSinglePlayerGame, stopGame, resetGameState, startReplay, loadAudio } from './game.js';

// --- DOM Element References ---
// Make uiElements exportable so other modules could potentially access it if needed (though prefer passing elements)
export let uiElements = {};

export function cacheUIElements() {
    uiElements = {
        // Overlays
        modeSelectOverlay: document.getElementById('mode-select-overlay'),
        singlePlayerOverlay: document.getElementById('single-player-overlay'),
        multiplayerLobbyOverlay: document.getElementById('multiplayer-lobby-overlay'),
        matchRoomOverlay: document.getElementById('match-room-overlay'),
        overlayMessageSP: document.getElementById('single-player-overlay')?.querySelector('.status-message'), // More specific selector

        // Buttons
        singlePlayerButton: document.getElementById('single-player-button'),
        multiplayerButton: document.getElementById('multiplayer-button'),
        backToModeSelectSP: document.getElementById('back-to-mode-select-sp'),
        backToModeSelectMP: document.getElementById('back-to-mode-select-mp'),
        backToLobby: document.getElementById('back-to-lobby'),
        createMatchButton: document.getElementById('create-match-button'),
        startButton: document.getElementById('start-button'), // SP start
        replayButton: document.getElementById('replay-button'), // SP replay
        exitReplayButton: document.getElementById('exit-replay-button'),
        playerReadyButton: document.getElementById('player-ready-button'), // MP ready (non-host AND host)
        startMatchButton: document.getElementById('start-match-button'), // MP start (host only)

        // Audio Elements
        audioUpload: document.getElementById('audio-upload'), // SP upload input
        audioUploadLabel: document.querySelector('label[for="audio-upload"]'), // SP upload label
        loadingMessage: document.getElementById('loading-message'), // SP loading
        audioPlayer: document.getElementById('audio-player'),
        matchAudioUpload: document.getElementById('match-audio-upload'), // MP upload input
        matchAudioUploadLabel: document.querySelector('label[for="match-audio-upload"]'), // MP upload label
        matchLoadingMessage: document.getElementById('match-loading-message'), // MP loading/processing

        // Game Elements
        canvas: document.getElementById('game-canvas'),
        gameContainer: document.getElementById('game-container'),
        statsDisplay: document.getElementById('stats'), // Container for stats
        timeSurvivedDisplay: document.getElementById('time-survived'),
        intensityDisplay: document.getElementById('intensity'),
        playerHealthDisplay: document.getElementById('player-health'),
        replayControlsContainer: document.getElementById('replay-controls'),
        multiplayerAvatarsContainer: document.getElementById('multiplayer-avatars'), // Container for other player visuals

        // SP Settings
        gameSettingsContainer: document.getElementById('game-settings'),
        controlSchemeRadios: document.querySelectorAll('input[name="control-scheme"]'),
        patternListElement: document.getElementById('pattern-list'),
        patternNoteElement: document.getElementById('pattern-selection')?.querySelector('.pattern-note'),
        difficultySlider: document.getElementById('difficulty-slider'),
        bulletDensitySlider: document.getElementById('bullet-density-slider'),
        patternComplexitySlider: document.getElementById('pattern-complexity-slider'),
        startHealthSlider: document.getElementById('start-health-slider'),
        regenRateSlider: document.getElementById('regen-rate-slider'),
        difficultyValueSpan: document.getElementById('difficulty-value'),
        bulletDensityValueSpan: document.getElementById('bullet-density-value'),
        patternComplexityValueSpan: document.getElementById('pattern-complexity-value'),
        startHealthValueSpan: document.getElementById('start-health-value'),
        regenRateValueSpan: document.getElementById('regen-rate-value'),

        // MP Lobby Elements
        connectionStatus: document.getElementById('connection-status'),
        lobbyPlayersUl: document.getElementById('players-ul'),
        lobbyMatchesUl: document.getElementById('matches-ul'),
        noMatchesLi: document.querySelector('#matches-ul .no-matches'),

        // MP Match Room Elements
        matchRoomTitle: document.getElementById('match-room-title'),
        matchStatus: document.getElementById('match-status'),
        matchControlsContainer: document.getElementById('match-controls'), // Container for Ready/Start buttons
        matchPlayersUl: document.getElementById('match-players-ul'),
        matchSpectatorsUl: document.getElementById('match-spectators-ul'),
        playerCountSpan: document.getElementById('player-count'),
        spectatorCountSpan: document.getElementById('spectator-count'),
        matchSongInfo: document.getElementById('match-song-info'),
        matchSongName: document.getElementById('match-song-name'),
        matchGameSettingsContainer: document.getElementById('match-game-settings'), // MP settings container
        // MP Settings Inputs (prefix with mp-)
        mpDifficultySlider: document.getElementById('mp-difficulty-slider'),
        mpBulletDensitySlider: document.getElementById('mp-bullet-density-slider'),
        mpPatternComplexitySlider: document.getElementById('mp-pattern-complexity-slider'),
        mpStartHealthSlider: document.getElementById('mp-start-health-slider'),
        mpRegenRateSlider: document.getElementById('mp-regen-rate-slider'),
        mpDifficultyValueSpan: document.getElementById('mp-difficulty-value'),
        mpBulletDensityValueSpan: document.getElementById('mp-bullet-density-value'),
        mpPatternComplexityValueSpan: document.getElementById('mp-pattern-complexity-value'),
        mpStartHealthValueSpan: document.getElementById('mp-start-health-value'),
        mpRegenRateValueSpan: document.getElementById('mp-regen-rate-value'),
        mpPatternListElement: document.getElementById('mp-pattern-list'),
        mpPatternNoteElement: document.getElementById('mp-pattern-note'),
    };
    // Add a check to ensure essential elements were found
    if (!uiElements.canvas || !uiElements.modeSelectOverlay || !uiElements.gameContainer) {
        console.error("Essential UI elements (canvas, modeSelectOverlay, gameContainer) not found! Check HTML IDs.");
    }
}

export function setupUIEventListeners() {
    if (!Object.keys(uiElements).length || !uiElements.canvas) { // Check for canvas as a proxy for initialization
        console.error("UI Elements not cached or essential elements missing. Call cacheUIElements() first.");
        return;
    }

    // --- Mode Selection ---
    uiElements.singlePlayerButton?.addEventListener('click', () => showOverlay('single-player'));
    uiElements.multiplayerButton?.addEventListener('click', () => {
        showOverlay('multiplayer-lobby');
        // Trigger connection attempt from lobby.js
        window.dispatchEvent(new CustomEvent('ui-connect-multiplayer'));
    });
    uiElements.backToModeSelectSP?.addEventListener('click', () => {
        stopGame("Back to Mode Select"); // Stop game if running
        showOverlay('mode-select');
    });
    uiElements.backToModeSelectMP?.addEventListener('click', () => {
        // Trigger disconnect from lobby.js
        window.dispatchEvent(new CustomEvent('ui-disconnect-multiplayer'));
        showOverlay('mode-select');
    });

    // --- Single Player ---
    uiElements.audioUpload?.addEventListener('change', handleAudioUpload);
    uiElements.startButton?.addEventListener('click', handleStartSinglePlayer); // Use specific handler
    uiElements.replayButton?.addEventListener('click', handleStartReplay); // Use specific handler
    uiElements.controlSchemeRadios?.forEach(radio => {
        radio.addEventListener('change', handleControlSchemeChange);
    });
    uiElements.difficultySlider?.addEventListener('input', (e) => handleSettingChange(e, false)); // false = not MP setting
    uiElements.bulletDensitySlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.patternComplexitySlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.startHealthSlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.regenRateSlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.patternListElement?.addEventListener('change', (e) => handlePatternSelectionChange(e, false));

    // --- Multiplayer Lobby ---
    uiElements.createMatchButton?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('ui-create-match'));
    });
    // Event listeners for join/spectate buttons will be added dynamically when matches are rendered

    // --- Multiplayer Match Room ---
    uiElements.backToLobby?.addEventListener('click', () => {
        stopGame("Back to Lobby"); // Stop potential game in progress locally
        window.dispatchEvent(new CustomEvent('ui-leave-match'));
        // showOverlay('multiplayer-lobby'); // Show lobby called by stopGame
    });
    uiElements.matchAudioUpload?.addEventListener('change', handleMatchAudioUpload);
    // Ready button applies to host and non-host now
    uiElements.playerReadyButton?.addEventListener('click', handlePlayerReadyToggle);
    // Start button is only for host
    uiElements.startMatchButton?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('ui-start-match'));
    });
    // MP Settings Listeners
    uiElements.mpDifficultySlider?.addEventListener('input', (e) => handleSettingChange(e, true)); // true = MP setting
    uiElements.mpBulletDensitySlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpPatternComplexitySlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpStartHealthSlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpRegenRateSlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpPatternListElement?.addEventListener('change', (e) => handlePatternSelectionChange(e, true));

    // --- Replay ---
    uiElements.exitReplayButton?.addEventListener('click', () => {
        console.log("Exit Replay button clicked");
        stopGame("Replay Exited"); // Stop the game/replay loop
    });

    // Initial Population
    populatePatternList(false); // Populate SP patterns
    populatePatternList(true); // Populate MP patterns (will be synced later)
    syncMatchSettingsUI(defaultSettings, false); // SP
    syncMatchSettingsUI(defaultSettings, true); // MP
    validatePatternSelection(false); // Ensure SP button state is correct initially
    validatePatternSelection(true); // Ensure MP start button state correct initially
    hideReplayControls(); // Ensure replay controls are hidden initially
}

// --- Event Handlers ---

// Single Player Audio Upload
function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        const objectURL = URL.createObjectURL(file);
        loadAudio(objectURL, false); // Load for single player
        // Clean up previous audio object URL if exists from SP context
        if (state.currentSongUrl && state.currentSongUrl.startsWith('blob:')) {
            // Be careful not to revoke the one we just created if loadAudio was instant
            if (state.currentSongUrl !== objectURL) {
                URL.revokeObjectURL(state.currentSongUrl);
            }
        }

    } else {
        // No file selected - clear audio
        if (state.currentSongUrl && state.currentSongUrl.startsWith('blob:')) {
            URL.revokeObjectURL(state.currentSongUrl);
        }
        loadAudio(null, false); // Clear audio source
        updateOverlayStatus("Upload an audio file and press Start!");
    }
}

// Multiplayer Audio Upload (Host only)
function handleMatchAudioUpload(event) {
    const file = event.target.files[0];
    if (file && state.isHost) {
        setMatchLoadingMessage(true, "Uploading...");
        // Disable start button while uploading
        enableStartMatchButton(false, "Uploading song...");

        // Use websim upload
        websim.upload(file).then(url => {
            console.log("Song uploaded successfully:", url);
            setMatchLoadingMessage(false);
            // Notify lobby.js to update roomState with the new song URL
            window.dispatchEvent(new CustomEvent('ui-song-uploaded', { detail: { url: url, name: file.name } }));
            // Update local UI immediately
            updateMatchSongInfo(file.name);
            // Re-enable start button check
            checkHostCanStart();

        }).catch(error => {
            console.error('Error uploading file:', error);
            alert(`Error uploading song: ${error.message || error}`);
            setMatchLoadingMessage(false);
            // Re-enable start button check (might still be possible if previous song exists?)
            checkHostCanStart();
        });
    }
}

function handleStartSinglePlayer() {
    // Resume audio context if suspended
    if (state.audioContext && state.audioContext.state === 'suspended') {
        state.audioContext.resume().then(() => {
            console.log("AudioContext resumed on Start.");
            startSinglePlayerGame();
        }).catch(e => {
            console.error("Error resuming AudioContext:", e);
            alert("Could not resume audio. Please interact with the page (e.g., click) and try again.");
            stopGame("Audio Resume Failed");
        });
    } else if (state.audioLoaded) {
        startSinglePlayerGame();
    } else {
        console.warn("Start button clicked but audio not ready.");
        // Show error? Button should be disabled.
    }
}

function handleStartReplay() {
    console.log("Replay button clicked");
    // Resume audio context if suspended (needed for replay audio too)
    if (state.audioContext && state.audioContext.state === 'suspended') {
        state.audioContext.resume().then(() => {
            console.log("AudioContext resumed for Replay.");
            startReplay();
        }).catch(e => {
            console.error("Error resuming AudioContext for Replay:", e);
            alert("Could not resume audio for replay. Please interact with the page (e.g., click) and try again.");
            // stopGame("Audio Resume Failed"); // Let startReplay handle errors?
        });
    } else {
        startReplay();
    }
}

function handleControlSchemeChange(event) {
    // Update SP setting directly, MP setting is handled via roomState sync
    if (!state.isMultiplayer || state.isHost) { // Allow SP or Host to change locally
        state.settings.controlScheme = event.target.value;
        console.log("Control Scheme changed to:", state.settings.controlScheme);
        // Reset keyboard keys if switching away from WASD
        if (state.settings.controlScheme !== 'wasd') {
            Object.keys(state.keys).forEach(key => state.keys[key] = false);
        }
        console.log("Local state.settings updated:", state.settings);
        // If host, notify lobby to update roomState
        if (state.isHost && state.currentMatchId) {
            window.dispatchEvent(new CustomEvent('ui-setting-changed', {
                detail: { setting: 'controlScheme', value: state.settings.controlScheme }
            }));
        }
    }
}

// Handles both SP and MP setting changes
function handleSettingChange(event, isMp) {
    const { id, value, type } = event.target;
    const parsedValue = type === 'range' ? parseFloat(value) : value;
    const settingId = isMp ? id.substring(3) : id; // Remove "mp-" prefix if mp
    let settingKey = '';

    switch (settingId) {
        case 'difficulty-slider': settingKey = 'baseDifficulty'; break;
        case 'bullet-density-slider': settingKey = 'bulletDensity'; break;
        case 'pattern-complexity-slider': settingKey = 'patternComplexity'; break;
        case 'start-health-slider': settingKey = 'startHealth'; break;
        case 'regen-rate-slider': settingKey = 'regenMultiplier'; break;
        default:
            console.warn(`Unknown setting ID derived: ${settingId} from element ${id}`);
            return; // Unknown slider
    }

    const finalValue = (settingKey === 'startHealth') ? parseInt(value) : parsedValue;

    // Update local state.settings (for SP or host's view)
    state.settings[settingKey] = finalValue;

    // If SP, update health state directly if needed
    if (!isMp && settingKey === 'startHealth') {
        state.maxHealth = finalValue;
        if (!state.gameRunning) {
            state.playerHealth = finalValue;
            updateGameStatsUI();
            updateHealthVisuals();
        }
    }

    // Update the specific span related to this slider
    const valueSpan = document.getElementById(`${id.replace('-slider', '-value')}`);
    if (valueSpan) {
        valueSpan.textContent = (settingKey === 'startHealth' || settingKey === 'startHealth') ? finalValue : finalValue.toFixed(1);
    } else {
        console.warn(`Could not find value span for slider: ${id}`);
    }
    console.log(`Local state.settings.${settingKey} updated to: ${finalValue}`);

    // If multiplayer and host changed the setting, notify lobby.js
    if (isMp && state.isHost && state.currentMatchId) {
        window.dispatchEvent(new CustomEvent('ui-setting-changed', {
            detail: { setting: settingKey, value: finalValue }
        }));
    }
}

function handlePatternSelectionChange(event, isMp) {
    if (event.target.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;

        if (!isMp) {
            // SP: Update the actual config array directly
            setPatternEnabled(patternName, isEnabled);
            validatePatternSelection(false); // Re-validate SP after change
        } else {
            // MP: Only host interaction matters here
            if (state.isHost && state.currentMatchId) {
                // Construct the *new* complete list of enabled pattern names from the UI checkboxes
                const enabledNames = [];
                const checkboxes = uiElements.mpPatternListElement.querySelectorAll('input[type="checkbox"]');
                checkboxes.forEach(cb => {
                    if (cb.checked) {
                        enabledNames.push(cb.dataset.patternName);
                    }
                });

                console.log("Host changed enabled patterns to:", enabledNames);
                // Update local state.settings temporarily for responsiveness if needed,
                // but rely on roomState update for actual game settings
                state.settings.enabledPatterns = enabledNames;

                // Notify lobby.js to update roomState
                window.dispatchEvent(new CustomEvent('ui-setting-changed', {
                    detail: { setting: 'enabledPatterns', value: enabledNames }
                }));

                // Re-validate MP immediately based on UI state (will re-validate again on roomState update)
                validatePatternSelection(true);
                // Check if host can start again, as pattern validity might have changed
                checkHostCanStart();
            }
        }
    }
}

// This handles the Ready button click for both host and non-host players
function handlePlayerReadyToggle() {
    const button = uiElements.playerReadyButton;
    if (!button || !state.room || !state.room.clientId) return;

    // Determine current ready state from presence (most reliable source)
    const currentPresence = state.room.presence[state.room.clientId];
    const isCurrentlyReady = currentPresence?.isReady || false;
    const newReadyState = !isCurrentlyReady;

    // Update button appearance immediately (optimistic update)
    setPlayerReadyButtonState(newReadyState);

    // Notify lobby.js to update presence
    window.dispatchEvent(new CustomEvent('ui-set-ready', { detail: { isReady: newReadyState } }));
}

// --- UI Update Functions ---

// Show a specific overlay and hide others
export function showOverlay(overlayId, message = null, showReplay = false) {
    const overlays = [
        uiElements.modeSelectOverlay,
        uiElements.singlePlayerOverlay,
        uiElements.multiplayerLobbyOverlay,
        uiElements.matchRoomOverlay
    ];
    let targetOverlayElement = null;

    overlays.forEach(overlay => {
        if (overlay) {
            if (overlay.id === `${overlayId}-overlay`) {
                overlay.style.display = 'flex';
                targetOverlayElement = overlay;
            } else {
                overlay.style.display = 'none';
            }
        }
    });

    // Hide game container when any overlay is shown
    if (uiElements.gameContainer) uiElements.gameContainer.style.display = 'none';

    // Update status message if provided
    if (message && targetOverlayElement) {
        // Find the correct status message element within the target overlay
        const statusElement = targetOverlayElement.querySelector('.status-message');
        if (statusElement) {
            statusElement.textContent = message;
        } else if (overlayId === 'single-player' && uiElements.overlayMessageSP) {
            // Fallback for SP overlay's specific element if needed
            uiElements.overlayMessageSP.textContent = message;
        }
    }

    // Handle replay button visibility (only on SP overlay)
    if (overlayId === 'single-player' && uiElements.replayButton) {
        uiElements.replayButton.style.display = (showReplay && state.replayData && state.replayData.length > 0) ? 'inline-flex' : 'none';
    } else if (uiElements.replayButton) {
        uiElements.replayButton.style.display = 'none'; // Hide on other overlays
    }

    // Enable/disable settings based on which overlay is shown
    const settingsEnabledSP = (overlayId === 'single-player');
    setSettingsEnabled(settingsEnabledSP, false); // Enable/disable SP settings

    // Clear multiplayer avatars when returning to lobby/menus
    if (uiElements.multiplayerAvatarsContainer && overlayId !== 'game') {
        uiElements.multiplayerAvatarsContainer.innerHTML = '';
    }

    // MP settings enabled state depends on being host AND in the match room lobby
    const matchData = state.room?.roomState?.matches?.[state.currentMatchId];
    const settingsEnabledMP = (overlayId === 'match-room' && state.isHost && matchData?.status === 'lobby');
    setSettingsEnabled(settingsEnabledMP, true); // Enable/disable MP settings

    // Reset relevant UI states when showing overlays
    hideReplayControls();
    hideSpectatorIndicator();
    if (overlayId === 'multiplayer-lobby') {
        updateConnectionStatus("Connecting..."); // Reset status
    }
    if (overlayId === 'single-player') {
        // Reset SP audio upload state if needed
        // uiElements.audioUpload.value = null; // Maybe don't clear automatically
        // Update SP settings display
    }
    if (overlayId === 'match-room') {
        // Reset match room UI elements to default state before populating (if matchData exists)
        if (matchData) {
            updateMatchRoomView(matchData, state.room?.presence || {}, state.room?.clientId || null);
        } else {
            // If no match data (e.g., error case), show defaults
            updateMatchSongInfo("No song selected");
            updateMatchPlayerList({}, null, {}); // Clear lists
            updateMatchSpectatorList([]);
            setMatchLoadingMessage(false);
            // Reset button states
            setPlayerReadyButtonState(false); // Reset to 'Not Ready'
            enableStartMatchButton(false, "Waiting for players/song...");
            // Sync settings display with defaults
            syncMatchSettingsUI(defaultSettings, true);
        }
    }
}

// Hide all major overlays (mode select, sp, mp lobby, match room)
export function hideAllOverlays() {
    const overlays = [
        uiElements.modeSelectOverlay,
        uiElements.singlePlayerOverlay,
        uiElements.multiplayerLobbyOverlay,
        uiElements.matchRoomOverlay
    ];
    overlays.forEach(overlay => {
        if (overlay) overlay.style.display = 'none';
    });
}

// Show the game container and hide overlays
export function showGameContainer() {
    hideAllOverlays();
    if (uiElements.gameContainer) uiElements.gameContainer.style.display = 'block';
    // Disable all settings when game is active
    setSettingsEnabled(false, false); // SP settings
    setSettingsEnabled(false, true); // MP settings container
}

// Updates the status message in the SP overlay
export function updateOverlayStatus(message) {
    if (uiElements.overlayMessageSP) {
        uiElements.overlayMessageSP.textContent = message;
    }
}

// Set loading message visibility and text
export function setLoadingMessage(visible, message = "Loading Audio...") {
    if (uiElements.loadingMessage) {
        uiElements.loadingMessage.style.display = visible ? 'inline-flex' : 'none';
        if (visible) {
            uiElements.loadingMessage.childNodes[1].nodeValue = ` ${message}`; // Update text node
        }
    }
}
export function setMatchLoadingMessage(visible, message = "Processing...") {
    if (uiElements.matchLoadingMessage) {
        uiElements.matchLoadingMessage.style.display = visible ? 'inline-flex' : 'none';
        if (visible) {
            uiElements.matchLoadingMessage.childNodes[1].nodeValue = ` ${message}`;
        }
    }
}

// --- Multiplayer UI Update Functions ---

export function updateConnectionStatus(status, isError = false) {
    if (uiElements.connectionStatus) {
        uiElements.connectionStatus.textContent = status;
        uiElements.connectionStatus.className = 'status-message'; // Reset class
        if (isError) {
            uiElements.connectionStatus.classList.add('error');
        } else if (status.toLowerCase().includes('connected')) {
            uiElements.connectionStatus.classList.add('connected');
        }
    }
    // Enable create match button only when connected
    if (uiElements.createMatchButton) {
        uiElements.createMatchButton.disabled = !status.toLowerCase().includes('connected');
    }
}

export function updateLobbyPlayerList(peers, selfId) {
    if (!uiElements.lobbyPlayersUl) return;
    uiElements.lobbyPlayersUl.innerHTML = ''; // Clear list
    const sortedPeers = Object.values(peers).sort((a, b) => a.username.localeCompare(b.username));

    sortedPeers.forEach(peer => {
        const li = document.createElement('li');
        li.dataset.clientId = peer.id;
        if (peer.id === selfId) {
            li.classList.add('is-self');
        }

        const img = document.createElement('img');
        img.src = peer.avatarUrl || 'avatar-placeholder.png'; // Add a placeholder image?
        img.alt = 'Avatar';
        img.classList.add('avatar');

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('username');
        nameSpan.textContent = peer.username || `User ${peer.id.substring(0, 4)}`;
        if (peer.id === selfId) {
            nameSpan.textContent += ' (You)';
        }

        // Optional: Display client ID for debugging
        // const idSpan = document.createElement('span');
        // idSpan.classList.add('client-id');
        // idSpan.textContent = `ID: ${peer.id}`;

        li.appendChild(img);
        li.appendChild(nameSpan);
        // li.appendChild(idSpan);
        uiElements.lobbyPlayersUl.appendChild(li);
    });
}

export function updateLobbyMatchList(matches, selfId) {
    if (!uiElements.lobbyMatchesUl || !uiElements.noMatchesLi) return;
    uiElements.lobbyMatchesUl.innerHTML = ''; // Clear list, except the "no matches" item template

    const matchIds = Object.keys(matches || {}); // Handle null matches

    if (matchIds.length === 0) {
        uiElements.noMatchesLi.style.display = 'flex';
        return;
    }

    uiElements.noMatchesLi.style.display = 'none';
    // Sort matches by creation time? (Newest first)
    const sortedMatchIds = matchIds.sort((a, b) => (matches[b]?.creationTime || 0) - (matches[a]?.creationTime || 0));

    sortedMatchIds.forEach(matchId => {
        const match = matches[matchId];
        if (!match || !match.hostId) return; // Skip invalid match data

        const li = document.createElement('li');
        li.classList.add('match-item');
        li.dataset.matchId = matchId;

        const infoDiv = document.createElement('div');
        infoDiv.classList.add('match-info');

        const hostSpan = document.createElement('span');
        hostSpan.classList.add('match-host');
        hostSpan.textContent = `Host: ${match.hostUsername || 'Unknown'}`;
        if (match.hostId === selfId) {
            hostSpan.textContent += ' (You)';
        }

        const playersSpan = document.createElement('span');
        playersSpan.classList.add('match-player-count');
        const playerCount = Object.keys(match.playerSlots || {}).length;
        const spectatorCount = Object.keys(match.spectatorSlots || {}).length;
        playersSpan.textContent = `Players: ${playerCount}, Spectators: ${spectatorCount}`;

        const statusSpan = document.createElement('span');
        statusSpan.classList.add('match-status', match.status || 'unknown');
        statusSpan.textContent = `Status: ${match.status || 'Unknown'}`;

        infoDiv.appendChild(hostSpan);
        infoDiv.appendChild(playersSpan);
        infoDiv.appendChild(statusSpan);

        const actionsDiv = document.createElement('div');
        actionsDiv.classList.add('match-actions');

        // Add buttons based on status and whether player is already in
        const isInThisMatch = state.room?.presence[selfId]?.currentMatchId === matchId;
        const isInAnyMatch = !!state.room?.presence[selfId]?.currentMatchId;
        const canJoin = match.status === 'lobby' && !isInAnyMatch; // Can only join if not in *any* match
        const canSpectate = !isInAnyMatch; // Can only spectate if not in *any* match

        if (canJoin) {
            const joinButton = document.createElement('button');
            joinButton.textContent = 'Join';
            joinButton.classList.add('button', 'secondary-action');
            joinButton.onclick = () => {
                window.dispatchEvent(new CustomEvent('ui-join-match', { detail: { matchId: matchId } }));
            };
            actionsDiv.appendChild(joinButton);
        }
        if (canSpectate) {
            const spectateButton = document.createElement('button');
            spectateButton.textContent = 'Spectate';
            spectateButton.classList.add('button', 'secondary-action');
            spectateButton.style.borderColor = 'var(--warning-color)'; // Style differently maybe
            spectateButton.style.color = 'var(--warning-color)';
            spectateButton.onclick = () => {
                window.dispatchEvent(new CustomEvent('ui-spectate-match', { detail: { matchId: matchId } }));
            };
            actionsDiv.appendChild(spectateButton);
        }
        if (isInThisMatch) { // Check if specifically in *this* match
            const currentMatchSpan = document.createElement('span');
            currentMatchSpan.textContent = "(Current)";
            currentMatchSpan.style.color = 'var(--accent-color)';
            currentMatchSpan.style.fontStyle = 'italic';
            currentMatchSpan.style.marginLeft = '10px';
            actionsDiv.appendChild(currentMatchSpan);
        }

        li.appendChild(infoDiv);
        li.appendChild(actionsDiv);
        uiElements.lobbyMatchesUl.appendChild(li);
    });
}

// --- Match Room UI Update Functions ---

export function updateMatchRoomView(matchData, presenceData, selfId) {
    console.log("Updating Match Room View. Host:", matchData.hostId === selfId, "Status:", matchData.status);
    if (!matchData || !uiElements.matchRoomOverlay || uiElements.matchRoomOverlay.style.display === 'none' || !selfId) return; // Only update if visible and we know who we are

    const isHost = matchData.hostId === selfId;
    state.isHost = isHost; // Update game state flag

    // 1. Update Title and Status
    uiElements.matchRoomTitle.textContent = `Match Room (Host: ${matchData.hostUsername || '...'})`;
    // Set a more descriptive status message based on the match status
    let statusText = `Status: ${matchData.status}`;
    if (matchData.status === 'lobby') statusText = "Waiting for players...";
    else if (matchData.status === 'playing') statusText = "Match in progress!";
    else if (matchData.status === 'finished') statusText = "Match Finished!";
    uiElements.matchStatus.textContent = statusText;

    // 2. Update Player/Spectator Lists (using full presence data)
    updateMatchPlayerList(matchData.playerSlots || {}, matchData.hostId, presenceData || {});
    updateMatchSpectatorList(matchData.spectatorSlots || {});

    // 3. Update Song Info
    updateMatchSongInfo(matchData.songName || (matchData.songUrl ? "Song Loaded" : "No song selected"));

    // 4. Sync Settings UI & Enable/Disable for Host
    // Ensure host setting container exists before trying to manage it
    if (uiElements.matchGameSettingsContainer) {
        uiElements.matchGameSettingsContainer.style.display = isHost ? 'block' : 'none';
    }
    syncMatchSettingsUI(matchData.settings, true); // Apply settings from matchData to MP UI elements
    setSettingsEnabled(isHost && matchData.status === 'lobby', true); // Settings only editable by host in lobby

    // 5. Control Buttons Visibility & State ---
    const isInLobby = matchData.status === 'lobby';
    const isPlayer = !!matchData.playerSlots?.[selfId]; // Check if self is in player slots

    // Show controls container only if player is in the lobby
    uiElements.matchControlsContainer.style.display = (isPlayer && isInLobby) ? 'flex' : 'none';

    // Show Ready button only if player is in the lobby
    uiElements.playerReadyButton.style.display = (isPlayer && isInLobby) ? 'inline-flex' : 'none';

    // Show Start button only if HOST and player is in the lobby
    uiElements.startMatchButton.style.display = (isHost && isPlayer && isInLobby) ? 'inline-flex' : 'none';

    // Update Player Ready Button state (for self) if player in lobby
    if (isPlayer && isInLobby && uiElements.playerReadyButton) {
        const selfPresence = presenceData[selfId];
        setPlayerReadyButtonState(selfPresence?.isReady || false);
    }

    // Update Host Start Button state (checks conditions internally)
    if (isHost && isInLobby) {
        checkHostCanStart();
    } else {
        // Ensure start button is disabled if not host or not in lobby
        enableStartMatchButton(false);
    }

    // Host Upload button visibility (only host, only in lobby)
    if (uiElements.matchAudioUploadLabel) {
        uiElements.matchAudioUploadLabel.style.display = (isHost && isInLobby) ? 'inline-flex' : 'none';
    }

    // Ensure settings are enabled/disabled correctly based on potentially updated matchData
    const updatedSettingsEnabledMP = (isHost && matchData.status === 'lobby');
    setSettingsEnabled(updatedSettingsEnabledMP, true);
}

function updateMatchPlayerList(playerSlots, hostId, presenceData) {
    if (!uiElements.matchPlayersUl || !uiElements.playerCountSpan) return;
    uiElements.matchPlayersUl.innerHTML = '';
    const playerIds = Object.keys(playerSlots);
    uiElements.playerCountSpan.textContent = playerIds.length;

    // Sort players, maybe host first?
    playerIds.sort((a, b) => {
        if (a === hostId) return -1;
        if (b === hostId) return 1;
        return (playerSlots[a]?.username || '').localeCompare(playerSlots[b]?.username || '');
    });

    playerIds.forEach(pId => {
        const playerInfo = playerSlots[pId];
        if (!playerInfo) return; // Skip if player info is missing (e.g., null after leaving)
        const playerPresence = presenceData[pId]; // Get presence data for this player
        // Determine ready state from presence, default to false if no presence found (shouldn't happen in lobby)
        const isReady = playerPresence?.isReady || false;
        const isHost = pId === hostId;

        const li = document.createElement('li');
        const img = document.createElement('img');
        img.src = playerInfo.avatarUrl || 'avatar-placeholder.png';
        img.alt = 'Avatar';
        img.classList.add('avatar');

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('player-name');
        nameSpan.textContent = playerInfo.username || `User ${pId.substring(0, 4)}`;

        const statusSpan = document.createElement('span');
        statusSpan.classList.add('player-status');
        // Use presence data for ready status, playerSlots for host status
        if (isHost) {
            statusSpan.classList.add('host');
            // Show ready status for host too
            statusSpan.textContent = `Host ${isReady ? '(Ready)' : '(Not Ready)'}`;
        } else {
            statusSpan.classList.add(isReady ? 'ready' : 'not-ready');
            statusSpan.textContent = isReady ? 'Ready' : 'Not Ready';
        }

        li.appendChild(img);
        li.appendChild(nameSpan);
        li.appendChild(statusSpan);
        uiElements.matchPlayersUl.appendChild(li);
    });
}

function updateMatchSpectatorList(spectatorSlots) {
    if (!uiElements.matchSpectatorsUl || !uiElements.spectatorCountSpan) return;
    uiElements.matchSpectatorsUl.innerHTML = '';
    const spectatorIds = Object.keys(spectatorSlots);
    uiElements.spectatorCountSpan.textContent = spectatorIds.length;

    // Sort spectators alphabetically
    spectatorIds.sort((a, b) => (spectatorSlots[a]?.username || '').localeCompare(spectatorSlots[b]?.username || ''));

    spectatorIds.forEach(sId => {
        const spectatorInfo = spectatorSlots[sId];
        if (!spectatorInfo) return; // Skip if spectator info is missing

        const li = document.createElement('li');
        const img = document.createElement('img');
        img.src = spectatorInfo.avatarUrl || 'avatar-placeholder.png';
        img.alt = 'Avatar';
        img.classList.add('avatar');

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('player-name'); // Reuse class
        nameSpan.textContent = spectatorInfo.username || `User ${sId.substring(0, 4)}`;

        li.appendChild(img);
        li.appendChild(nameSpan);
        uiElements.matchSpectatorsUl.appendChild(li);
    });
}

export function updateMatchSongInfo(songName) {
    if (uiElements.matchSongName) {
        uiElements.matchSongName.textContent = songName;
        uiElements.matchSongName.style.fontStyle = songName === "No song selected" ? 'italic' : 'normal';
        uiElements.matchSongName.style.color = songName === "No song selected" ? 'var(--text-dark)' : 'var(--accent-color)';
    }
    // If song is loaded by host, potentially enable start button
    if (state.isHost) {
        checkHostCanStart();
    }
}

// Updates the MP settings UI elements based on provided settings object
function syncMatchSettingsUI(settings, isMp) {
    // Ensure isMp is true for this function's scope
    if (!isMp) return;

    const effectiveSettings = { ...defaultSettings, ...settings }; // Merge with defaults

    const prefix = 'mp-'; // Always MP prefix here
    const elements = {
        difficultySlider: document.getElementById(`${prefix}difficulty-slider`),
        bulletDensitySlider: document.getElementById(`${prefix}bullet-density-slider`),
        patternComplexitySlider: document.getElementById(`${prefix}pattern-complexity-slider`),
        startHealthSlider: document.getElementById(`${prefix}start-health-slider`),
        regenRateSlider: document.getElementById(`${prefix}regen-rate-slider`),
        patternListElement: document.getElementById(`${prefix}pattern-list`),
        difficultyValueSpan: document.getElementById(`${prefix}difficulty-value`),
        bulletDensityValueSpan: document.getElementById(`${prefix}bullet-density-value`),
        patternComplexityValueSpan: document.getElementById(`${prefix}pattern-complexity-value`),
        startHealthValueSpan: document.getElementById(`${prefix}start-health-value`),
        regenRateValueSpan: document.getElementById(`${prefix}regen-rate-value`),
    };

    // Update slider values
    if (elements.difficultySlider) elements.difficultySlider.value = effectiveSettings.baseDifficulty;
    if (elements.bulletDensitySlider) elements.bulletDensitySlider.value = effectiveSettings.bulletDensity;
    if (elements.patternComplexitySlider) elements.patternComplexitySlider.value = effectiveSettings.patternComplexity;
    if (elements.startHealthSlider) elements.startHealthSlider.value = parseInt(effectiveSettings.startHealth); // Ensure integer for range
    if (elements.regenRateSlider) elements.regenRateSlider.value = effectiveSettings.regenMultiplier;

    // Update pattern checkboxes based on the effective settings
    if (elements.patternListElement) {
        const enabledPatternNames = effectiveSettings.enabledPatterns || [];
        const checkboxes = elements.patternListElement.querySelectorAll('input[type="checkbox"]');
        checkboxes.forEach(cb => {
            const patternName = cb.dataset.patternName;
            cb.checked = enabledPatternNames.includes(patternName);
        });
        validatePatternSelection(true); // Re-validate after updating checkboxes
    }

    // Update display spans
    if (elements.difficultyValueSpan) elements.difficultyValueSpan.textContent = (effectiveSettings.baseDifficulty ?? defaultSettings.baseDifficulty).toFixed(1);
    if (elements.bulletDensityValueSpan) elements.bulletDensityValueSpan.textContent = (effectiveSettings.bulletDensity ?? defaultSettings.bulletDensity).toFixed(1);
    if (elements.patternComplexityValueSpan) elements.patternComplexityValueSpan.textContent = (effectiveSettings.patternComplexity ?? defaultSettings.patternComplexity).toFixed(1);
    if (elements.startHealthValueSpan) elements.startHealthValueSpan.textContent = (effectiveSettings.startHealth ?? defaultSettings.startHealth);
    if (elements.regenRateValueSpan) elements.regenRateValueSpan.textContent = (effectiveSettings.regenMultiplier ?? defaultSettings.regenMultiplier).toFixed(1);
}

// Checks if the host can start the match based on current match state.
// Updates the Start Match button's state and tooltip accordingly.
// @returns {boolean} - True if all conditions are met, false otherwise.
export function checkHostCanStart() {
    console.log("UI: Checking if host can start...");
    if (!state.isHost || !state.currentMatchId || !uiElements.startMatchButton || !state.room) {
        console.log("UI CheckHostStart: Preconditions failed (not host, no matchId, no button, or no room).");
        enableStartMatchButton(false, "Error: Cannot determine start conditions.");
        return false; // Indicate check failed preconditions
    }

    // Get the latest match and presence data directly from the room object
    const matchData = state.room.roomState?.matches?.[state.currentMatchId];
    const presenceData = state.room.presence; // Get full presence

    if (!matchData || !presenceData) {
        console.log("UI CheckHostStart: Failed - Missing matchData or presenceData.");
        enableStartMatchButton(false, "Waiting for match data...");
        return false;
    }

    // Condition 0: Match must be in lobby state
    if (matchData.status !== 'lobby') {
        console.log(`UI CheckHostStart: Failed - Match status is '${matchData.status}', not 'lobby'.`);
        enableStartMatchButton(false, "Match already started or finished.");
        return false;
    }

    // Condition 1: Song must be loaded (check URL in match data)
    const songReady = !!matchData.songUrl;
    if (!songReady) {
        console.log("UI CheckHostStart: Failed - No song URL in match data.");
        enableStartMatchButton(false, "Host must upload a song first");
        return false;
    }

    // Condition 2: At least one pattern selected (check patterns array in match settings)
    // Use validatePatternSelection for consistency, it now reads from roomState for MP
    const patternsValid = validatePatternSelection(true);
    if (!patternsValid) {
        console.log("UI CheckHostStart: Failed - No patterns enabled in match settings.");
        // The title is set within validatePatternSelection now
        enableStartMatchButton(false, "Host must select at least one pattern");
        return false;
    }

    // Condition 3: All players (including host) in playerSlots must be ready
    // Check against the presence data for each player listed in the match's playerSlots
    const playerSlots = matchData.playerSlots || {};
    const playerIds = Object.keys(playerSlots);
    let allReady = true;
    let playersNotReady = []; // Keep track of who isn't ready

    if (playerIds.length === 0) {
        console.log("UI CheckHostStart: Failed - No players in the match.");
        allReady = false; // Cannot start with no players
        playersNotReady.push("No players joined");
    } else {
        console.log(`UI CheckHostStart: Checking readiness for players: ${playerIds.join(', ')}`);
        for (const pId of playerIds) {
            const playerPresence = presenceData[pId];
            // Check if presence exists AND the isReady flag is true
            if (!playerPresence || !playerPresence.isReady) {
                allReady = false;
                // Try to get username for better feedback, fallback to ID
                const username = playerSlots[pId]?.username || playerPresence?.username || pId.substring(0, 4);
                playersNotReady.push(username);
                console.log(`UI CheckHostStart: Player ${username} (${pId}) is NOT ready (Presence: ${JSON.stringify(playerPresence)})`);
            } else {
                const username = playerSlots[pId]?.username || playerPresence?.username || pId.substring(0, 4);
                console.log(`UI CheckHostStart: Player ${username} (${pId}) is ready.`);
            }
        }
    }

    if (!allReady) {
        const waitingOn = playersNotReady.length > 0 ? `Waiting for: ${playersNotReady.slice(0, 3).join(', ')}${playersNotReady.length > 3 ? '...' : ''}` : "Waiting for players to be ready";
        console.log(`UI CheckHostStart: Failed - Not all players ready. ${waitingOn}`);
        enableStartMatchButton(false, waitingOn);
        return false;
    }

    // All conditions met
    console.log("UI CheckHostStart: Success! All conditions met.");
    enableStartMatchButton(true, "Start the match!");
    return true; // Indicate all checks passed
}

// Validates SP or MP pattern selection
export function validatePatternSelection(isMp) {
    const noteElement = isMp ? uiElements.mpPatternNoteElement : uiElements.patternNoteElement;
    const startButton = isMp ? uiElements.startMatchButton : uiElements.startButton;
    let enabledCount = 0;
    let isValid = false;

    if (isMp) {
        // MP: Always read directly from room state for validation
        const currentMatchSettings = state.room?.roomState?.matches?.[state.currentMatchId]?.settings;
        enabledCount = currentMatchSettings?.enabledPatterns?.length ?? 0;
    } else {
        // SP: Check global config state (updated directly by UI)
        enabledCount = getEnabledPatternNames().length;
    }

    isValid = enabledCount > 0;

    // Update note element styling (only show error to relevant user)
    if (noteElement) {
        const isHostOrSp = !isMp || state.isHost; // Warning relevant to SP user or MP Host
        const showError = isHostOrSp && !isValid;

        if (showError) {
            noteElement.style.color = 'var(--danger-color)';
            noteElement.style.fontWeight = 'bold';
            noteElement.style.textShadow = '0 0 3px var(--danger-color)';
            noteElement.textContent = "Select at least one pattern."; // Ensure message is correct
        } else {
            // Clear styles if valid OR not the relevant user to see the warning
            noteElement.removeAttribute('style');
            noteElement.textContent = "Select at least one pattern."; // Reset text content
        }
    }

    // SP Start button validation
    if (!isMp && startButton) {
        const audioReady = state.audioLoaded; // Check state flag
        const isLoading = uiElements.loadingMessage?.style.display !== 'none';
        startButton.disabled = !isValid || !audioReady || isLoading;
        if (!isValid) startButton.title = "Select at least one pattern";
        else if (!audioReady) startButton.title = "Upload an audio file";
        else startButton.title = "Start Game";
    }
    // MP Start button state is handled by checkHostCanStart() separately

    return isValid; // Return validation result
}

// Enables/disables settings controls (SP or MP container)
export function setSettingsEnabled(enabled, isMp) {
    const container = isMp ? uiElements.matchGameSettingsContainer : uiElements.gameSettingsContainer;
    if (!container) return;

    const sliders = container.querySelectorAll('input[type="range"]');
    const checkboxes = container.querySelectorAll('input[type="checkbox"]'); // Patterns
    const radios = isMp ? null : uiElements.controlSchemeRadios; // Only SP has control scheme radio for now
    const uploadInput = isMp ? uiElements.matchAudioUpload : uiElements.audioUpload;
    const uploadLabel = isMp ? uiElements.matchAudioUploadLabel : uiElements.audioUploadLabel;

    sliders?.forEach(el => el.disabled = !enabled);
    checkboxes?.forEach(el => el.disabled = !enabled);
    radios?.forEach(el => el.disabled = !enabled);

    // File upload needs special handling for label style
    if (uploadInput) uploadInput.disabled = !enabled;
    if (uploadLabel) {
        uploadLabel.style.opacity = enabled ? '1' : '0.6';
        uploadLabel.style.cursor = enabled ? 'pointer' : 'not-allowed';
        uploadLabel.style.pointerEvents = enabled ? 'auto' : 'none';
        // Add/remove disabled class for potential extra styling
        uploadLabel.classList.toggle('disabled', !enabled);
    }

    // Adjust container opacity for visual feedback
    container.style.opacity = enabled ? '1' : '0.6';
    container.style.pointerEvents = enabled ? 'auto' : 'none';

    // Also disable pattern list items visually if not enabled (MP non-host or match not in lobby)
    const patternList = isMp ? uiElements.mpPatternListElement : uiElements.patternListElement;
    if (patternList) {
        const listItems = patternList.querySelectorAll('li');
        listItems?.forEach(li => {
            const checkbox = li.querySelector('input[type="checkbox"]');
            const label = li.querySelector('label');
            // Disable list item interaction if the checkbox itself is disabled
            if (checkbox?.disabled) {
                li.style.cursor = 'default';
                li.style.pointerEvents = 'none';
                li.style.opacity = '0.7';
                if (label) label.style.cursor = 'default';
            } else {
                li.style.cursor = 'pointer';
                li.style.pointerEvents = 'auto';
                li.style.opacity = '1';
                if (label) label.style.cursor = 'pointer';
            }
        });
    }
}

function enableStartMatchButton(enabled, title = "") {
    if (uiElements.startMatchButton) {
        uiElements.startMatchButton.disabled = !enabled;
        if (title) {
            uiElements.startMatchButton.title = title;
        } else {
            // Default titles based on enabled state
            uiElements.startMatchButton.title = enabled ? "Start the match for all players" : "Cannot start yet (check song, patterns, and player readiness)";
        }
    }
}

// Populates SP or MP pattern list
export function populatePatternList(isMp) {
    const listElement = isMp ? uiElements.mpPatternListElement : uiElements.patternListElement;
    if (!listElement) return;

    listElement.innerHTML = ''; // Clear existing

    // Determine which patterns to use (default available patterns)
    // and which ones are enabled (from SP state or MP match state)
    const sourcePatternsConfig = availablePatterns; // Global config defines what *can* be enabled
    let enabledPatternNames = [];
    if (isMp) {
        // For MP, get enabled patterns from the current match state, fallback to defaults
        enabledPatternNames = state.room?.roomState?.matches?.[state.currentMatchId]?.settings?.enabledPatterns
                           || defaultSettings.enabledPatterns;
    } else {
        // For SP, get enabled patterns directly from config (updated by checkboxes)
        enabledPatternNames = getEnabledPatternNames();
    }

    sourcePatternsConfig.forEach(pattern => {
        const li = document.createElement('li');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `${isMp ? 'mp-' : ''}pattern-${pattern.name}`;
        // Initial checked state depends on the correct source
        checkbox.checked = enabledPatternNames.includes(pattern.name);
        checkbox.dataset.patternName = pattern.name;
        // Disable checkbox if MP and not host, OR if match is not in lobby state
        const matchData = isMp ? state.room?.roomState?.matches?.[state.currentMatchId] : null;
        const disableMpCheckbox = isMp && (!state.isHost || matchData?.status !== 'lobby');
        checkbox.disabled = disableMpCheckbox;

        const label = document.createElement('label');
        label.htmlFor = checkbox.id;
        label.textContent = pattern.label;
        if (disableMpCheckbox) {
            label.style.cursor = 'default'; // Indicate non-interactivity
            li.style.cursor = 'default';
            li.style.opacity = '0.7';
        } else {
             label.style.cursor = 'pointer';
             li.style.cursor = 'pointer'; // Allow clicking LI to toggle checkbox
             li.style.opacity = '1';
             li.addEventListener('click', (e) => {
                // Prevent double toggle if clicking label/checkbox directly
                if (e.target !== checkbox && e.target !== label) {
                     checkbox.checked = !checkbox.checked;
                     // Manually trigger change event
                     checkbox.dispatchEvent(new Event('change', { bubbles: true }));
                 }
             });
        }

        li.appendChild(checkbox);
        li.appendChild(label);
        listElement.appendChild(li);
    });
    validatePatternSelection(isMp); // Validate after populating
}

// ... existing code ...

// Functions to control replay UI visibility
export function showReplayControls() {
    if (uiElements.replayControlsContainer) {
        uiElements.replayControlsContainer.style.display = 'flex';
    }
    hideSpectatorIndicator();
}

export function hideReplayControls() {
    if (uiElements.replayControlsContainer) {
        uiElements.replayControlsContainer.style.display = 'none';
    }
}

// Functions for Spectator Indicator (placeholder)
export function showSpectatorIndicator() {
    console.log("Spectator Mode Active");
    // If a dedicated element exists:
    // if (uiElements.spectatorIndicator) {
    //     uiElements.spectatorIndicator.style.display = 'block';
    // }
    hideReplayControls(); // Ensure replay controls are hidden
}
export function hideSpectatorIndicator() {
    // if (uiElements.spectatorIndicator) {
    //     uiElements.spectatorIndicator.style.display = 'none';
    // }
}

export function updateHealthVisuals() {
    const { gameContainer } = uiElements;
    // Use state.maxHealth which should be updated from settings
    const maxHealth = state.maxHealth || defaultSettings.startHealth;
    const currentHealth = state.playerHealth ?? maxHealth; // Default to max if undefined

    // Use defaults from config if not found in state.settings
    const VIGNETTE_MAX_BLUR = state.settings?.VIGNETTE_MAX_BLUR ?? 60;
    const VIGNETTE_MAX_SPREAD = state.settings?.VIGNETTE_MAX_SPREAD ?? 50;
    const VIGNETTE_MAX_ALPHA = state.settings?.VIGNETTE_MAX_ALPHA ?? 0.6;

    if (!gameContainer) return;

    // Prevent division by zero if maxHealth is 0 or less
    const healthRatio = (maxHealth > 0) ? Math.max(0, Math.min(1, currentHealth / maxHealth)) : 1;

    // Use a non-linear curve (e.g., power) for a more noticeable effect at lower health
    const effectIntensity = Math.pow(1 - healthRatio, 1.5);

    // Calculate current effect values based on health ratio
    const blur = effectIntensity * VIGNETTE_MAX_BLUR;
    const spread = effectIntensity * VIGNETTE_MAX_SPREAD;
    const alpha = effectIntensity * VIGNETTE_MAX_ALPHA;

    // Apply styles using CSS variables
    gameContainer.style.setProperty('--vignette-blur', `${blur.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-alpha', alpha.toFixed(2));
}

export function updateEnvironmentVisuals(deltaTime) {
    const { gameContainer } = uiElements;
    // Use current game settings (could be from SP state or MP match state)
    const currentSettings = state.settings || defaultSettings;
    const { audioData, difficultyFactor } = state;

    if (!audioData || !gameContainer) return;

    const { smoothedIntensity, smoothedBass, smoothedLowMid, smoothedHighMid, smoothedTreble } = audioData;
    const time = performance.now();

    // --- Background Color ---
    const baseHue = currentSettings.BACKGROUND_HUE_BASE ?? 0.6;
    const hueShiftFactor = currentSettings.BACKGROUND_HUE_SHIFT_FACTOR ?? 0.1;
    const hueShift = (smoothedTreble - smoothedBass) * hueShiftFactor;

    const baseLightness = (currentSettings.BACKGROUND_LIGHTNESS_BASE ?? 0.02) + difficultyFactor * (currentSettings.BACKGROUND_LIGHTNESS_DIFFICULTY_FACTOR ?? 0.03);
    const pulseIntensity = currentSettings.BACKGROUND_LIGHTNESS_PULSE_INTENSITY ?? 0.06;
    const pulseBass = currentSettings.BACKGROUND_LIGHTNESS_PULSE_BASS ?? 0.08;
    const pulseLowMid = currentSettings.BACKGROUND_LIGHTNESS_PULSE_LOWMID ?? 0.03;
    const pulseHighMid = currentSettings.BACKGROUND_LIGHTNESS_PULSE_HIGHMID ?? 0.02;
    const speedBase = currentSettings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASE ?? 0.006;
    const speedBass = currentSettings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASS ?? 1.5;
    const speedLowMid = currentSettings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_LOWMID ?? 0.5;

    const pulseLightness = (smoothedIntensity * pulseIntensity + smoothedBass * pulseBass + smoothedLowMid * pulseLowMid + smoothedHighMid * pulseHighMid)
        * (1 + Math.sin(time * speedBase * (1 + smoothedBass * speedBass + smoothedLowMid * speedLowMid))) / 2;
    const targetLightness = Math.min(currentSettings.BACKGROUND_LIGHTNESS_MAX ?? 0.35, baseLightness + pulseLightness);

    const currentColorStr = gameContainer.style.backgroundColor;
    let currentColor;
    try {
        // Ensure the string is a valid color before passing to THREE.Color
        currentColor = new THREE.Color(currentColorStr && CSS.supports('color', currentColorStr) ? currentColorStr : '#020204');
    } catch (e) {
        // console.warn("Failed to parse background color:", currentColorStr, "Falling back to default.");
        currentColor = new THREE.Color('#020204');
    }

    const targetColor = new THREE.Color().setHSL(
        (baseHue + hueShift + 1.0) % 1.0,
        0.75, // Fixed saturation
        targetLightness
    );

    const lerpFactor = currentSettings.BACKGROUND_LERP_FACTOR ?? 10;
    currentColor.lerp(targetColor, Math.min(1, lerpFactor * deltaTime));
    gameContainer.style.backgroundColor = currentColor.getStyle();

    // --- Ambient Light ---
    if (state.ambientLight) {
        const intensityBase = currentSettings.AMBIENT_LIGHT_INTENSITY_BASE ?? 0.7;
        const intensityFactor = currentSettings.AMBIENT_LIGHT_INTENSITY_FACTOR ?? 0.5;
        const difficultyFactorLight = currentSettings.AMBIENT_LIGHT_DIFFICULTY_FACTOR ?? 0.25;
        const targetAmbientIntensity = intensityBase + smoothedIntensity * intensityFactor + difficultyFactor * difficultyFactorLight;
        const lerpFactorLight = currentSettings.AMBIENT_LIGHT_LERP_FACTOR ?? 3;

        state.ambientLight.intensity = THREE.MathUtils.lerp(state.ambientLight.intensity, targetAmbientIntensity, Math.min(1, lerpFactorLight * deltaTime));

        const trebleFactor = currentSettings.AMBIENT_LIGHT_COLOR_TREBLE_FACTOR ?? 0.6;
        const lowMidFactor = currentSettings.AMBIENT_LIGHT_COLOR_LOWMID_FACTOR ?? 0.4;
        const bassFactor = currentSettings.AMBIENT_LIGHT_COLOR_BASS_FACTOR ?? 0.3;
        const ambientTargetColor = new THREE.Color(0x404060)
            .lerp(new THREE.Color(0x554070), smoothedTreble * trebleFactor)
            .lerp(new THREE.Color(0x405560), smoothedLowMid * lowMidFactor)
            .lerp(new THREE.Color(0x604050), smoothedBass * bassFactor);

        state.ambientLight.color.lerp(ambientTargetColor, Math.min(1, lerpFactorLight * deltaTime));
    }
}

// ... existing code ...