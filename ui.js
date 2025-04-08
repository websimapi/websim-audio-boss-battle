// --- UI Interactions and Element Management ---
import * as THREE from 'three';
import { availablePatterns, setPatternEnabled, getEnabledPatternNames } from './config.js';
import { state, startGame, stopGame, resetGameState, startReplay } from './game.js';

// --- DOM Element References ---
export let uiElements = {};

export function cacheUIElements() {
    uiElements = {
        canvas: document.getElementById('game-canvas'),
        audioUpload: document.getElementById('audio-upload'),
        startButton: document.getElementById('start-button'),
        replayButton: document.getElementById('replay-button'),
        audioPlayer: document.getElementById('audio-player'),
        timeSurvivedDisplay: document.getElementById('time-survived'),
        intensityDisplay: document.getElementById('intensity'),
        playerHealthDisplay: document.getElementById('player-health'),
        gameContainer: document.getElementById('game-container'),
        overlay: document.getElementById('overlay'),
        loadingMessage: document.getElementById('loading-message'),
        overlayMessage: document.querySelector('#overlay .status-message'),
        controlSchemeRadios: document.querySelectorAll('input[name="control-scheme"]'),
        patternListElement: document.getElementById('pattern-list'),
        patternNoteElement: document.querySelector('.pattern-note'),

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
        gameSettingsContainer: document.getElementById('game-settings'),

        replayControlsContainer: document.getElementById('replay-controls'),
        exitReplayButton: document.getElementById('exit-replay-button'),

        connectionStatus: document.getElementById('connection-status'),
        playerListSection: document.getElementById('player-list-section'),
        playerList: document.getElementById('player-list'),
        playerCountDisplay: document.getElementById('player-count'),
    };
    if (!uiElements.canvas || !uiElements.overlay || !uiElements.gameContainer || !uiElements.replayButton || !uiElements.connectionStatus || !uiElements.playerList) {
        console.error("Essential UI elements not found! Check HTML IDs.");
    }
}

export function setupUIEventListeners() {
    if (!Object.keys(uiElements).length || !uiElements.canvas) {
        console.error("UI Elements not cached or essential elements missing. Call cacheUIElements() first.");
        return;
    }

    uiElements.audioUpload?.addEventListener('change', handleAudioUpload);

    uiElements.startButton?.addEventListener('click', () => {
        if (state.isHost) {
            if (state.audioContext && state.audioContext.state === 'suspended') {
                state.audioContext.resume().then(() => {
                    console.log("Host AudioContext resumed on Start.");
                    state.room.updateRoomState({
                        gameRunning: true,
                        startTime: Date.now(),
                        gameSeed: state.gameSeed || Date.now(),
                        audioSrc: uiElements.audioPlayer?.src,
                        settings: state.settings,
                    });
                    startGame();
                }).catch(e => {
                    console.error("Host error resuming AudioContext:", e);
                    alert("Could not resume audio. Please interact with the page (e.g., click) and try again.");
                });
            } else if (state.audioContext) {
                console.log("Host starting game...");
                state.room.updateRoomState({
                    gameRunning: true,
                    startTime: Date.now(),
                    gameSeed: state.gameSeed || Date.now(),
                    audioSrc: uiElements.audioPlayer?.src,
                    settings: state.settings,
                });
                startGame();
            } else {
                alert("Audio not ready. Please upload a file.");
            }
        } else {
            alert("Only the host can start the game.");
        }
    });

    uiElements.replayButton?.addEventListener('click', () => {
        console.log("Replay button clicked");
        if (state.audioContext && state.audioContext.state === 'suspended') {
            state.audioContext.resume().then(() => {
                console.log("AudioContext resumed for Replay.");
                startReplay();
            }).catch(e => {
                console.error("Error resuming AudioContext for Replay:", e);
                alert("Could not resume audio for replay. Please interact with the page (e.g., click) and try again.");
                stopGame("Audio Resume Failed");
            });
        } else if (state.audioContext) {
            startReplay();
        } else {
            alert("Audio context not ready for replay.");
        }
    });

    uiElements.exitReplayButton?.addEventListener('click', () => {
        console.log("Exit Replay button clicked");
        stopGame("Replay Exited");
        state.replayMode = false;
        hideReplayControls();
    });

    uiElements.controlSchemeRadios?.forEach(radio => {
        radio.addEventListener('change', handleControlSchemeChange);
    });

    const handleSettingIfHost = (event) => {
        if (state.isHost) {
            handleSettingChange(event);
        } else {
            console.log("Only host can change game settings.");
        }
    };
    uiElements.difficultySlider?.addEventListener('input', handleSettingIfHost);
    uiElements.bulletDensitySlider?.addEventListener('input', handleSettingIfHost);
    uiElements.patternComplexitySlider?.addEventListener('input', handleSettingIfHost);
    uiElements.startHealthSlider?.addEventListener('input', handleSettingIfHost);
    uiElements.regenRateSlider?.addEventListener('input', handleSettingIfHost);

    uiElements.patternListElement?.addEventListener('change', (event) => {
        if (event.target.type === 'checkbox') {
            if (state.isHost) {
                handlePatternSelectionChange(event);
            } else {
                console.log("Only host can change enabled patterns.");
                event.target.checked = !event.target.checked;
            }
        }
    });

    populatePatternList();
    updateSettingsDisplay();
    validatePatternSelection();
    hideReplayControls();
    updateUIForGameState(state.isHost);
}

function handleAudioUpload(event) {
    const file = event.target.files[0];
    const { audioPlayer, loadingMessage, startButton, overlayMessage } = uiElements;

    if (!audioPlayer || !loadingMessage || !startButton || !overlayMessage) return;

    if (file) {
        loadingMessage.style.display = 'block';
        startButton.disabled = true;
        overlayMessage.textContent = "Loading audio...";

        if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioPlayer.src);
        }

        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;

        audioPlayer.onerror = (e) => {
            console.error("Audio loading error:", e);
            alert("Error loading audio file. It might be corrupted or an unsupported format.");
            loadingMessage.style.display = 'none';
            overlayMessage.textContent = "Error loading audio. Please try another file.";
            startButton.disabled = true;
            if (uiElements.audioUpload) uiElements.audioUpload.value = null;
            if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                URL.revokeObjectURL(audioPlayer.src);
                audioPlayer.src = '';
            }
            closeAudioContext();
            state.audioContext = null;
            state.analyser = null;
            state.source = null;
            state.dataArray = null;
        };

        audioPlayer.onloadedmetadata = () => {
            const audioSetupResult = initializeAudio(audioPlayer, startButton, overlayMessage);

            if (audioSetupResult) {
                state.audioContext = audioSetupResult.audioContext;
                state.analyser = audioSetupResult.analyser;
                state.source = audioSetupResult.source;
                state.dataArray = audioSetupResult.dataArray;

                startButton.disabled = !validatePatternSelection();
                overlayMessage.textContent = `Ready to play: ${file.name}`;
                console.log("Audio loaded and context ready:", file.name);
            } else {
                overlayMessage.textContent = "Error initializing audio processing. Please try another file or reload.";
                startButton.disabled = true;
            }
            loadingMessage.style.display = 'none';
        };
    } else {
        startButton.disabled = true;
        overlayMessage.textContent = "Upload an audio file and press Start!";
        if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioPlayer.src);
        }
        audioPlayer.src = '';
        closeAudioContext();
        state.audioContext = null;
        state.analyser = null;
        state.source = null;
        state.dataArray = null;
    }
}

function handleControlSchemeChange(event) {
    state.settings.controlScheme = event.target.value;
    console.log("Control Scheme changed to:", state.settings.controlScheme);
    if (state.settings.controlScheme !== 'wasd') {
        Object.keys(state.keys).forEach(key => state.keys[key] = false);
    }
}

function handleSettingChange(event) {
    const { id, value, type } = event.target;
    const parsedValue = type === 'range' ? parseFloat(value) : value;

    switch (id) {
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
            if (!state.gameRunning) {
                state.playerHealth = state.settings.startHealth;
                updateGameStatsUI();
                updateHealthVisuals();
            }
            break;
        case 'regen-rate-slider':
            state.settings.regenMultiplier = parsedValue;
            break;
    }
    updateSettingsDisplay();
}

function handlePatternSelectionChange(event) {
    if (event.target.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;
        setPatternEnabled(patternName, isEnabled);
        validatePatternSelection();
    }
}

export function updateSettingsDisplay() {
    const { settings } = state;
    const {
        difficultyValueSpan, bulletDensityValueSpan, patternComplexityValueSpan,
        startHealthValueSpan, regenRateValueSpan, playerHealthDisplay
    } = uiElements;

    if (difficultyValueSpan) difficultyValueSpan.textContent = settings.baseDifficulty.toFixed(1);
    if (bulletDensityValueSpan) bulletDensityValueSpan.textContent = settings.bulletDensity.toFixed(1);
    if (patternComplexityValueSpan) patternComplexityValueSpan.textContent = settings.patternComplexity.toFixed(1);
    if (startHealthValueSpan) startHealthValueSpan.textContent = settings.startHealth;
    if (regenRateValueSpan) regenRateValueSpan.textContent = settings.regenMultiplier.toFixed(1);

    if (playerHealthDisplay && !state.gameRunning) {
        playerHealthDisplay.textContent = state.playerHealth.toString();
    }
}

export function populatePatternList() {
    const { patternListElement } = uiElements;
    if (!patternListElement) return;

    patternListElement.innerHTML = '';
    availablePatterns.forEach(pattern => {
        const li = document.createElement('li');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `pattern-${pattern.name}`;
        checkbox.checked = pattern.enabled;
        checkbox.dataset.patternName = pattern.name;

        const label = document.createElement('label');
        label.htmlFor = `pattern-${pattern.name}`;
        label.textContent = pattern.label;

        li.appendChild(checkbox);
        li.appendChild(label);
        patternListElement.appendChild(li);
    });
    validatePatternSelection();
}

export function validatePatternSelection() {
    const { patternNoteElement, startButton, audioPlayer, loadingMessage } = uiElements;
    const enabledCount = getEnabledPatternNames().length;
    const isValid = enabledCount > 0;
    if (patternNoteElement) {
        patternNoteElement.style.color = isValid ? '' : 'rgb(255, 102, 102)';
        patternNoteElement.style.fontWeight = isValid ? '' : 'bold';
        if (isValid) {
            patternNoteElement.removeAttribute('style');
        }
    }
    if (startButton) {
        const audioReady = audioPlayer && audioPlayer.src && audioPlayer.readyState >= audioPlayer.HAVE_METADATA;
        const isLoading = loadingMessage && loadingMessage.style.display !== 'none';
        startButton.disabled = !isValid || !audioReady || isLoading;
    }
    return isValid;
}

export function updateUIForGameState(isHost) {
    const isGameRunning = state.gameRunning || state.room?.roomState?.gameRunning;

    setSettingsEnabled(isHost && !isGameRunning);

    if (uiElements.startButton) {
        if (isHost) {
            uiElements.startButton.textContent = isGameRunning ? 'Stop Game' : 'Start Game';
            validatePatternSelection();
        } else {
            uiElements.startButton.textContent = 'Waiting for Host...';
            uiElements.startButton.disabled = true;
        }
        uiElements.startButton.setAttribute('data-action', isGameRunning ? 'stop' : 'start');
    }
}

export function setSettingsEnabled(enabled) {
    const {
        difficultySlider, bulletDensitySlider, patternComplexitySlider,
        startHealthSlider, regenRateSlider, controlSchemeRadios,
        patternListElement, gameSettingsContainer, audioUpload
    } = uiElements;

    const elementsToToggle = [
        difficultySlider, bulletDensitySlider, patternComplexitySlider,
        startHealthSlider, regenRateSlider, audioUpload
    ];
    controlSchemeRadios?.forEach(radio => elementsToToggle.push(radio));
    patternListElement?.querySelectorAll('input[type="checkbox"]').forEach(cb => elementsToToggle.push(cb));

    elementsToToggle.forEach(el => { if (el) el.disabled = !enabled; });

    if (gameSettingsContainer) {
        gameSettingsContainer.style.opacity = enabled ? '1' : '0.6';
        gameSettingsContainer.style.pointerEvents = enabled ? 'auto' : 'none';
    }

    const uploadLabel = document.querySelector('label[for="audio-upload"]');
    if (uploadLabel) {
        if (!enabled) {
            uploadLabel.style.opacity = '0.6';
            uploadLabel.style.cursor = 'not-allowed';
            uploadLabel.style.pointerEvents = 'none';
        } else {
            uploadLabel.style.opacity = '1';
            uploadLabel.style.cursor = 'pointer';
            uploadLabel.style.pointerEvents = 'auto';
        }
    }
}

export function updateGameStatsUI() {
    const { timeSurvivedDisplay, intensityDisplay, playerHealthDisplay } = uiElements;
    const { elapsedTime, audioData, playerHealth } = state;

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = (audioData?.overallIntensity ?? 0).toFixed(2);
    if (playerHealthDisplay) playerHealthDisplay.textContent = Math.max(0, Math.round(playerHealth)).toString();
}

export function updateHealthVisuals() {
    const { gameContainer } = uiElements;
    const { playerHealth, maxHealth } = state;

    const VIGNETTE_MAX_BLUR = state.settings?.VIGNETTE_MAX_BLUR ?? 60;
    const VIGNETTE_MAX_SPREAD = state.settings?.VIGNETTE_MAX_SPREAD ?? 50;
    const VIGNETTE_MAX_ALPHA = state.settings?.VIGNETTE_MAX_ALPHA ?? 0.6;

    if (!gameContainer || maxHealth <= 0) {
        if (gameContainer) {
            gameContainer.style.setProperty('--vignette-blur', `0px`);
            gameContainer.style.setProperty('--vignette-spread', `0px`);
            gameContainer.style.setProperty('--vignette-alpha', '0');
        }
        return;
    }

    const healthRatio = Math.max(0, Math.min(1, playerHealth / maxHealth));
    const effectIntensity = Math.pow(1 - healthRatio, 1.5);

    const blur = effectIntensity * VIGNETTE_MAX_BLUR;
    const spread = effectIntensity * VIGNETTE_MAX_SPREAD;
    const alpha = effectIntensity * VIGNETTE_MAX_ALPHA;

    gameContainer.style.setProperty('--vignette-blur', `${blur.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-alpha', alpha.toFixed(2));
}

export function updateEnvironmentVisuals(deltaTime) {
    const { gameContainer } = uiElements;
    const { audioData, difficultyFactor, settings } = state;

    if (!audioData || !gameContainer) return;

    const { smoothedIntensity, smoothedBass, smoothedLowMid, smoothedHighMid, smoothedTreble } = audioData;
    const time = performance.now();

    const baseHue = settings.BACKGROUND_HUE_BASE ?? 0.6;
    const hueShiftFactor = settings.BACKGROUND_HUE_SHIFT_FACTOR ?? 0.1;
    const hueShift = (smoothedTreble - smoothedBass) * hueShiftFactor;

    const baseLightness = (settings.BACKGROUND_LIGHTNESS_BASE ?? 0.02) + difficultyFactor * (settings.BACKGROUND_LIGHTNESS_DIFFICULTY_FACTOR ?? 0.03);
    const pulseIntensity = settings.BACKGROUND_LIGHTNESS_PULSE_INTENSITY ?? 0.06;
    const pulseBass = settings.BACKGROUND_LIGHTNESS_PULSE_BASS ?? 0.08;
    const pulseLowMid = settings.BACKGROUND_LIGHTNESS_PULSE_LOWMID ?? 0.03;
    const pulseHighMid = settings.BACKGROUND_LIGHTNESS_PULSE_HIGHMID ?? 0.02;
    const speedBase = settings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASE ?? 0.006;
    const speedBass = settings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASS ?? 1.5;
    const speedLowMid = settings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_LOWMID ?? 0.5;

    const pulseLightness = (smoothedIntensity * pulseIntensity + smoothedBass * pulseBass + smoothedLowMid * pulseLowMid + smoothedHighMid * pulseHighMid)
                           * (1 + Math.sin(time * speedBase * (1 + smoothedBass * speedBass + smoothedLowMid * speedLowMid))) / 2;
    const targetLightness = Math.min(settings.BACKGROUND_LIGHTNESS_MAX ?? 0.35, baseLightness + pulseLightness);

    const currentColorStr = gameContainer.style.backgroundColor;
    let currentColor;
    try {
        currentColor = new THREE.Color(currentColorStr && CSS.supports('color', currentColorStr) ? currentColorStr : '#020204');
    } catch (e) {
        console.warn("Failed to parse background color:", currentColorStr, "Falling back to default.");
        currentColor = new THREE.Color('#020204');
    }

    const targetColor = new THREE.Color().setHSL(
        (baseHue + hueShift + 1.0) % 1.0,
        0.75,
        targetLightness
    );

    currentColor.lerp(targetColor, Math.min(1, settings.BACKGROUND_LERP_FACTOR ?? 10 * deltaTime));

    gameContainer.style.backgroundColor = currentColor.getStyle();

    if (state.ambientLight) {
        const intensityBase = settings.AMBIENT_LIGHT_INTENSITY_BASE ?? 0.7;
        const intensityFactor = settings.AMBIENT_LIGHT_INTENSITY_FACTOR ?? 0.5;
        const difficultyFactorLight = settings.AMBIENT_LIGHT_DIFFICULTY_FACTOR ?? 0.25;
        const targetAmbientIntensity = intensityBase + smoothedIntensity * intensityFactor + difficultyFactor * difficultyFactorLight;
        const lerpFactorLight = settings.AMBIENT_LIGHT_LERP_FACTOR ?? 3;

        state.ambientLight.intensity = THREE.MathUtils.lerp(state.ambientLight.intensity, targetAmbientIntensity, Math.min(1, lerpFactorLight * deltaTime));

        const trebleFactor = settings.AMBIENT_LIGHT_COLOR_TREBLE_FACTOR ?? 0.6;
        const lowMidFactor = settings.AMBIENT_LIGHT_COLOR_LOWMID_FACTOR ?? 0.4;
        const bassFactor = settings.AMBIENT_LIGHT_COLOR_BASS_FACTOR ?? 0.3;
        const ambientTargetColor = new THREE.Color(0x404060)
            .lerp(new THREE.Color(0x554070), smoothedTreble * trebleFactor)
            .lerp(new THREE.Color(0x405560), smoothedLowMid * lowMidFactor)
            .lerp(new THREE.Color(0x604050), smoothedBass * bassFactor);

        state.ambientLight.color.lerp(ambientTargetColor, Math.min(1, lerpFactorLight * deltaTime));
    }
}

export function showOverlay(message, showReplayOption = false) {
    const { overlay, overlayMessage, gameContainer, replayButton, startButton, audioUpload } = uiElements;

    if (overlay) overlay.style.display = 'flex';
    if (overlayMessage) overlayMessage.textContent = message;
    if (gameContainer) gameContainer.style.display = 'none';
    setSettingsEnabled(true);

    if (replayButton) {
        replayButton.style.display = (showReplayOption && state.replayData && state.replayData.length > 0) ? 'inline-flex' : 'none';
    }
    hideReplayControls();

    validatePatternSelection();
}

export function hideOverlay() {
    const { overlay, gameContainer, replayButton } = uiElements;
    if (overlay) overlay.style.display = 'none';
    if (gameContainer) gameContainer.style.display = 'block';
    setSettingsEnabled(false);
    if (replayButton) replayButton.style.display = 'none';
}

export function showReplayControls() {
    if (uiElements.replayControlsContainer) {
        uiElements.replayControlsContainer.style.display = 'flex';
    }
}

export function hideReplayControls() {
    if (uiElements.replayControlsContainer) {
        uiElements.replayControlsContainer.style.display = 'none';
    }
}

export function updatePlayerList(peers) {
    const { playerList, playerListSection } = uiElements;
    if (!playerList || !playerListSection) return;

    playerList.innerHTML = '';

    const playerIds = Object.keys(peers || {});

    if (playerIds.length === 0) {
        playerListSection.style.display = 'none';
        return;
    }

    playerListSection.style.display = 'block';

    playerIds.forEach(clientId => {
        const peer = peers[clientId];
        const presence = state.room?.presence[clientId] || {};
        const isSelf = clientId === state.clientId;
        const isCurrentHost = state.room?.roomState?.hostId === clientId;

        const li = document.createElement('li');
        li.dataset.clientId = clientId;

        const playerInfoDiv = document.createElement('div');
        playerInfoDiv.className = 'player-info';

        const avatar = document.createElement('img');
        avatar.src = peer.avatarUrl || 'default-avatar.png';
        avatar.alt = `${peer.username}'s avatar`;
        avatar.className = 'player-avatar';
        playerInfoDiv.appendChild(avatar);

        const usernameSpan = document.createElement('span');
        usernameSpan.className = 'player-username';
        usernameSpan.textContent = peer.username || 'Unnamed Player';
        if (isSelf) {
            usernameSpan.textContent += ' (You)';
            li.style.borderColor = 'var(--primary-color)';
        }
        playerInfoDiv.appendChild(usernameSpan);
        li.appendChild(playerInfoDiv);

        const statusDiv = document.createElement('div');
        statusDiv.className = 'player-status-container';

        if (isCurrentHost) {
            const hostSpan = document.createElement('span');
            hostSpan.className = 'player-status host';
            hostSpan.textContent = 'Host';
            statusDiv.appendChild(hostSpan);
        }

        let gameStatus = 'Lobby';
        let statusClass = 'lobby';
        if (state.gameRunning || state.room?.roomState?.gameRunning) {
            if (presence.dead) {
                gameStatus = 'Dead';
                statusClass = 'dead';
            } else if (presence.status === 'spectating') {
                gameStatus = 'Spectating';
                statusClass = 'spectator';
            } else if (presence.status === 'playing') {
                gameStatus = 'Playing';
                statusClass = 'playing';
            } else {
                gameStatus = 'Waiting';
                statusClass = 'waiting';
            }
        } else {
            if (presence.status === 'ready') {
                gameStatus = 'Ready';
                statusClass = 'ready';
            } else {
                gameStatus = 'In Lobby';
                statusClass = 'lobby';
            }
        }

        const statusSpan = document.createElement('span');
        statusSpan.className = `player-status ${statusClass}`;
        statusSpan.textContent = gameStatus;
        statusDiv.appendChild(statusSpan);

        li.appendChild(statusDiv);
        playerList.appendChild(li);
    });
}