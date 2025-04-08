// --- UI Interactions and Element Management ---
import * as THREE from 'three';
import { availablePatterns, setPatternEnabled, getEnabledPatternNames, defaultSettings } from './config.js';
import { setupAudioContext as initializeAudio, closeAudioContext } from './audio.js';
import { state } from './state.js';
import { startSinglePlayerGame, stopGame, resetGameState, startReplay, loadAudio, applyDamage } from './game.js';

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
        overlayMessageSP: document.getElementById('single-player-overlay')?.querySelector('.status-message'), 

        // Buttons
        singlePlayerButton: document.getElementById('single-player-button'),
        multiplayerButton: document.getElementById('multiplayer-button'),
        backToModeSelectSP: document.getElementById('back-to-mode-select-sp'),
        backToModeSelectMP: document.getElementById('back-to-mode-select-mp'),
        backToLobby: document.getElementById('back-to-lobby'),
        createMatchButton: document.getElementById('create-match-button'),
        startButton: document.getElementById('start-button'), 
        replayButton: document.getElementById('replay-button'), 
        exitReplayButton: document.getElementById('exit-replay-button'),
        playerReadyButton: document.getElementById('player-ready-button'), 
        startMatchButton: document.getElementById('start-match-button'), 

        // Audio Elements
        audioUpload: document.getElementById('audio-upload'), 
        audioUploadLabel: document.querySelector('label[for="audio-upload"]'), 
        loadingMessage: document.getElementById('loading-message'), 
        audioPlayer: document.getElementById('audio-player'),
        matchAudioUpload: document.getElementById('match-audio-upload'), 
        matchAudioUploadLabel: document.querySelector('label[for="match-audio-upload"]'), 
        matchLoadingMessage: document.getElementById('match-loading-message'), 

        // Game Elements
        canvas: document.getElementById('game-canvas'),
        gameContainer: document.getElementById('game-container'),
        statsDisplay: document.getElementById('stats'), 
        timeSurvivedDisplay: document.getElementById('time-survived'),
        intensityDisplay: document.getElementById('intensity'),
        playerHealthDisplay: document.getElementById('player-health'),
        replayControlsContainer: document.getElementById('replay-controls'),
        multiplayerAvatarsContainer: document.getElementById('multiplayer-avatars'), 
        spectatorIndicator: document.getElementById('spectator-indicator'), 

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
        matchControlsContainer: document.getElementById('match-controls'), 
        matchPlayersUl: document.getElementById('match-players-ul'),
        matchSpectatorsUl: document.getElementById('match-spectators-ul'),
        playerCountSpan: document.getElementById('player-count'),
        spectatorCountSpan: document.getElementById('spectator-count'),
        matchSongInfo: document.getElementById('match-song-info'),
        matchSongName: document.getElementById('match-song-name'),
        matchGameSettingsContainer: document.getElementById('match-game-settings'), 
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
    if (!uiElements.canvas || !uiElements.modeSelectOverlay || !uiElements.gameContainer) {
        console.error("Essential UI elements (canvas, modeSelectOverlay, gameContainer) not found! Check HTML IDs.");
    }
}

// --- Helper Function: Check Host Start Conditions ---
function checkHostCanStart() {
    if (!uiElements.startMatchButton) return;

    let canStart = false;
    let reason = "Cannot start match yet."; 

    if (state.isHost && state.currentMatchId && state.room) {
        const matchData = state.room.roomState?.matches?.[state.currentMatchId];

        if (matchData && matchData.status === 'lobby') {
            const songSelected = !!matchData.songUrl;
            const patternsSelected = matchData.settings?.enabledPatterns?.length > 0;
            const presence = state.room.presence || {};
            const playerSlots = matchData.playerSlots || {};
            let allOthersReady = true;
            for (const pId in playerSlots) {
                if (pId !== state.room.clientId) { 
                    if (!presence[pId]?.isReady) {
                        allOthersReady = false;
                        break;
                    }
                }
            }

            if (songSelected && patternsSelected && allOthersReady) {
                canStart = true;
                reason = "Start the match!";
            } else if (!songSelected) {
                reason = "Upload a song first.";
            } else if (!patternsSelected) {
                reason = "Select at least one bullet pattern.";
            } else if (!allOthersReady) {
                reason = "Waiting for all players to be ready.";
            }
        } else if (!matchData) {
            reason = "Match data not found.";
        } else if (matchData.status !== 'lobby') {
            reason = "Match is not in the lobby state.";
        }
    } else {
        reason = "Only the host can start the match.";
    }

    enableStartMatchButton(canStart, reason);
}

// --- Pattern List Population ---
function populatePatternList(isMp) {
    const listElement = isMp ? uiElements.mpPatternListElement : uiElements.patternListElement;
    const currentSettings = isMp ? (state.settings || defaultSettings) : (state.settings || defaultSettings); 
    const enabledPatternNames = Array.isArray(currentSettings?.enabledPatterns) ? currentSettings.enabledPatterns : (defaultSettings.enabledPatterns || []);

    if (!listElement) return;
    listElement.innerHTML = ''; 

    availablePatterns.forEach(pattern => {
        const li = document.createElement('li');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `${isMp ? 'mp-' : ''}pattern-${pattern.name}`;
        checkbox.dataset.patternName = pattern.name; 
        checkbox.checked = enabledPatternNames.includes(pattern.name);
        checkbox.disabled = isMp && !state.isHost && state.room?.roomState?.matches?.[state.currentMatchId]?.status === 'lobby';

        const label = document.createElement('label');
        label.htmlFor = checkbox.id;
        label.textContent = pattern.label || pattern.name; 
        if (checkbox.disabled) {
            label.style.opacity = '0.6';
            label.style.cursor = 'default';
        }

        li.appendChild(checkbox);
        li.appendChild(label);
        listElement.appendChild(li);
    });

    updatePatternValidationUI(isMp);
}

// --- Pattern Selection Validation ---
function updatePatternValidationUI(isMp) {
    const listElement = isMp ? uiElements.mpPatternListElement : uiElements.patternListElement;
    const noteElement = isMp ? uiElements.mpPatternNoteElement : uiElements.patternNoteElement;
    const startButton = isMp ? uiElements.startMatchButton : uiElements.startButton;

    if (!listElement || !noteElement) return;

    const checkedBoxes = listElement.querySelectorAll('input[type="checkbox"]:checked');
    const isValid = checkedBoxes.length > 0;

    if (isValid) {
        noteElement.textContent = `Selected ${checkedBoxes.length} pattern${checkedBoxes.length > 1 ? 's' : ''}.`;
        noteElement.style.color = 'var(--text-dark)';
        noteElement.style.fontWeight = 'normal';
        noteElement.style.textShadow = 'none';
    } else {
        noteElement.textContent = 'Select at least one pattern.';
        noteElement.style.color = 'rgb(255, 102, 102)'; 
        noteElement.style.fontWeight = 'bold';
        noteElement.style.textShadow = '0 0 5px var(--danger-color)';
    }

    if (!isMp && uiElements.startButton) {
         uiElements.startButton.disabled = !isValid || !state.audioLoaded;
         if (!isValid) {
             uiElements.startButton.title = "Select at least one pattern to start.";
         } else if (!state.audioLoaded) {
             uiElements.startButton.title = "Upload an audio file to start.";
         } else {
             uiElements.startButton.title = "Start the game.";
         }
    } else if (isMp && uiElements.startMatchButton) {
         checkHostCanStart(); 
    }
}

export function setupUIEventListeners() {
    if (!Object.keys(uiElements).length || !uiElements.canvas) { 
        console.error("UI Elements not cached or essential elements missing. Call cacheUIElements() first.");
        return;
    }

    uiElements.singlePlayerButton?.addEventListener('click', () => showOverlay('single-player'));
    uiElements.multiplayerButton?.addEventListener('click', () => {
        showOverlay('multiplayer-lobby');
        window.dispatchEvent(new CustomEvent('ui-connect-multiplayer'));
    });
    uiElements.backToModeSelectSP?.addEventListener('click', () => {
        stopGame("Back to Mode Select"); 
        showOverlay('mode-select');
    });
    uiElements.backToModeSelectMP?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('ui-disconnect-multiplayer'));
        showOverlay('mode-select');
    });

    uiElements.audioUpload?.addEventListener('change', handleAudioUpload);
    uiElements.startButton?.addEventListener('click', handleStartSinglePlayer); 
    uiElements.replayButton?.addEventListener('click', handleStartReplay); 
    uiElements.controlSchemeRadios?.forEach(radio => {
        radio.addEventListener('change', handleControlSchemeChange);
    });
    uiElements.difficultySlider?.addEventListener('input', (e) => handleSettingChange(e, false)); 
    uiElements.bulletDensitySlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.patternComplexitySlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.startHealthSlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.regenRateSlider?.addEventListener('input', (e) => handleSettingChange(e, false));
    uiElements.patternListElement?.addEventListener('change', (e) => handlePatternSelectionChange(e, false));

    uiElements.createMatchButton?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('ui-create-match'));
    });

    uiElements.backToLobby?.addEventListener('click', () => {
        stopGame("Back to Lobby"); 
        window.dispatchEvent(new CustomEvent('ui-leave-match'));
    });
    uiElements.matchAudioUpload?.addEventListener('change', handleMatchAudioUpload);
    uiElements.playerReadyButton?.addEventListener('click', handlePlayerReadyToggle);
    uiElements.startMatchButton?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('ui-start-match'));
    });
    uiElements.mpDifficultySlider?.addEventListener('input', (e) => handleSettingChange(e, true)); 
    uiElements.mpBulletDensitySlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpPatternComplexitySlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpStartHealthSlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpRegenRateSlider?.addEventListener('input', (e) => handleSettingChange(e, true));
    uiElements.mpPatternListElement?.addEventListener('change', (e) => handlePatternSelectionChange(e, true));

    uiElements.exitReplayButton?.addEventListener('click', () => {
        console.log("Exit Replay button clicked");
        stopGame("Replay Exited"); 
    });

    populatePatternList(false); 
    populatePatternList(true); 
    syncMatchSettingsUI(defaultSettings, false); 
    syncMatchSettingsUI(defaultSettings, true); 
    updatePatternValidationUI(false); 
    updatePatternValidationUI(true); 
    hideReplayControls(); 
}

// --- Event Handlers ---

function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        const objectURL = URL.createObjectURL(file);
        loadAudio(objectURL, false); 
        if (state.currentSongUrl && state.currentSongUrl.startsWith('blob:')) {
            if (state.currentSongUrl !== objectURL) {
                URL.revokeObjectURL(state.currentSongUrl);
            }
        }

    } else {
        if (state.currentSongUrl && state.currentSongUrl.startsWith('blob:')) {
            URL.revokeObjectURL(state.currentSongUrl);
        }
        loadAudio(null, false); 
        updateOverlayStatus("Upload an audio file and press Start!");
    }
}

function handleMatchAudioUpload(event) {
    const file = event.target.files[0];
    if (file && state.isHost) {
        setMatchLoadingMessage(true, "Uploading...");
        enableStartMatchButton(false, "Uploading song...");

        websim.upload(file).then(url => {
            console.log("Song uploaded successfully:", url);
            setMatchLoadingMessage(false);
            window.dispatchEvent(new CustomEvent('ui-song-uploaded', { detail: { url: url, name: file.name } }));
            updateMatchSongInfo(file.name);
            checkHostCanStart(); 

        }).catch(error => {
            console.error('Error uploading file:', error);
            alert(`Error uploading song: ${error.message || error}`);
            setMatchLoadingMessage(false);
            checkHostCanStart(); 
        });
    }
}

function handleStartSinglePlayer() {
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
    }
}

function handleStartReplay() {
    if (state.audioContext && state.audioContext.state === 'suspended') {
        state.audioContext.resume().then(() => {
            console.log("AudioContext resumed for Replay.");
            startReplay();
        }).catch(e => {
            console.error("Error resuming AudioContext for Replay:", e);
            alert("Could not resume audio for replay. Please interact with the page (e.g., click) and try again.");
        });
    } else {
        startReplay();
    }
}

function handleControlSchemeChange(event) {
    if (!state.isMultiplayer || state.isHost) { 
        state.settings.controlScheme = event.target.value;
        console.log("Control Scheme changed to:", state.settings.controlScheme);
        if (state.settings.controlScheme !== 'wasd') {
            Object.keys(state.keys).forEach(key => state.keys[key] = false);
        }
        console.log("Local state.settings updated:", state.settings);
        if (state.isHost && state.currentMatchId) {
            window.dispatchEvent(new CustomEvent('ui-setting-changed', {
                detail: { setting: 'controlScheme', value: state.settings.controlScheme }
            }));
        }
    }
}

function handleSettingChange(event, isMp) {
    const { id, value, type } = event.target;
    const parsedValue = type === 'range' ? parseFloat(value) : value;
    const settingId = isMp ? id.substring(3) : id; 
    let settingKey = '';

    switch (settingId) {
        case 'difficulty-slider': settingKey = 'baseDifficulty'; break;
        case 'bullet-density-slider': settingKey = 'bulletDensity'; break;
        case 'pattern-complexity-slider': settingKey = 'patternComplexity'; break;
        case 'start-health-slider': settingKey = 'startHealth'; break;
        case 'regen-rate-slider': settingKey = 'regenMultiplier'; break;
        default:
            console.warn(`Unknown setting ID derived: ${settingId} from element ${id}`);
            return; 
    }

    const finalValue = (settingKey === 'startHealth') ? parseInt(value) : parsedValue;

    if (!isMp || state.isHost) {
        state.settings[settingKey] = finalValue;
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

    const valueSpan = document.getElementById(`${id.replace('-slider', '-value')}`);
    if (valueSpan) {
        valueSpan.textContent = (settingKey === 'startHealth') ? finalValue : finalValue.toFixed(1);
    } else {
        console.warn(`Could not find value span for slider: ${id}`);
    }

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
            setPatternEnabled(patternName, isEnabled);
            state.settings.enabledPatterns = getEnabledPatternNames();
            console.log("SP patterns updated:", state.settings.enabledPatterns);
        }

        updatePatternValidationUI(isMp);

        if (isMp && state.isHost && state.currentMatchId) {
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
            checkHostCanStart(); 
        }
    }
}

function handlePlayerReadyToggle() {
    if (!state.room || !state.currentMatchId) return; 

    const currentPresence = state.room.presence[state.room.clientId];
    const currentlyReady = currentPresence?.isReady || false;
    const newReadyState = !currentlyReady;

    setPlayerReadyButtonState(newReadyState);

    window.dispatchEvent(new CustomEvent('ui-set-ready', {
        detail: { isReady: newReadyState }
    }));
}

// --- UI Update Functions ---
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

    if (uiElements.gameContainer) uiElements.gameContainer.style.display = 'none';

    if (message && targetOverlayElement) {
        const statusElement = targetOverlayElement.querySelector('.status-message');
        if (statusElement) {
            statusElement.textContent = message;
        } else if (overlayId === 'single-player' && uiElements.overlayMessageSP) {
            uiElements.overlayMessageSP.textContent = message;
        }
    }

    if (overlayId === 'single-player' && uiElements.replayButton) {
        uiElements.replayButton.style.display = (showReplay && state.replayData && state.replayData.length > 0) ? 'inline-flex' : 'none';
    } else if (uiElements.replayButton) {
        uiElements.replayButton.style.display = 'none'; 
    }

    const settingsEnabledSP = (overlayId === 'single-player');
    setSettingsEnabled(settingsEnabledSP, false); 

    const matchData = state.room?.roomState?.matches?.[state.currentMatchId];
    const settingsEnabledMP = (overlayId === 'match-room' && state.isHost && matchData?.status === 'lobby');
    setSettingsEnabled(settingsEnabledMP, true); 

    hideReplayControls();
    hideSpectatorIndicator();
    if (overlayId === 'multiplayer-lobby') {
    }
    if (overlayId === 'single-player') {
        syncMatchSettingsUI(state.settings || defaultSettings, false); 
        updatePatternValidationUI(false); 
    }
    if (overlayId === 'match-room') {
        if (matchData) {
            updateMatchRoomView(matchData, state.room?.presence || {}, state.room?.clientId || null);
        } else {
            updateMatchSongInfo("No song selected");
            updateMatchPlayerList({}, null, {}); 
            updateMatchSpectatorList({});
            setMatchLoadingMessage(false);
            setPlayerReadyButtonState(false); 
            enableStartMatchButton(false, "Waiting for players/song...");
            syncMatchSettingsUI(defaultSettings, true);
        }
        updatePatternValidationUI(true);
    }
}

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

export function showGameContainer() {
    hideAllOverlays();
    if (uiElements.gameContainer) uiElements.gameContainer.style.display = 'block';
    setSettingsEnabled(false, false); 
    setSettingsEnabled(false, true); 
}

export function updateOverlayStatus(message) {
    if (uiElements.overlayMessageSP) {
        uiElements.overlayMessageSP.textContent = message;
    }
}

export function setLoadingMessage(visible, message = "Loading Audio...") {
    if (uiElements.loadingMessage) {
        uiElements.loadingMessage.style.display = visible ? 'inline-flex' : 'none';
        if (visible) {
            uiElements.loadingMessage.childNodes[1].nodeValue = ` ${message}`; 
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
        uiElements起Button.title = reason || (enabled ? "Start the game" : "Cannot start yet");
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
        ...(document.getElementById(`${prefix}pattern-list`)?.querySelectorAll('input[type="checkbox"]') || []),
    ];

    if (!isMp && uiElements.controlSchemeRadios) {
        elements.push(...uiElements.controlSchemeRadios);
    }

    elements.forEach(el => {
        if (el) el.disabled = !enabled;
    });

    const settingsContainer = isMp ? uiElements.matchGameSettingsContainer : uiElements.gameSettingsContainer;
    const labels = settingsContainer?.querySelectorAll('label');
    labels?.forEach(label => {
        const controlId = label.htmlFor;
        const control = document.getElementById(controlId);
        if (control && control.disabled) {
            label.style.opacity = '0.6';
            label.style.cursor = 'default';
        } else {
            label.style.opacity = '1';
            label.style.cursor = 'pointer'; 
        }
    });

    if (!isMp && uiElements.audioUploadLabel) {
        uiElements.audioUploadLabel.style.opacity = '1';
        uiElements.audioUploadLabel.style.cursor = 'pointer';
    }
    if (isMp && uiElements.matchAudioUploadLabel) {
        const canUpload = enabled && state.isHost;
        uiElements.matchAudioUploadLabel.style.opacity = canUpload ? '1' : '0.6';
        uiElements.matchAudioUploadLabel.style.cursor = canUpload ? 'pointer' : 'not-allowed';
        if (uiElements.matchAudioUpload) {
            uiElements.matchAudioUpload.disabled = !canUpload;
        }
        uiElements.matchAudioUploadLabel.style.display = state.isHost ? 'inline-flex' : 'none';
    }
}

// --- Multiplayer UI Update Functions ---
export function updateConnectionStatus(status, isError = false) {
    if (uiElements.connectionStatus) {
        uiElements.connectionStatus.textContent = status;
        uiElements.connectionStatus.className = 'status-message'; 
        if (isError) {
            uiElements.connectionStatus.classList.add('error');
        } else if (status.toLowerCase().includes('connected')) {
            uiElements.connectionStatus.classList.add('connected');
        }
    }
    if (uiElements.createMatchButton) {
        uiElements.createMatchButton.disabled = !status.toLowerCase().includes('connected');
    }
}

export function updateLobbyPlayerList(peers, selfId) {
    if (!uiElements.lobbyPlayersUl) return;
    uiElements.lobbyPlayersUl.innerHTML = ''; 
    const sortedPeers = Object.values(peers || {}).sort((a, b) => a.username.localeCompare(b.username));

    sortedPeers.forEach(peer => {
        const li = document.createElement('li');

        const img = document.createElement('img');
        img.src = peer.avatarUrl || 'avatar-placeholder.png'; 
        img.alt = 'Avatar';
        img.classList.add('avatar');

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('username');
        nameSpan.textContent = peer.username || `User ${peer.id.substring(0,4)}`;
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
    uiElements.lobbyMatchesUl.innerHTML = ''; 
    const sortedMatches = Object.values(matches || {}).sort((a, b) => b.creationTime - a.creationTime); 

    if (sortedMatches.length === 0) {
        uiElements.noMatchesLi.style.display = 'flex'; 
    } else {
        uiElements.noMatchesLi.style.display = 'none'; 
        sortedMatches.forEach(match => {
            const li = document.createElement('li');
            li.classList.add('match-item');
            li.dataset.matchId = match.id;

            const infoDiv = document.createElement('div');
            infoDiv.classList.add('match-info');

            const hostSpan = document.createElement('span');
            hostSpan.classList.add('match-host');
            hostSpan.textContent = `${match.hostUsername || 'Unknown Host'}'s Match`;

            const players = Object.keys(match.playerSlots || {}).length;
            const spectators = Object.keys(match.spectatorSlots || {}).length;
            const countSpan = document.createElement('span');
            countSpan.classList.add('match-player-count');
            countSpan.textContent = `Players: ${players}, Specs: ${spectators}`;

            const statusSpan = document.createElement('span');
            statusSpan.classList.add('match-status');
            statusSpan.textContent = `Status: ${match.status || 'Unknown'}`;
            statusSpan.classList.add(match.status); 

            infoDiv.appendChild(hostSpan);
            infoDiv.appendChild(countSpan);
            infoDiv.appendChild(statusSpan);

            const actionsDiv = document.createElement('div');
            actionsDiv.classList.add('match-actions');

            if (match.status === 'lobby') {
                 const alreadyInMatch = match.playerSlots?.[selfId] || match.spectatorSlots?.[selfId];

                 if (!alreadyInMatch) {
                    const joinButton = document.createElement('button');
                    joinButton.textContent = 'Join';
                    joinButton.classList.add('button', 'secondary-action');
                    joinButton.addEventListener('click', (e) => {
                        e.stopPropagation(); 
                        window.dispatchEvent(new CustomEvent('ui-join-match', { detail: { matchId: match.id } }));
                    });
                    actionsDiv.appendChild(joinButton);
                }
            }

             if (match.status === 'playing' || match.status === 'lobby') {
                 const alreadyInMatch = match.playerSlots?.[selfId] || match.spectatorSlots?.[selfId];
                 if (!alreadyInMatch) {
                    const spectateButton = document.createElement('button');
                    spectateButton.textContent = 'Spectate';
                    spectateButton.classList.add('button', 'secondary-action'); 
                    spectateButton.style.borderColor = 'var(--warning-color)'; 
                    spectateButton.style.color = 'var(--warning-color)';
                    spectateButton.addEventListener('click', (e) => {
                        e.stopPropagation();
                        window.dispatchEvent(new CustomEvent('ui-spectate-match', { detail: { matchId: match.id } }));
                    });
                    actionsDiv.appendChild(spectateButton);
                 }
             }


            li.appendChild(infoDiv);
            li.appendChild(actionsDiv);
            uiElements.lobbyMatchesUl.appendChild(li);
        });
    }
}

// --- Specific UI Update Helpers ---
function updateMatchRoomView(matchData, presenceData, selfId) {
    if (!matchData || !uiElements.matchRoomOverlay || uiElements.matchRoomOverlay.style.display === 'none') return; 

    const isHost = matchData.hostId === selfId;
    const isPlayer = !!matchData.playerSlots?.[selfId];
    const isSpectator = !!matchData.spectatorSlots?.[selfId];
    const isInLobby = matchData.status === 'lobby';
    const isPlaying = matchData.status === 'playing';
    const isFinished = matchData.status === 'finished';

    state.isHost = isHost; 

    if (uiElements.matchRoomTitle) uiElements.matchRoomTitle.textContent = `Match: ${matchData.hostUsername}'s Game`;
    if (uiElements.matchStatus) {
        let statusText = `Status: ${matchData.status.toUpperCase()}`;
        if (isPlaying && matchData.seed) statusText += ` (Seed: ${matchData.seed})`;
        if (isFinished) statusText += " - Match Over";
        uiElements.matchStatus.textContent = statusText;
    }

    updateMatchPlayerList(matchData.playerSlots || {}, matchData.hostId, presenceData);
    updateMatchSpectatorList(matchData.spectatorSlots || {});

    updateMatchSongInfo(matchData.songName);

    const hostOnlyElements = document.querySelectorAll('#match-room-overlay .host-only');
    hostOnlyElements.forEach(el => el.style.display = isHost ? '' : 'none'); 

    const nonHostOnlyElements = document.querySelectorAll('#match-room-overlay .non-host-only');
    nonHostOnlyElements.forEach(el => el.style.display = !isHost && isPlayer ? '' : 'none'); 

    uiElements.matchControlsContainer.style.display = (isPlayer && isInLobby) ? 'flex' : 'none';

    if (!isHost && isPlayer && uiElements.playerReadyButton) {
        const myPresence = presenceData[selfId];
        setPlayerReadyButtonState(myPresence?.isReady || false);
        uiElements.playerReadyButton.disabled = !isInLobby; 
    }

    if (isHost && uiElements.startMatchButton) {
         uiElements.startMatchButton.style.display = isInLobby ? 'inline-flex' : 'none'; 
         checkHostCanStart(); 
    }

    syncMatchSettingsUI(matchData.settings, true); 

    setSettingsEnabled(isHost && isInLobby, true); 

    if (uiElements.matchAudioUploadLabel && uiElements.matchAudioUpload) {
        const canUpload = isHost && isInLobby;
        uiElements.matchAudioUploadLabel.style.display = canUpload ? 'inline-flex' : 'none';
        uiElements.matchAudioUpload.disabled = !canUpload;
    }

}

function updateMatchPlayerList(playerSlots, hostId, presenceData) {
    if (!uiElements.matchPlayersUl) return;
    uiElements.matchPlayersUl.innerHTML = '';
    let playerCount = 0;
    const sortedPlayers = Object.entries(playerSlots || {}).sort(([, a], [, b]) => a.username.localeCompare(b.username));

    sortedPlayers.forEach(([clientId, playerInfo]) => {
        playerCount++;
        const li = document.createElement('li');

        const img = document.createElement('img');
        img.src = playerInfo.avatarUrl || 'avatar-placeholder.png';
        img.alt = 'Avatar';
        img.classList.add('avatar');

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('player-name');
        nameSpan.textContent = playerInfo.username || `User ${clientId.substring(0,4)}`;

        const statusSpan = document.createElement('span');
        statusSpan.classList.add('player-status');

        if (clientId === hostId) {
            statusSpan.classList.add('host');
            statusSpan.textContent = "Ready"; 
            statusSpan.classList.add('ready');
        } else {
            const isReady = presenceData[clientId]?.isReady || false;
            statusSpan.textContent = isReady ? "Ready" : "Not Ready";
            statusSpan.classList.add(isReady ? 'ready' : 'not-ready');
        }

        li.appendChild(img);
        li.appendChild(nameSpan);
        li.appendChild(statusSpan);
        uiElements.matchPlayersUl.appendChild(li);
    });

    if (uiElements.playerCountSpan) uiElements.playerCountSpan.textContent = playerCount;
}

function updateMatchSpectatorList(spectatorSlots) {
    if (!uiElements.matchSpectatorsUl) return;
    uiElements.matchSpectatorsUl.innerHTML = '';
    let spectatorCount = 0;
    const sortedSpectators = Object.entries(spectatorSlots || {}).sort(([, a], [, b]) => a.username.localeCompare(b.username));

    sortedSpectators.forEach(([clientId, specInfo]) => {
        spectatorCount++;
        const li = document.createElement('li');

        const img = document.createElement('img');
        img.src = specInfo.avatarUrl || 'avatar-placeholder.png';
        img.alt = 'Avatar';
        img.classList.add('avatar');
        img.style.borderColor = 'var(--text-dark)'; 

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('player-name'); 
        nameSpan.textContent = specInfo.username || `User ${clientId.substring(0,4)}`;
        nameSpan.style.color = 'var(--text-medium)'; 

        li.appendChild(img);
        li.appendChild(nameSpan);
        uiElements.matchSpectatorsUl.appendChild(li);
    });

    if (uiElements.spectatorCountSpan) uiElements.spectatorCountSpan.textContent = spectatorCount;
}

function updateMatchSongInfo(songName) {
    if (!uiElements.matchSongName) return;
    if (songName) {
        uiElements.matchSongName.textContent = songName;
        uiElements.matchSongName.style.fontStyle = 'normal';
        uiElements.matchSongName.style.color = 'var(--accent-color)';
    } else {
        uiElements.matchSongName.textContent = "No song selected";
        uiElements.matchSongName.style.fontStyle = 'italic';
        uiElements.matchSongName.style.color = 'var(--text-medium)';
    }
}

function setPlayerReadyButtonState(isReady) {
    if (!uiElements.playerReadyButton) return;

    if (isReady) {
        uiElements.playerReadyButton.textContent = 'Ready';
        uiElements.playerReadyButton.classList.remove('not-ready');
        uiElements.playerReadyButton.classList.add('ready');
    } else {
        uiElements.playerReadyButton.textContent = 'Set Ready';
        uiElements.playerReadyButton.classList.remove('ready');
        uiElements.playerReadyButton.classList.add('not-ready');
    }
}

// --- Show/Hide Replay Controls and Spectator Indicator ---
export function showReplayControls() {
    if (uiElements.replayControlsContainer) uiElements.replayControlsContainer.style.display = 'flex';
    hideSpectatorIndicator(); 
}
export function hideReplayControls() {
    if (uiElements.replayControlsContainer) uiElements.replayControlsContainer.style.display = 'none';
}

export function showSpectatorIndicator() {
    if (uiElements.spectatorIndicator) uiElements.spectatorIndicator.style.display = 'block';
    hideReplayControls(); 
}
export function hideSpectatorIndicator() {
    if (uiElements.spectatorIndicator) uiElements.spectatorIndicator.style.display = 'none';
}

// --- Initialization ---