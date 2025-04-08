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
        spectatorIndicator: document.getElementById('spectator-indicator'), // Added for spectator mode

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
    // Avoid directly modifying state.settings if non-host MP trying to change UI
     if (!isMp || state.isHost) {
         // Only update local state if SP or Host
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
          console.log(`Local state.settings.${settingKey} updated to: ${finalValue}`);
     } else {
         console.log(`Non-host MP UI change ignored for local state.settings.${settingKey}`);
     }


    // Update the specific span related to this slider
    const valueSpan = document.getElementById(`${id.replace('-slider', '-value')}`);
    if (valueSpan) {
        valueSpan.textContent = (settingKey === 'startHealth' || settingKey === 'startHealth') ? finalValue : finalValue.toFixed(1);
    } else {
        console.warn(`Could not find value span for slider: ${id}`);
    }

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
        }

        // Re-validate UI after change
        updatePatternValidationUI(isMp);

        // If MP and host, notify lobby.js about the change in enabled patterns
        if (isMp && state.isHost && state.currentMatchId) {
            // Construct the *new* complete list of enabled pattern names from the UI checkboxes
            const enabledNames = [];
            const checkboxes = uiElements.mpPatternListElement.querySelectorAll('input[type="checkbox"]');
            checkboxes.forEach(cb => {
                if (cb.checked) {
                    enabledNames.push(cb.dataset.patternName);
                }
            });

            console.log("Host changed enabled patterns to:", enabledNames);
            window.dispatchEvent(new CustomEvent('ui-setting-changed', {
                detail: { setting: 'enabledPatterns', value: enabledNames }
            }));
            // Note: checkHostCanStart will be called again when roomState updates triggers handleMatchUpdate->syncMatchSettingsUI->updatePatternValidationUI
        }
    }
}

// Multiplayer: Toggle ready state
function handlePlayerReadyToggle() {
    if (!state.room || !state.currentMatchId) return; // Must be in a match

    // Determine the *new* ready state we want to set
    const currentPresence = state.room.presence[state.room.clientId];
    const currentlyReady = currentPresence?.isReady || false;
    const newReadyState = !currentlyReady;

    // Update the button appearance immediately for responsiveness
    setPlayerReadyButtonState(newReadyState);

    // Send the update event to lobby.js
    window.dispatchEvent(new CustomEvent('ui-set-ready', {
        detail: { isReady: newReadyState }
    }));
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
        // updateConnectionStatus("Connecting..."); // Reset status - Don't reset if already connected
    }
    if (overlayId === 'single-player') {
        // Reset SP audio upload state if needed
        // uiElements.audioUpload.value = null; // Maybe don't clear automatically
        // Update SP settings display
        syncMatchSettingsUI(state.settings || defaultSettings, false); // Sync with local/default settings
        updatePatternValidationUI(false); // Update SP pattern validation UI
    }
    if (overlayId === 'match-room') {
        // Reset match room UI elements to default state before populating (if matchData exists)
        if (matchData) {
            updateMatchRoomView(matchData, state.room?.presence || {}, state.room?.clientId || null);
        } else {
            // If no match data (e.g., error case), show defaults
            updateMatchSongInfo("No song selected");
            updateMatchPlayerList({}, null, {}); // Clear lists
            updateMatchSpectatorList({});
            setMatchLoadingMessage(false);
            // Reset button states
            setPlayerReadyButtonState(false); // Reset to 'Not Ready'
            enableStartMatchButton(false, "Waiting for players/song...");
            // Sync settings display with defaults
            syncMatchSettingsUI(defaultSettings, true);
        }
        // Update MP pattern validation UI after syncing settings
        updatePatternValidationUI(true);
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

// --- Enable/Disable Controls ---
export function enableStartButton(enabled, reason = null) {
    if (uiElements.startButton) {
        uiElements.startButton.disabled = !enabled;
        uiElements.startButton.title = reason || (enabled ? "Start the game" : "Cannot start yet");
    }
}

export function enableStartMatchButton(enabled, reason = null) {
    if (uiElements.startMatchButton) {
        uiElements.startMatchButton.disabled = !enabled;
         uiElements.startMatchButton.title = reason || (enabled ? "Start the match" : "Cannot start match yet");
    }
}

export function setSettingsEnabled(enabled, isMp) {
    const prefix = isMp ? 'mp-' : '';
    const elements = [
        document.getElementById(`${prefix}difficulty-slider`),
        document.getElementById(`${prefix}bullet-density-slider`),
        document.getElementById(`${prefix}pattern-complexity-slider`),
        document.getElementById(`${prefix}start-health-slider`),
        document.getElementById(`${prefix}regen-rate-slider`),
        // Add pattern list checkboxes
        ...(document.getElementById(`${prefix}pattern-list`)?.querySelectorAll('input[type="checkbox"]') || []),
    ];

    // Add radio buttons only for SP
    if (!isMp && uiElements.controlSchemeRadios) {
        elements.push(...uiElements.controlSchemeRadios);
    }

    elements.forEach(el => {
        if (el) el.disabled = !enabled;
    });

    // Handle labels associated with disabled controls
    const labels = document.querySelectorAll(`#${isMp ? 'match-game-settings' : 'game-settings'} label`);
    labels.forEach(label => {
        const controlId = label.htmlFor;
        const control = document.getElementById(controlId);
        if (control && control.disabled) {
            label.style.opacity = '0.6';
            label.style.cursor = 'default';
        } else {
            label.style.opacity = '1';
            label.style.cursor = 'pointer'; // Or 'default' if not meant to be clicked
        }
    });

     // Special handling for SP audio upload label appearance
     if (!isMp && uiElements.audioUploadLabel) {
         uiElements.audioUploadLabel.style.opacity = enabled ? '1' : '0.6';
         uiElements.audioUploadLabel.style.cursor = enabled ? 'pointer' : 'not-allowed';
     }
      // Special handling for MP audio upload label appearance
      if (isMp && uiElements.matchAudioUploadLabel) {
         // Enable MP upload only if HOST and settings are enabled (i.e., in lobby)
         const canUpload = enabled && state.isHost;
         uiElements.matchAudioUploadLabel.style.opacity = canUpload ? '1' : '0.6';
         uiElements.matchAudioUploadLabel.style.cursor = canUpload ? 'pointer' : 'not-allowed';
         // Link disabled state to underlying input for better accessibility/logic
         if (uiElements.matchAudioUpload) {
             uiElements.matchAudioUpload.disabled = !canUpload;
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

        li.appendChild(img);
        li.appendChild(nameSpan);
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

// ... (Implement missing functions)