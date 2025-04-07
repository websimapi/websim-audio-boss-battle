// --- UI Management ---
import { state, startSinglePlayerGame, stopGame, loadAudio, startReplay } from './game.js';
import { defaultSettings, availablePatterns, setPatternEnabled, getEnabledPatternNames } from './config.js';

// Object to hold references to UI elements
export const uiElements = {};

// Function to find and cache UI elements
export function cacheUIElements() {
    uiElements.modeSelectOverlay = document.getElementById('mode-select-overlay');
    uiElements.singlePlayerOverlay = document.getElementById('single-player-overlay');
    uiElements.multiplayerLobbyOverlay = document.getElementById('multiplayer-lobby-overlay');
    uiElements.matchRoomOverlay = document.getElementById('match-room-overlay');
    uiElements.gameContainer = document.getElementById('game-container');
    uiElements.canvas = document.getElementById('game-canvas');
    uiElements.audioPlayer = document.getElementById('audio-player');

    // Mode Select
    uiElements.singlePlayerButton = document.getElementById('single-player-button');
    uiElements.multiplayerButton = document.getElementById('multiplayer-button');

    // Single Player
    uiElements.backButtonSP = document.getElementById('back-to-mode-select-sp');
    uiElements.overlayMessageSP = document.querySelector('#single-player-overlay .status-message');
    uiElements.audioUpload = document.getElementById('audio-upload');
    uiElements.audioUploadLabel = document.querySelector('label[for="audio-upload"]');
    uiElements.loadingMessage = document.getElementById('loading-message');
    uiElements.startButton = document.getElementById('start-button');
    uiElements.replayButton = document.getElementById('replay-button');
    uiElements.difficultySlider = document.getElementById('difficulty-slider');
    uiElements.difficultyValue = document.getElementById('difficulty-value');
    uiElements.bulletDensitySlider = document.getElementById('bullet-density-slider');
    uiElements.bulletDensityValue = document.getElementById('bullet-density-value');
    uiElements.patternComplexitySlider = document.getElementById('pattern-complexity-slider');
    uiElements.patternComplexityValue = document.getElementById('pattern-complexity-value');
    uiElements.startHealthSlider = document.getElementById('start-health-slider');
    uiElements.startHealthValue = document.getElementById('start-health-value');
    uiElements.regenRateSlider = document.getElementById('regen-rate-slider');
    uiElements.regenRateValue = document.getElementById('regen-rate-value');
    uiElements.controlSchemeRadios = document.querySelectorAll('input[name="control-scheme"]');
    uiElements.patternList = document.getElementById('pattern-list');
    uiElements.patternNote = document.querySelector('#pattern-selection .pattern-note');

    // Multiplayer Lobby
    uiElements.backButtonMPLobby = document.getElementById('back-to-mode-select-mp');
    uiElements.connectionStatus = document.getElementById('connection-status');
    uiElements.playersUl = document.getElementById('players-ul');
    uiElements.matchesUl = document.getElementById('matches-ul');
    uiElements.noMatchesLi = document.querySelector('#matches-ul .no-matches');
    uiElements.createMatchButton = document.getElementById('create-match-button');

    // Match Room
    uiElements.backButtonMatch = document.getElementById('back-to-lobby');
    uiElements.matchRoomTitle = document.getElementById('match-room-title');
    uiElements.matchStatus = document.getElementById('match-status');
    uiElements.matchPlayersUl = document.getElementById('match-players-ul');
    uiElements.matchSpectatorsUl = document.getElementById('match-spectators-ul');
    uiElements.playerCountSpan = document.getElementById('player-count');
    uiElements.spectatorCountSpan = document.getElementById('spectator-count');
    uiElements.matchSongName = document.getElementById('match-song-name');
    uiElements.matchAudioUploadLabel = document.querySelector('label[for="match-audio-upload"]');
    uiElements.matchAudioUpload = document.getElementById('match-audio-upload');
    uiElements.matchLoadingMessage = document.getElementById('match-loading-message');
    uiElements.matchSettingsContainer = document.getElementById('match-game-settings');
    uiElements.hostOnlyElements = document.querySelectorAll('.host-only');
    uiElements.nonHostOnlyElements = document.querySelectorAll('.non-host-only');
    uiElements.mpDifficultySlider = document.getElementById('mp-difficulty-slider');
    uiElements.mpDifficultyValue = document.getElementById('mp-difficulty-value');
    uiElements.mpBulletDensitySlider = document.getElementById('mp-bullet-density-slider');
    uiElements.mpBulletDensityValue = document.getElementById('mp-bullet-density-value');
    uiElements.mpPatternComplexitySlider = document.getElementById('mp-pattern-complexity-slider');
    uiElements.mpPatternComplexityValue = document.getElementById('mp-pattern-complexity-value');
    uiElements.mpStartHealthSlider = document.getElementById('mp-start-health-slider');
    uiElements.mpStartHealthValue = document.getElementById('mp-start-health-value');
    uiElements.mpRegenRateSlider = document.getElementById('mp-regen-rate-slider');
    uiElements.mpRegenRateValue = document.getElementById('mp-regen-rate-value');
    uiElements.mpPatternList = document.getElementById('mp-pattern-list');
    uiElements.mpPatternNote = document.getElementById('mp-pattern-note');
    uiElements.playerReadyButton = document.getElementById('player-ready-button');
    uiElements.startMatchButton = document.getElementById('start-match-button');

    // In-Game UI
    uiElements.statsContainer = document.getElementById('stats');
    uiElements.playerHealth = document.getElementById('player-health');
    uiElements.timeSurvived = document.getElementById('time-survived');
    uiElements.intensity = document.getElementById('intensity');
    uiElements.replayControls = document.getElementById('replay-controls');
    uiElements.exitReplayButton = document.getElementById('exit-replay-button');
    uiElements.multiplayerAvatarsContainer = document.getElementById('multiplayer-avatars');

    console.log("UI Elements Cached:", uiElements);
}

// --- Overlay Management ---
export function showOverlay(overlayId, message = null, showReplay = false) {
    hideAllOverlays(); // Hide others first

    const overlay = uiElements[overlayId + 'Overlay'] || document.getElementById(overlayId + '-overlay'); // Find overlay by ID pattern

    if (!overlay) {
        console.error(`Overlay not found: ${overlayId}`);
        return;
    }

    overlay.style.display = 'flex'; // Show the target overlay

    // Update status message if applicable and provided
    const messageElementId = overlayId.replace(/-/g, '') + 'Message'; // e.g., 'singlePlayerMessage'
    const messageElement = uiElements[messageElementId] || overlay.querySelector('.status-message');
    if (messageElement && message) {
        messageElement.textContent = message;
    }

    // Handle replay button visibility specifically for single-player overlay
    if (overlayId === 'single-player') {
        uiElements.replayButton.style.display = showReplay ? 'inline-flex' : 'none';
        // Also show start button when returning here (if audio loaded)
        uiElements.startButton.style.display = 'inline-flex';
        // Re-enable start button if audio is actually loaded
        enableStartButton(state.audioLoaded && validatePatternSelection());
    }

    // Reset states when showing certain overlays
    if (overlayId === 'single-player') {
        updateSettingsDisplay(); // Ensure SP settings UI matches state
        populatePatternList(uiElements.patternList, getEnabledPatternNames(), false); // Populate SP patterns
        validatePatternSelection(); // Check validity
    }
    if (overlayId === 'multiplayer-lobby') {
        // Optionally trigger a refresh of lobby data
    }
    // Match room update happens via lobby.js/game.js state changes
}

export function hideAllOverlays() {
    [
        uiElements.modeSelectOverlay,
        uiElements.singlePlayerOverlay,
        uiElements.multiplayerLobbyOverlay,
        uiElements.matchRoomOverlay
    ].forEach(overlay => {
        if (overlay) overlay.style.display = 'none';
    });
}

export function showGameContainer() {
    uiElements.gameContainer.style.display = 'block';
}

export function hideGameContainer() {
    uiElements.gameContainer.style.display = 'none';
}

// --- Single Player Setup UI ---
export function setLoadingMessage(isLoading, message = "Loading audio...") {
    if (uiElements.loadingMessage) {
        uiElements.loadingMessage.style.display = isLoading ? 'inline-flex' : 'none';
        if (isLoading) {
            uiElements.loadingMessage.childNodes[1].textContent = ` ${message}`; // Update text node
        }
    }
}

export function enableStartButton(enabled, reason = "") {
    if (uiElements.startButton) {
        uiElements.startButton.disabled = !enabled;
        uiElements.startButton.title = enabled ? "Start the game" : reason || "Upload audio and select patterns first";
    }
}

// Validate pattern selection and update UI feedback
export function validatePatternSelection(isMultiplayer = false) {
    const patternList = isMultiplayer ? uiElements.mpPatternList : uiElements.patternList;
    const patternNote = isMultiplayer ? uiElements.mpPatternNote : uiElements.patternNote;
    if (!patternList || !patternNote) return true; // Assume valid if elements don't exist

    const checkboxes = patternList.querySelectorAll('input[type="checkbox"]:checked');
    const isValid = checkboxes.length > 0;

    if (isValid) {
        patternNote.textContent = `Selected ${checkboxes.length} pattern(s).`;
        patternNote.style.color = 'var(--text-dark)';
        patternNote.style.fontWeight = 'normal';
        patternNote.style.textShadow = 'none';
    } else {
        patternNote.textContent = 'Select at least one pattern!';
        patternNote.style.color = 'var(--danger-color)'; // Use CSS variable
        patternNote.style.fontWeight = 'bold';
        patternNote.style.textShadow = '0 0 5px var(--danger-color)';
    }
    return isValid;
}

function populatePatternList(listElement, enabledPatterns, isMultiplayer) {
    if (!listElement) return;
    listElement.innerHTML = ''; // Clear existing list

    availablePatterns.forEach(pattern => {
        const li = document.createElement('li');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `${isMultiplayer ? 'mp-' : ''}pattern-${pattern.name}`;
        checkbox.value = pattern.name;
        checkbox.checked = enabledPatterns.includes(pattern.name);

        const label = document.createElement('label');
        label.htmlFor = checkbox.id;
        label.textContent = pattern.label || pattern.name;

        checkbox.addEventListener('change', (event) => {
            const patternName = event.target.value;
            const isEnabled = event.target.checked;

            if (isMultiplayer) {
                // In MP, the host changes settings via events
                if (state.isHost) {
                    const currentEnabled = state.settings.enabledPatterns || [];
                    let newEnabled;
                    if (isEnabled) {
                        newEnabled = [...currentEnabled, patternName];
                    } else {
                        newEnabled = currentEnabled.filter(p => p !== patternName);
                    }
                    // Dispatch event for lobby.js to handle room state update
                    window.dispatchEvent(new CustomEvent('ui-setting-changed', { detail: { setting: 'enabledPatterns', value: newEnabled } }));
                } else {
                    // Non-hosts cannot change settings, revert checkbox (optional)
                    // event.target.checked = !isEnabled;
                    // Or just rely on the next state update to fix the UI
                }

            } else {
                // Single Player: Update the config directly
                setPatternEnabled(patternName, isEnabled);
                // Update the stored settings in the game state
                state.settings.enabledPatterns = getEnabledPatternNames();
                // Validate and potentially re-enable start button
                const isValid = validatePatternSelection(false);
                enableStartButton(state.audioLoaded && isValid);
            }
        });

        li.appendChild(checkbox);
        li.appendChild(label);
        listElement.appendChild(li);
    });
    // Initial validation after populating
    validatePatternSelection(isMultiplayer);
}

// Update the SP settings UI elements to match the values in state.settings
export function updateSettingsDisplay() {
    if (uiElements.difficultySlider) {
        uiElements.difficultySlider.value = state.settings.baseDifficulty;
        uiElements.difficultyValue.textContent = state.settings.baseDifficulty.toFixed(1);
    }
    if (uiElements.bulletDensitySlider) {
        uiElements.bulletDensitySlider.value = state.settings.bulletDensity;
        uiElements.bulletDensityValue.textContent = state.settings.bulletDensity.toFixed(1);
    }
    if (uiElements.patternComplexitySlider) {
        uiElements.patternComplexitySlider.value = state.settings.patternComplexity;
        uiElements.patternComplexityValue.textContent = state.settings.patternComplexity.toFixed(1);
    }
    if (uiElements.startHealthSlider) {
        uiElements.startHealthSlider.value = state.settings.startHealth;
        uiElements.startHealthValue.textContent = state.settings.startHealth;
    }
    if (uiElements.regenRateSlider) {
        uiElements.regenRateSlider.value = state.settings.regenMultiplier;
        uiElements.regenRateValue.textContent = state.settings.regenMultiplier.toFixed(1);
    }
    if (uiElements.controlSchemeRadios) {
        uiElements.controlSchemeRadios.forEach(radio => {
            radio.checked = radio.value === state.settings.controlScheme;
        });
    }
    // Repopulate pattern list based on current state.settings.enabledPatterns
    if (uiElements.patternList) {
        populatePatternList(uiElements.patternList, state.settings.enabledPatterns || [], false);
    }
}

// --- Multiplayer Lobby UI ---

export function updateConnectionStatus(message, isError = false) {
    if (!uiElements.connectionStatus) return;
    uiElements.connectionStatus.textContent = message;
    uiElements.connectionStatus.classList.toggle('error', isError);
    uiElements.connectionStatus.classList.toggle('connected', !isError && message.startsWith('Connected'));
    // Enable/disable create match button based on connection status
    if (uiElements.createMatchButton) {
        uiElements.createMatchButton.disabled = isError || !message.startsWith('Connected');
    }
}

export function updateLobbyPlayerList(peers, selfClientId) {
    if (!uiElements.playersUl) return;
    uiElements.playersUl.innerHTML = ''; // Clear list

    if (!peers || Object.keys(peers).length === 0) {
        const li = document.createElement('li');
        li.textContent = 'No players connected.';
        li.style.fontStyle = 'italic';
        li.style.color = 'var(--text-dark)';
        uiElements.playersUl.appendChild(li);
        return;
    }

    Object.values(peers).forEach(peer => {
        const li = document.createElement('li');
        const avatar = document.createElement('img');
        avatar.src = peer.avatarUrl || `https://api.dicebear.com/8.x/pixel-art/svg?seed=${peer.id}`; // Fallback avatar
        avatar.alt = "Avatar";
        avatar.classList.add('avatar');

        const usernameSpan = document.createElement('span');
        usernameSpan.classList.add('username');
        usernameSpan.textContent = peer.username || 'Unknown User';

        li.appendChild(avatar);
        li.appendChild(usernameSpan);

        if (peer.id === selfClientId) {
            li.classList.add('is-self');
            usernameSpan.textContent += ' (You)';
        }

        uiElements.playersUl.appendChild(li);
    });
}

export function updateLobbyMatchList(matches, selfClientId) {
    if (!uiElements.matchesUl || !uiElements.noMatchesLi) return;
    uiElements.matchesUl.innerHTML = ''; // Clear list but keep the "no matches" template

    const matchEntries = matches ? Object.values(matches).filter(match => match && match.id) : []; // Filter out null/deleted matches

    if (matchEntries.length === 0) {
        uiElements.noMatchesLi.style.display = 'flex'; // Show the message
        uiElements.matchesUl.appendChild(uiElements.noMatchesLi); // Re-add it if it was removed
        return;
    }

    uiElements.noMatchesLi.style.display = 'none'; // Hide the message

    // Sort matches, maybe by creation time?
    matchEntries.sort((a, b) => (b.creationTime || 0) - (a.creationTime || 0));

    matchEntries.forEach(match => {
        const li = document.createElement('li');
        li.classList.add('match-item');
        li.dataset.matchId = match.id;

        const infoDiv = document.createElement('div');
        infoDiv.classList.add('match-info');

        const hostSpan = document.createElement('span');
        hostSpan.classList.add('match-host');
        hostSpan.textContent = `Host: ${match.hostUsername || 'Unknown'}`;

        const players = match.playerSlots ? Object.keys(match.playerSlots).length : 0;
        const spectators = match.spectatorSlots ? Object.keys(match.spectatorSlots).length : 0;
        const countSpan = document.createElement('span');
        countSpan.classList.add('match-player-count');
        countSpan.textContent = `Players: ${players}, Spectators: ${spectators}`;

        const statusSpan = document.createElement('span');
        statusSpan.classList.add('match-status');
        statusSpan.textContent = `Status: ${match.status || 'Unknown'}`;
        statusSpan.classList.toggle('playing', match.status === 'playing');
        statusSpan.classList.toggle('lobby', match.status === 'lobby');
        statusSpan.classList.toggle('finished', match.status === 'finished');

        infoDiv.appendChild(hostSpan);
        infoDiv.appendChild(countSpan);
        infoDiv.appendChild(statusSpan);

        const actionsDiv = document.createElement('div');
        actionsDiv.classList.add('match-actions');

        if (match.status === 'lobby') {
            const joinButton = document.createElement('button');
            joinButton.classList.add('button', 'secondary-action');
            joinButton.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M11 14.0619V20H13V14.0619C16.9463 14.554 20 17.9204 20 22H4C4 17.9204 7.05369 14.554 11 14.0619ZM12 13C8.685 13 6 10.315 6 7C6 3.685 8.685 1 12 1C15.315 1 18 3.685 18 7C18 10.315 15.315 13 12 13Z"></path></svg> Join`;
            joinButton.onclick = () => window.dispatchEvent(new CustomEvent('ui-join-match', { detail: { matchId: match.id } }));
            actionsDiv.appendChild(joinButton);
        }

        const spectateButton = document.createElement('button');
        spectateButton.classList.add('button', 'secondary-action'); // Use secondary style
        spectateButton.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M12 3C17.5228 3 22 7.47715 22 13C22 18.5228 17.5228 23 12 23C6.47715 23 2 18.5228 2 13C2 7.47715 6.47715 3 12 3ZM12 1C5.92487 1 1 5.92487 1 13C1 20.0751 5.92487 25 12 25C18.0751 25 23 20.0751 23 13C23 5.92487 18.0751 1 12 1ZM12 10C13.6569 10 15 11.3431 15 13C15 14.6569 13.6569 16 12 16C10.3431 16 9 14.6569 9 13C9 11.3431 10.3431 10 12 10ZM12 8C9.79086 8 8 9.79086 8 13C8 16.2111 12 21 12 21C12 21 16 16.2111 16 13C16 9.79086 14.2091 8 12 8Z"></path></svg> Spectate`;
        spectateButton.onclick = () => window.dispatchEvent(new CustomEvent('ui-spectate-match', { detail: { matchId: match.id } }));
        actionsDiv.appendChild(spectateButton);

        li.appendChild(infoDiv);
        li.appendChild(actionsDiv);
        uiElements.matchesUl.appendChild(li);
    });
}

// --- Match Room UI ---

export function updateMatchRoomView(matchData, presenceData, selfClientId) {
    if (!matchData || !presenceData || !selfClientId || !uiElements.matchRoomOverlay) return;

    const isHost = matchData.hostId === selfClientId;
    const amISpectator = !!matchData.spectatorSlots?.[selfClientId];
    const amIPlayer = !!matchData.playerSlots?.[selfClientId];
    const myPresence = presenceData[selfClientId];

    state.isHost = isHost; // Update game state flag
    state.currentMatchId = matchData.id; // Ensure game state has current match ID

    // Title
    uiElements.matchRoomTitle.textContent = `Match: ${matchData.hostUsername}'s Room`;

    // Status Message
    updateMatchStatus(matchData, presenceData, selfClientId);

    // Show/Hide Host/Non-Host Controls
    uiElements.hostOnlyElements?.forEach(el => el.style.display = isHost ? 'block' : 'none'); // Use block or flex depending on element? Block is safer default. Revisit if layout breaks.
    uiElements.nonHostOnlyElements?.forEach(el => el.style.display = !isHost && amIPlayer ? 'inline-flex' : 'none'); // Only show Ready button if a non-host player

    // Players List
    uiElements.matchPlayersUl.innerHTML = '';
    const playerIds = matchData.playerSlots ? Object.keys(matchData.playerSlots) : [];
    uiElements.playerCountSpan.textContent = playerIds.length;
    playerIds.forEach(pId => {
        const playerInfo = matchData.playerSlots[pId];
        const playerPresence = presenceData[pId];
        const peerInfo = state.room?.peers[pId]; // Get username/avatar from peers object
        const li = document.createElement('li');

        const avatar = document.createElement('img');
        avatar.src = playerInfo?.avatarUrl || peerInfo?.avatarUrl || `https://api.dicebear.com/8.x/pixel-art/svg?seed=${pId}`;
        avatar.alt = "Avatar";
        avatar.classList.add('avatar');

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('player-name');
        nameSpan.textContent = playerInfo?.username || peerInfo?.username || 'Player';

        const statusSpan = document.createElement('span');
        statusSpan.classList.add('player-status');

        if (pId === matchData.hostId) {
            statusSpan.textContent = 'Host';
            statusSpan.classList.add('host');
            // Host is implicitly ready
        } else if (playerPresence?.isReady) {
            statusSpan.textContent = 'Ready';
            statusSpan.classList.add('ready');
        } else {
            statusSpan.textContent = 'Not Ready';
            statusSpan.classList.add('not-ready');
        }

        li.appendChild(avatar);
        li.appendChild(nameSpan);
        li.appendChild(statusSpan);
        uiElements.matchPlayersUl.appendChild(li);
    });

    // Spectators List
    uiElements.matchSpectatorsUl.innerHTML = '';
    const spectatorIds = matchData.spectatorSlots ? Object.keys(matchData.spectatorSlots) : [];
    uiElements.spectatorCountSpan.textContent = spectatorIds.length;
    spectatorIds.forEach(pId => {
        const spectatorInfo = matchData.spectatorSlots[pId];
        const peerInfo = state.room?.peers[pId];
        const li = document.createElement('li');

        const avatar = document.createElement('img');
        avatar.src = spectatorInfo?.avatarUrl || peerInfo?.avatarUrl || `https://api.dicebear.com/8.x/pixel-art/svg?seed=${pId}`;
        avatar.alt = "Avatar";
        avatar.classList.add('avatar');

        const nameSpan = document.createElement('span');
        nameSpan.classList.add('player-name');
        nameSpan.textContent = spectatorInfo?.username || peerInfo?.username || 'Spectator';

        li.appendChild(avatar);
        li.appendChild(nameSpan);
        uiElements.matchSpectatorsUl.appendChild(li);
    });

    // Song Info & Upload
    uiElements.matchSongName.textContent = matchData.songName || (isHost ? "Upload a song" : "No song selected");
    uiElements.matchAudioUploadLabel.style.display = isHost ? 'inline-flex' : 'none';
    // Disable upload button visually if song already uploaded? Optional UX improvement.
    if (matchData.songUrl) {
        uiElements.matchAudioUploadLabel.style.opacity = '0.6';
        uiElements.matchAudioUploadLabel.style.cursor = 'not-allowed';
        uiElements.matchAudioUploadLabel.title = 'Song already uploaded';
    } else {
        uiElements.matchAudioUploadLabel.style.opacity = '1';
        uiElements.matchAudioUploadLabel.style.cursor = 'pointer';
        uiElements.matchAudioUploadLabel.title = 'Upload Song';
    }

    // Settings (Sync UI with match state if host, or just display if client/spectator)
    if (isHost) {
        // Ensure UI matches the current match settings
        syncMatchSettingsUI(matchData.settings || defaultSettings);
        // Enable/disable settings inputs
        enableMatchSettingsInputs(true);
    } else {
        // Display settings but disable inputs
        syncMatchSettingsUI(matchData.settings || defaultSettings);
        enableMatchSettingsInputs(false);
    }

    // Player Ready Button State
    if (amIPlayer && !isHost && uiElements.playerReadyButton) {
        const isReady = myPresence?.isReady || false;
        setReadyButtonState(isReady);
    }

    // Start Match Button State (Host only) - Let checkHostCanStart handle enabling/disabling
    if (isHost) {
        checkHostCanStart(); // Check and update start button based on current state
    } else {
        enableStartMatchButton(false); // Ensure non-hosts can't see it enabled
    }
}

// Update the text of the status message in the match room
export function updateMatchStatus(matchData, presenceData, selfClientId) {
    if (!uiElements.matchStatus || !matchData) return;

    const isHost = matchData.hostId === selfClientId;
    const amISpectator = !!matchData.spectatorSlots?.[selfClientId];
    const amIPlayer = !!matchData.playerSlots?.[selfClientId];
    const myPresence = presenceData ? presenceData[selfClientId] : null;

    let statusText = "Status: Unknown";

    switch (matchData.status) {
        case 'lobby':
            if (isHost) {
                if (!matchData.songUrl) {
                    statusText = "Waiting for host (You) to upload song...";
                } else if (!checkHostCanStart()) { // Re-use the check logic
                    statusText = uiElements.startMatchButton?.title || "Waiting for players to be ready..."; // Use the reason from the button if available
                } else {
                    statusText = "Ready to start!";
                }
            } else if (amIPlayer) {
                if (!matchData.songUrl) {
                    statusText = "Waiting for host to upload song...";
                } else if (!myPresence?.isReady) {
                    statusText = "Press 'Ready' when you're set!";
                } else {
                    statusText = "Ready! Waiting for host to start...";
                }
            } else if (amISpectator) {
                statusText = "Spectating. Waiting for host to start...";
            } else {
                statusText = "Joining..."; // Should not happen if view is updated correctly
            }
            break;
        case 'playing':
            if (amISpectator) {
                statusText = "Spectating Match in Progress...";
            } else if (amIPlayer) {
                statusText = "Match in Progress!"; // Game screen should be visible now
            } else {
                statusText = "Match has started.";
            }
            break;
        case 'finished':
            statusText = "Match Finished!";
            break;
        default:
            statusText = `Status: ${matchData.status}`;
    }

    uiElements.matchStatus.textContent = statusText;
}

// Sync the Match Room settings UI with provided settings object
export function syncMatchSettingsUI(settings) {
    if (!uiElements.matchSettingsContainer) return;

    // Sliders
    if (uiElements.mpDifficultySlider) {
        uiElements.mpDifficultySlider.value = settings.baseDifficulty ?? defaultSettings.baseDifficulty;
        uiElements.mpDifficultyValue.textContent = (settings.baseDifficulty ?? defaultSettings.baseDifficulty).toFixed(1);
    }
    if (uiElements.mpBulletDensitySlider) {
        uiElements.mpBulletDensitySlider.value = settings.bulletDensity ?? defaultSettings.bulletDensity;
        uiElements.mpBulletDensityValue.textContent = (settings.bulletDensity ?? defaultSettings.bulletDensity).toFixed(1);
    }
    if (uiElements.mpPatternComplexitySlider) {
        uiElements.mpPatternComplexitySlider.value = settings.patternComplexity ?? defaultSettings.patternComplexity;
        uiElements.mpPatternComplexityValue.textContent = (settings.patternComplexity ?? defaultSettings.patternComplexity).toFixed(1);
    }
    if (uiElements.mpStartHealthSlider) {
        uiElements.mpStartHealthSlider.value = settings.startHealth ?? defaultSettings.startHealth;
        uiElements.mpStartHealthValue.textContent = settings.startHealth ?? defaultSettings.startHealth;
    }
    if (uiElements.mpRegenRateSlider) {
        uiElements.mpRegenRateSlider.value = settings.regenMultiplier ?? defaultSettings.regenMultiplier;
        uiElements.mpRegenRateValue.textContent = (settings.regenMultiplier ?? defaultSettings.regenMultiplier).toFixed(1);
    }

    // Patterns
    if (uiElements.mpPatternList) {
        populatePatternList(uiElements.mpPatternList, settings.enabledPatterns || [], true);
    }
}

// Enable or disable inputs within the match settings section
function enableMatchSettingsInputs(enabled) {
    if (!uiElements.matchSettingsContainer) return;
    const inputs = uiElements.matchSettingsContainer.querySelectorAll('input, select, button');
    inputs.forEach(input => {
        input.disabled = !enabled;
    });
    // Also adjust opacity / styling?
    uiElements.matchSettingsContainer.style.opacity = enabled ? '1' : '0.7';
    uiElements.matchSettingsContainer.style.pointerEvents = enabled ? 'auto' : 'none';
}

// Set visual state of the Ready button
function setReadyButtonState(isReady) {
    if (!uiElements.playerReadyButton) return;
    if (isReady) {
        uiElements.playerReadyButton.textContent = 'Ready!';
        uiElements.playerReadyButton.classList.remove('not-ready');
        uiElements.playerReadyButton.classList.add('ready');
        // Optionally change icon?
        uiElements.playerReadyButton.innerHTML = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M9.9997 15.1709L19.1921 5.97852L20.6063 7.39273L9.9997 17.9993L3.63574 11.6354L5.04996 10.2212L9.9997 15.1709Z"></path></svg>
            Ready!`;
    } else {
        uiElements.playerReadyButton.textContent = 'Set Ready';
        uiElements.playerReadyButton.classList.add('not-ready');
        uiElements.playerReadyButton.classList.remove('ready');
        // Restore original icon
        uiElements.playerReadyButton.innerHTML = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M9.9997 15.1709L19.1921 5.97852L20.6063 7.39273L9.9997 17.9993L3.63574 11.6354L5.04996 10.2212L9.9997 15.1709Z"></path></svg>
             Set Ready`;
    }
}

// Enable/disable the host's start match button
export function enableStartMatchButton(enabled, reason = "") {
    if (uiElements.startMatchButton) {
        uiElements.startMatchButton.disabled = !enabled;
        uiElements.startMatchButton.title = enabled ? "Start the match!" : reason || "Cannot start match";
    }
}

// Checks if the host can start the match (song loaded, players ready?)
// Moved from lobby.js to UI since it primarily manipulates UI elements based on state.
export function checkHostCanStart() {
    // Ensure essential elements and state exist before proceeding
    if (!state.isHost || !state.currentMatchId || !uiElements.startMatchButton || !state.room) {
        enableStartMatchButton(false); // Default to disabled if prerequisites missing
        return false; // Indicate check failed or conditions not met
    }

    const matchData = state.room.roomState?.matches?.[state.currentMatchId];
    const presenceData = state.room.presence; // Use the latest presence

    // Handle missing data gracefully
    if (!matchData || !presenceData) {
        enableStartMatchButton(false, "Waiting for match data...");
        return false;
    }

    // Condition 1: Song must be loaded
    const songReady = !!matchData.songUrl;
    if (!songReady) {
        enableStartMatchButton(false, "Upload a song first");
        return false;
    }

    // Condition 2: At least one pattern selected (use match state settings)
    const patternsValid = matchData.settings?.enabledPatterns?.length > 0;
    if (!patternsValid) {
        enableStartMatchButton(false, "Select at least one pattern");
        // Visually update the pattern note if the overlay is visible
        if (uiElements.matchRoomOverlay?.style.display === 'flex') {
            validatePatternSelection(true); // Update visual feedback
        }
        return false;
    }

    // Condition 3: All players (excluding host) must be ready
    const playerSlots = matchData.playerSlots || {};
    let allPlayersReady = true;
    let waitingForPlayers = []; // Track which players are not ready

    for (const pId in playerSlots) {
        // Skip the host's own readiness check
        if (pId === state.room.clientId) {
            continue;
        }
        // Check if player exists in presence and is ready
        if (!presenceData[pId]?.isReady) {
            allPlayersReady = false;
            // Get username for clearer message
            const username = state.room.peers[pId]?.username || `User ${pId.substring(0, 4)}`;
            waitingForPlayers.push(username);
            // Optimization: No need to check further if one player isn't ready
            // break; // Keep iterating to list all unready players
        }
    }

    if (!allPlayersReady) {
        const waitingList = waitingForPlayers.length > 0 ? `Waiting for: ${waitingForPlayers.join(', ')}` : "Waiting for players to be ready";
        enableStartMatchButton(false, waitingList);
        return false;
    }

    // All conditions met
    enableStartMatchButton(true, "Start the match!");
    return true;
}

// --- In-Game UI ---
export function updateGameStatsUI() {
    if (!uiElements.statsContainer) return;

    if (uiElements.playerHealth) {
        uiElements.playerHealth.textContent = Math.max(0, Math.round(state.playerHealth)); // Ensure non-negative integer
    }
    if (uiElements.timeSurvived) {
        uiElements.timeSurvived.textContent = state.elapsedTime.toFixed(2);
    }
    if (uiElements.intensity) {
        // Use smoothed intensity for a more stable display
        uiElements.intensity.textContent = state.audioData?.smoothedIntensity.toFixed(2) || '0.00';
    }
}

export function showReplayControls() {
    if (uiElements.replayControls) uiElements.replayControls.style.display = 'flex';
}

export function hideReplayControls() {
    if (uiElements.replayControls) uiElements.replayControls.style.display = 'none';
}

export function showSpectatorIndicator() {
    // Placeholder - Implement a dedicated spectator UI element if needed
    console.log("Spectator mode active");
    if (uiElements.replayControls) { // Reuse replay controls for now
        uiElements.replayControls.style.display = 'flex';
        uiElements.replayControls.querySelector('span').textContent = 'SPECTATING';
        uiElements.exitReplayButton.textContent = 'Leave Match'; // Change button text
        // Note: exitReplayButton listener needs to handle leaving the match context
    }
}

export function hideSpectatorIndicator() {
    if (uiElements.replayControls) {
        uiElements.replayControls.style.display = 'none';
        // Restore replay controls text if needed
        uiElements.replayControls.querySelector('span').textContent = 'REPLAY MODE';
        uiElements.exitReplayButton.textContent = 'Exit Replay';
    }
}

// Update health vignette effect
export function updateHealthVisuals() {
    if (!uiElements.gameContainer) return;
    const healthPercent = (state.maxHealth > 0) ? Math.max(0, state.playerHealth) / state.maxHealth : 0;
    const vignetteIntensity = 1 - Math.pow(healthPercent, 1.5); // Stronger effect at low health

    uiElements.gameContainer.style.setProperty('--vignette-blur', `${(vignetteIntensity * 60).toFixed(1)}px`);
    uiElements.gameContainer.style.setProperty('--vignette-spread', `${(vignetteIntensity * 50).toFixed(1)}px`);
    uiElements.gameContainer.style.setProperty('--vignette-alpha', `${(vignetteIntensity * 0.6).toFixed(2)}`);
}

// Update background color/effects based on audio
export function updateEnvironmentVisuals(deltaTime) {
    if (!uiElements.gameContainer || !state.audioData) return;

    const { smoothedIntensity, smoothedBass, smoothedTreble, smoothedLowMid, smoothedHighMid } = state.audioData;
    const difficultyFactor = state.difficultyFactor;
    const currentTime = state.elapsedTime; // Use game elapsed time for consistency

    // --- Background Color ---
    // Hue based on treble/bass balance
    const hueShift = (smoothedTreble - smoothedBass) * 0.1;
    const targetHue = (0.6 + hueShift + 1.0) % 1.0; // Base hue 0.6 (blue/purple), ensure wrap

    // Lightness pulsation
    const baseLightness = 0.02 + difficultyFactor * 0.03;
    const pulseSpeedFactor = 0.006 + smoothedBass * 1.5 + smoothedLowMid * 0.5;
    const pulseMagnitude = (
        smoothedIntensity * 0.06 +
        smoothedBass * 0.08 +
        smoothedLowMid * 0.03 +
        smoothedHighMid * 0.02
    );
    const pulse = Math.sin(currentTime * pulseSpeedFactor * 100) * pulseMagnitude * 0.5 + pulseMagnitude * 0.5; // Create 0-1 pulse
    const targetLightness = Math.min(0.35, baseLightness + pulse); // Clamp max lightness

    // Saturation (keep relatively constant for now)
    const targetSaturation = 0.85;

    // Convert HSL to RGB
    const targetColor = new THREE.Color().setHSL(targetHue, targetSaturation, targetLightness);

    // Get current background color and lerp towards target
    const currentBgColor = new THREE.Color(uiElements.gameContainer.style.backgroundColor || '#020204');
    currentBgColor.lerp(targetColor, Math.min(1, deltaTime * 10)); // Lerp factor

    uiElements.gameContainer.style.backgroundColor = currentBgColor.getStyle();

    // --- Ambient Light ---
    if (state.ambientLight) {
        // Intensity based on overall intensity and difficulty
        const targetAmbientIntensity = Math.min(2.0, 0.7 + smoothedIntensity * 0.5 + difficultyFactor * 0.25);
        state.ambientLight.intensity = THREE.MathUtils.lerp(state.ambientLight.intensity, targetAmbientIntensity, Math.min(1, deltaTime * 3));

        // Color based on audio frequencies
        const targetAmbientColor = new THREE.Color(0.5, 0.5, 0.5); // Start mid-gray
        targetAmbientColor.lerp(new THREE.Color(0.7, 0.7, 1.0), smoothedTreble * 0.6); // More blue with treble
        targetAmbientColor.lerp(new THREE.Color(0.8, 1.0, 0.7), smoothedLowMid * 0.4); // More green/yellow with low-mid
        targetAmbientColor.lerp(new THREE.Color(1.0, 0.7, 0.7), smoothedBass * 0.3); // More red/orange with bass

        state.ambientLight.color.lerp(targetAmbientColor, Math.min(1, deltaTime * 3));
    }
}

// --- Event Listeners Setup ---
export function setupUIEventListeners() {
    // --- Mode Selection ---
    uiElements.singlePlayerButton?.addEventListener('click', () => {
        showOverlay('single-player');
        // Ensure SP settings UI matches the default or last used state
        updateSettingsDisplay();
    });

    uiElements.multiplayerButton?.addEventListener('click', () => {
        showOverlay('multiplayer-lobby');
        // Trigger connection attempt when MP overlay is shown
        window.dispatchEvent(new CustomEvent('ui-connect-multiplayer'));
    });

    // --- Back Buttons ---
    uiElements.backButtonSP?.addEventListener('click', () => {
        stopGame("Back to Mode Select"); // Use stopGame to handle cleanup if needed
        showOverlay('mode-select');
    });

    uiElements.backButtonMPLobby?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('ui-disconnect-multiplayer'));
        showOverlay('mode-select');
    });

    uiElements.backButtonMatch?.addEventListener('click', () => {
        // Leaving a match requires more complex logic (updating presence/state)
        window.dispatchEvent(new CustomEvent('ui-leave-match'));
        showOverlay('multiplayer-lobby', "Left the match."); // Go back to lobby
        // Game stopping logic (if running) should be handled within leaveCurrentMatch/stopGame
        if (state.gameRunning) {
            stopGame("Back to Lobby");
        }
    });

    // --- Single Player Controls ---
    uiElements.audioUpload?.addEventListener('change', async (event) => {
        const file = event.target.files[0];
        if (file) {
            // For single player, just create a blob URL
            const objectURL = URL.createObjectURL(file);
            // Revoke previous URL if one exists to prevent memory leaks
            if (state.currentSongUrl && state.currentSongUrl.startsWith('blob:')) {
                URL.revokeObjectURL(state.currentSongUrl);
            }
            loadAudio(objectURL, false); // Load for single player
        } else {
            loadAudio(null, false); // Clear audio if no file selected
        }
    });

    uiElements.startButton?.addEventListener('click', startSinglePlayerGame);

    uiElements.replayButton?.addEventListener('click', () => {
        if (state.replayData && state.replayData.length > 0) {
            startReplay();
        } else {
            alert("No replay data available for the last game.");
        }
    });

    // --- Single Player Settings Listeners ---
    uiElements.difficultySlider?.addEventListener('input', (e) => {
        state.settings.baseDifficulty = parseFloat(e.target.value);
        uiElements.difficultyValue.textContent = state.settings.baseDifficulty.toFixed(1);
    });

    uiElements.bulletDensitySlider?.addEventListener('input', (e) => {
        state.settings.bulletDensity = parseFloat(e.target.value);
        uiElements.bulletDensityValue.textContent = state.settings.bulletDensity.toFixed(1);
    });

    uiElements.patternComplexitySlider?.addEventListener('input', (e) => {
        state.settings.patternComplexity = parseFloat(e.target.value);
        uiElements.patternComplexityValue.textContent = state.settings.patternComplexity.toFixed(1);
    });

    uiElements.startHealthSlider?.addEventListener('input', (e) => {
        state.settings.startHealth = parseInt(e.target.value, 10);
        uiElements.startHealthValue.textContent = state.settings.startHealth;
        state.maxHealth = state.settings.startHealth; // Update max health immediately
    });

    uiElements.regenRateSlider?.addEventListener('input', (e) => {
        state.settings.regenMultiplier = parseFloat(e.target.value);
        uiElements.regenRateValue.textContent = state.settings.regenMultiplier.toFixed(1);
    });

    uiElements.controlSchemeRadios?.forEach(radio => {
        radio.addEventListener('change', (e) => {
            if (e.target.checked) {
                state.settings.controlScheme = e.target.value;
            }
        });
    });

    // --- Multiplayer Lobby Controls ---
    uiElements.createMatchButton?.addEventListener('click', () => {
        // Dispatch event for lobby.js to handle
        window.dispatchEvent(new CustomEvent('ui-create-match'));
    });

    // --- Match Room Controls ---
    uiElements.matchAudioUpload?.addEventListener('change', async (event) => {
        const file = event.target.files[0];
        if (file && state.isHost && state.room) {
            uiElements.matchLoadingMessage.style.display = 'inline-flex';
            uiElements.matchAudioUploadLabel.style.opacity = '0.6';
            uiElements.matchAudioUploadLabel.style.cursor = 'not-allowed';
            try {
                // Upload to cloud storage
                const url = await websim.upload(file);
                console.log("Uploaded song to:", url);
                // Dispatch event with URL and name for lobby.js
                window.dispatchEvent(new CustomEvent('ui-song-uploaded', { detail: { url: url, name: file.name } }));
                uiElements.matchSongName.textContent = file.name; // Update UI immediately
            } catch (error) {
                console.error('Error uploading file:', error);
                alert(`Error uploading song: ${error.message}`);
                uiElements.matchAudioUploadLabel.style.opacity = '1';
                uiElements.matchAudioUploadLabel.style.cursor = 'pointer';
            } finally {
                uiElements.matchLoadingMessage.style.display = 'none';
            }
        }
    });

    // --- Match Room Settings Listeners (dispatch events) ---
    const setupMatchSettingListener = (slider, valueSpan, settingName) => {
        slider?.addEventListener('input', (e) => {
            const value = slider.type === 'range' ? parseFloat(e.target.value) : parseInt(e.target.value, 10);
            const displayValue = slider.type === 'range' ? value.toFixed(1) : value;
            if (valueSpan) valueSpan.textContent = displayValue;
            // Dispatch event for lobby.js to update room state
            window.dispatchEvent(new CustomEvent('ui-setting-changed', { detail: { setting: settingName, value: value } }));
        });
    };

    setupMatchSettingListener(uiElements.mpDifficultySlider, uiElements.mpDifficultyValue, 'baseDifficulty');
    setupMatchSettingListener(uiElements.mpBulletDensitySlider, uiElements.mpBulletDensityValue, 'bulletDensity');
    setupMatchSettingListener(uiElements.mpPatternComplexitySlider, uiElements.mpPatternComplexityValue, 'patternComplexity');
    setupMatchSettingListener(uiElements.mpStartHealthSlider, uiElements.mpStartHealthValue, 'startHealth');
    setupMatchSettingListener(uiElements.mpRegenRateSlider, uiElements.mpRegenRateValue, 'regenMultiplier');
    // Note: Pattern checkboxes have their own specific listener setup in populatePatternList

    uiElements.playerReadyButton?.addEventListener('click', () => {
        const currentPresence = state.room?.presence[state.room?.clientId];
        const currentlyReady = currentPresence?.isReady || false;
        // Dispatch event for lobby.js to update presence
        window.dispatchEvent(new CustomEvent('ui-set-ready', { detail: { isReady: !currentlyReady } }));
        // Immediately update button visually for responsiveness (will be confirmed by presence update)
        setReadyButtonState(!currentlyReady);
    });

    uiElements.startMatchButton?.addEventListener('click', () => {
        // Dispatch event for lobby.js to handle
        window.dispatchEvent(new CustomEvent('ui-start-match'));
    });

    // --- In-Game Controls ---
    uiElements.exitReplayButton?.addEventListener('click', () => {
        if (state.replayMode && state.isMultiplayer) {
            // If spectating MP, leave the match
            window.dispatchEvent(new CustomEvent('ui-leave-match'));
            showOverlay('multiplayer-lobby', "Left the match.");
            stopGame("Back to Lobby"); // Also ensure game loop stops
        } else if (state.replayMode) {
            // If replaying SP, just stop the replay
            stopGame("Replay Exited"); // Stop the game loop and show SP overlay
        }
    });

    console.log("UI Event Listeners Setup.");
}