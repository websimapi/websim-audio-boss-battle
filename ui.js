// --- UI Interactions and Element Management ---
import * as THREE from 'three';
import { availablePatterns, setPatternEnabled, getEnabledPatternNames, defaultSettings } from './config.js';
import { setupAudioContext as initializeAudio, closeAudioContext } from './audio.js';
import { state, hostStartGame, stopGame } from './game.js'; 
import { seededRandom } from './utils.js'; 

// --- DOM Element References ---
export let uiElements = {};

export function cacheUIElements() {
    uiElements = {
        canvas: document.getElementById('game-canvas'),
        audioUpload: document.getElementById('audio-upload'),
        audioUploadLabel: document.querySelector('label[for="audio-upload"]'), 
        startButton: document.getElementById('start-button'),
        replayButton: document.getElementById('replay-button'),
        audioPlayer: document.getElementById('audio-player'),
        timeSurvivedDisplay: document.getElementById('time-survived'),
        intensityDisplay: document.getElementById('intensity'),
        playerHealthDisplay: document.getElementById('player-health'),
        gameContainer: document.getElementById('game-container'),
        overlay: document.getElementById('overlay'),
        loadingMessage: document.getElementById('loading-message'),
        overlayMessage: document.getElementById('overlay').querySelector('.status-message'), 
        controlSchemeRadios: document.querySelectorAll('input[name="control-scheme"]'),
        patternListElement: document.getElementById('pattern-list'),
        patternNoteElement: document.querySelector('.pattern-note'),

        // Settings Elements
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

        // Replay Elements
        replayControlsContainer: document.getElementById('replay-controls'),
        exitReplayButton: document.getElementById('exit-replay-button'),

        // Multiplayer Elements
        lobbyContainer: document.getElementById('lobby-container'),
        lobbyPlayersList: document.getElementById('lobby-players'),
        lobbyInstructions: document.getElementById('lobby-instructions'),
        playerCountDisplay: document.getElementById('player-count'),
        spectatorCountDisplay: document.getElementById('spectator-count'),
        spectatorMessage: document.getElementById('spectator-message'),
    };
    if (!uiElements.canvas || !uiElements.overlay || !uiElements.gameContainer || !uiElements.lobbyContainer) {
        console.error("Essential UI elements not found! Check HTML IDs.");
    }
}

export function setupUIEventListeners() {
    if (!Object.keys(uiElements).length || !uiElements.canvas) {
        console.error("UI Elements not cached or essential elements missing.");
        return;
    }

    // Audio Upload (Host Only)
    uiElements.audioUpload?.addEventListener('change', handleAudioUpload); 

    // Start Button (Host Only)
    uiElements.startButton?.addEventListener('click', () => {
        if (state.isHost) {
            if (state.audioContext && state.audioContext.state === 'suspended') {
                state.audioContext.resume().then(() => {
                    console.log("AudioContext resumed on Start button click.");
                    hostStartGame(); 
                }).catch(e => {
                    console.error("Error resuming AudioContext:", e);
                    alert("Could not resume audio. Please interact with the page and try again.");
                });
            } else {
                 hostStartGame();
            }
        }
    });

    // Replay Button (Functionality TBD in multiplayer context)
    uiElements.replayButton?.addEventListener('click', () => {
        console.warn("Replay button clicked - functionality TBD for multiplayer.");
    });

    // Exit Replay Button (Functionality TBD)
    uiElements.exitReplayButton?.addEventListener('click', () => {
        console.log("Exit Replay button clicked");
        stopGame("Replay Exited"); 
        state.replayMode = false;
        hideReplayControls();
    });

    // Control Scheme Selection (Local Preference)
    uiElements.controlSchemeRadios?.forEach(radio => {
        radio.addEventListener('change', handleControlSchemeChange); 
    });

    // Settings Sliders & Patterns (Host Only Interaction)
    uiElements.difficultySlider?.addEventListener('input', handleSettingChange);
    uiElements.bulletDensitySlider?.addEventListener('input', handleSettingChange);
    uiElements.patternComplexitySlider?.addEventListener('input', handleSettingChange);
    uiElements.startHealthSlider?.addEventListener('input', handleSettingChange);
    uiElements.regenRateSlider?.addEventListener('input', handleSettingChange);
    uiElements.patternListElement?.addEventListener('change', handlePatternSelectionChange);

    // Initial Population
    populatePatternList(); 
    updateSettingsDisplay(); 
    validatePatternSelection(); 
    hideReplayControls();
}

// --- Event Handlers ---

async function handleAudioUpload(event) {
    if (!state.isHost) return; 

    const file = event.target.files[0];
    const { audioPlayer, loadingMessage, startButton, overlayMessage } = uiElements;

    if (!audioPlayer || !loadingMessage || !startButton || !overlayMessage) return;

    if (file) {
        loadingMessage.style.display = 'inline-flex'; 
        startButton.disabled = true;
        overlayMessage.textContent = "Uploading & processing audio...";

        try {
            const uploadedUrl = await websim.upload(file);
            console.log("Audio uploaded successfully:", uploadedUrl);

            state.room.updateRoomState({ audioUrl: uploadedUrl });

            audioPlayer.src = uploadedUrl;

            audioPlayer.onerror = (e) => { 
                 console.error("Audio loading error (host):", e);
                 alert("Error loading audio file. It might be corrupted or an unsupported format.");
                 loadingMessage.style.display = 'none';
                 overlayMessage.textContent = "Error loading audio. Please try another file.";
                 startButton.disabled = true;
                 state.room.updateRoomState({ audioUrl: null }); 
                 if (uiElements.audioUpload) uiElements.audioUpload.value = null;
                 closeAudioContext();
                 state.audioContext = null; state.analyser = null; state.source = null; state.dataArray = null;
            };

            audioPlayer.onloadedmetadata = () => {
                const audioSetupResult = initializeAudio(audioPlayer, startButton, overlayMessage);
                if (audioSetupResult) {
                    state.audioContext = audioSetupResult.audioContext;
                    state.analyser = audioSetupResult.analyser;
                    state.source = audioSetupResult.source;
                    state.dataArray = audioSetupResult.dataArray;
                    startButton.disabled = !validatePatternSelection(); 
                    overlayMessage.textContent = `Audio Ready: ${file.name}. Start when ready.`;
                    console.log("Host audio loaded and context ready:", file.name);
                } else {
                    overlayMessage.textContent = "Error initializing host audio processing.";
                    startButton.disabled = true;
                    state.room.updateRoomState({ audioUrl: null }); 
                }
                loadingMessage.style.display = 'none';
            };

        } catch (error) {
            console.error('Error uploading file:', error);
            alert(`Failed to upload audio: ${error.message}`);
            loadingMessage.style.display = 'none';
            overlayMessage.textContent = "Audio upload failed. Please try again.";
            startButton.disabled = true;
            if (uiElements.audioUpload) uiElements.audioUpload.value = null;
            state.room.updateRoomState({ audioUrl: null });
        }

    } else {
        startButton.disabled = true;
        overlayMessage.textContent = "Host needs to upload an audio file.";
        state.room.updateRoomState({ audioUrl: null }); 
        closeAudioContext();
        state.audioContext = null; state.analyser = null; state.source = null; state.dataArray = null;
    }
}

function handleControlSchemeChange(event) {
    state.settings.controlScheme = event.target.value; 
    console.log("Local Control Scheme changed to:", state.settings.controlScheme);
    if (state.settings.controlScheme !== 'wasd') {
         Object.keys(state.keys).forEach(key => state.keys[key] = false);
    }
}

function handleSettingChange(event) {
    if (!state.isHost || state.gameStatus !== 'lobby') return; 

    const { id, value, type } = event.target;
    const parsedValue = type === 'range' ? parseFloat(value) : value;
    let settingChanged = false;

    switch (id) {
        case 'difficulty-slider':
            if (state.settings.baseDifficulty !== parsedValue) {
                 state.settings.baseDifficulty = parsedValue;
                 settingChanged = true;
            }
            break;
        case 'bullet-density-slider':
             if (state.settings.bulletDensity !== parsedValue) {
                 state.settings.bulletDensity = parsedValue;
                 settingChanged = true;
             }
            break;
        case 'pattern-complexity-slider':
            if (state.settings.patternComplexity !== parsedValue) {
                 state.settings.patternComplexity = parsedValue;
                 settingChanged = true;
             }
            break;
        case 'start-health-slider':
            const intValue = parseInt(value);
             if (state.settings.startHealth !== intValue) {
                 state.settings.startHealth = intValue;
                 state.maxHealth = state.settings.startHealth; 
                 settingChanged = true;
             }
            break;
        case 'regen-rate-slider':
            if (state.settings.regenMultiplier !== parsedValue) {
                 state.settings.regenMultiplier = parsedValue;
                 settingChanged = true;
             }
            break;
    }

    updateSettingsDisplay(); 

    if (settingChanged) {
        console.log("Host updating gameSettings in room state:", state.settings);
        state.room.updateRoomState({ gameSettings: { ...state.settings } }); 
    }
}

function handlePatternSelectionChange(event) {
     if (!state.isHost || state.gameStatus !== 'lobby') {
         if (event.target.type === 'checkbox') {
             event.target.checked = !event.target.checked;
         }
         return;
     }

    if (event.target.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;
        setPatternEnabled(patternName, isEnabled); 
        validatePatternSelection(); 

        console.log("Host updating gameSettings (patterns changed):", state.settings);
        state.room.updateRoomState({ gameSettings: { ...state.settings } });
    }
}

// --- UI Update Functions ---

export function updateSettingsDisplay() {
    const { settings } = state;
    const {
        difficultySlider, bulletDensitySlider, patternComplexitySlider, startHealthSlider, regenRateSlider,
        difficultyValueSpan, bulletDensityValueSpan, patternComplexityValueSpan,
        startHealthValueSpan, regenRateValueSpan
    } = uiElements;

    if (difficultyValueSpan) difficultyValueSpan.textContent = settings.baseDifficulty.toFixed(1);
    if (bulletDensityValueSpan) bulletDensityValueSpan.textContent = settings.bulletDensity.toFixed(1);
    if (patternComplexityValueSpan) patternComplexityValueSpan.textContent = settings.patternComplexity.toFixed(1);
    if (startHealthValueSpan) startHealthValueSpan.textContent = settings.startHealth;
    if (regenRateValueSpan) regenRateValueSpan.textContent = settings.regenMultiplier.toFixed(1);

    if (difficultySlider && parseFloat(difficultySlider.value) !== settings.baseDifficulty) difficultySlider.value = settings.baseDifficulty;
    if (bulletDensitySlider && parseFloat(bulletDensitySlider.value) !== settings.bulletDensity) bulletDensitySlider.value = settings.bulletDensity;
    if (patternComplexitySlider && parseFloat(patternComplexitySlider.value) !== settings.patternComplexity) patternComplexitySlider.value = settings.patternComplexity;
    if (startHealthSlider && parseInt(startHealthSlider.value) !== settings.startHealth) startHealthSlider.value = settings.startHealth;
    if (regenRateSlider && parseFloat(regenRateSlider.value) !== settings.regenMultiplier) regenRateSlider.value = settings.regenMultiplier;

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
        const configPattern = availablePatterns.find(p => p.name === pattern.name);
        checkbox.checked = configPattern ? configPattern.enabled : false;
        checkbox.dataset.patternName = pattern.name;
        checkbox.disabled = !state.isHost || state.gameStatus !== 'lobby'; 

        const label = document.createElement('label');
        label.htmlFor = `pattern-${pattern.name}`;
        label.textContent = pattern.label;
        if (checkbox.disabled) {
             li.style.opacity = '0.6';
             li.style.pointerEvents = 'none';
             label.style.cursor = 'not-allowed';
        }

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
        if (isValid) patternNoteElement.removeAttribute('style');
    }

    if (startButton && state.isHost) {
         const audioUrl = state.room.roomState?.audioUrl; 
         const audioReady = !!audioUrl;
         const isLoading = loadingMessage && loadingMessage.style.display !== 'none';
         startButton.disabled = !isValid || !audioReady || isLoading;
    } else if (startButton && !state.isHost) {
         startButton.disabled = true; 
    }

    return isValid;
}

export function setHostControlsEnabled(enabled) {
     const {
        audioUpload, audioUploadLabel, startButton,
        gameSettingsContainer, patternListElement
    } = uiElements;

    if (audioUpload) audioUpload.style.display = enabled ? 'none' : 'none'; 
    if (audioUploadLabel) audioUploadLabel.style.display = enabled ? 'inline-flex' : 'none';
    if (startButton) startButton.style.display = enabled ? 'inline-flex' : 'none';
    if (gameSettingsContainer) gameSettingsContainer.style.display = enabled ? 'flex' : 'none';

    if (gameSettingsContainer && gameSettingsContainer.style.display !== 'none') {
         const elementsToToggle = [
             uiElements.difficultySlider, uiElements.bulletDensitySlider, uiElements.patternComplexitySlider,
             uiElements.startHealthSlider, uiElements.regenRateSlider
         ];
         patternListElement?.querySelectorAll('input[type="checkbox"]').forEach(cb => elementsToToggle.push(cb));
         elementsToToggle.forEach(el => { if (el) el.disabled = !enabled; }); 

         patternListElement?.querySelectorAll('li').forEach(li => {
             const cb = li.querySelector('input[type="checkbox"]');
             if (cb && cb.disabled) {
                 li.style.opacity = '0.6';
                 li.style.pointerEvents = 'none';
                 li.querySelector('label').style.cursor = 'not-allowed';
             } else {
                  li.style.opacity = '1';
                  li.style.pointerEvents = 'auto';
                  li.querySelector('label').style.cursor = 'pointer';
             }
         });
     }

     validatePatternSelection(); 
}

export function updateGameStatsUI() {
     const { timeSurvivedDisplay, intensityDisplay, playerHealthDisplay } = uiElements;
     const { elapsedTime, audioData, playerHealth } = state; 

     if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
     if (intensityDisplay) intensityDisplay.textContent = (audioData?.overallIntensity ?? 0).toFixed(2);
     if (playerHealthDisplay) playerHealthDisplay.textContent = Math.max(0, Math.round(playerHealth)).toString();
}

export function updatePlayerCounts(playerCount, spectatorCount) {
    const { playerCountDisplay, spectatorCountDisplay } = uiElements;
    if (playerCountDisplay) playerCountDisplay.textContent = playerCount.toString();
    if (spectatorCountDisplay) spectatorCountDisplay.textContent = spectatorCount.toString();
}

export function updateOverlayStatus(message) {
     const { overlayMessage } = uiElements;
     if (overlayMessage && state.overlay?.style.display !== 'none') { 
         overlayMessage.textContent = message;
     }
}

export function showOverlay(message, showReplay = false) { 
     const { overlay, overlayMessage, gameContainer, replayButton, lobbyContainer, gameSettingsContainer } = uiElements;

     if (overlay) overlay.style.display = 'flex';
     if (overlayMessage) overlayMessage.textContent = message;
     if (gameContainer) gameContainer.style.display = 'none';

     if (lobbyContainer) {
         lobbyContainer.style.display = state.gameStatus === 'lobby' ? 'block' : 'none';
     }
     if (gameSettingsContainer) {
         gameSettingsContainer.style.display = (state.isHost && state.gameStatus === 'lobby') ? 'flex' : 'none';
     }

     setHostControlsEnabled(state.isHost && state.gameStatus === 'lobby');

     if (replayButton) {
         replayButton.style.display = showReplay ? 'inline-flex' : 'none';
     }

     hideReplayControls();
     toggleSpectatorMessage(false); 
}

export function hideOverlay() {
     const { overlay, gameContainer, lobbyContainer, gameSettingsContainer } = uiElements;
     if (overlay) overlay.style.display = 'none';
     if (gameContainer) gameContainer.style.display = 'block';
     if (lobbyContainer) lobbyContainer.style.display = 'none';
     if (gameSettingsContainer) gameSettingsContainer.style.display = 'none';
}

export function updateLobbyUI(peers, presence, roomState) {
    const { lobbyPlayersList, lobbyInstructions } = uiElements;
    if (!lobbyPlayersList || !lobbyInstructions) return;

    lobbyPlayersList.innerHTML = ''; 

    if (!peers || Object.keys(peers).length === 0) {
        lobbyInstructions.textContent = "You are the first one here!";
        return;
    }

    const hostId = roomState?.hostClientId;

    Object.values(peers).forEach(peer => {
        const peerPresence = presence[peer.id] || {};
        const li = document.createElement('li');
        li.dataset.clientId = peer.id;

        const img = document.createElement('img');
        img.src = peer.avatarUrl || 'default-avatar.png'; 
        img.alt = 'Avatar';
        img.width = 30;
        img.height = 30;
        img.style.borderRadius = '50%';
        img.style.border = `2px solid ${peer.id === hostId ? 'var(--accent-color)' : 'var(--text-dark)'}`; 

        const nameSpan = document.createElement('span');
        nameSpan.textContent = peer.username;
        nameSpan.style.flexGrow = '1';
        nameSpan.style.marginLeft = '10px';
        nameSpan.style.fontWeight = peer.id === state.clientId ? 'bold' : 'normal'; 

        const statusSpan = document.createElement('span');
        statusSpan.style.fontSize = '0.8em';
        statusSpan.style.color = 'var(--text-medium)';

        if (peer.id === hostId) {
            statusSpan.textContent = '(Host)';
            statusSpan.style.color = 'var(--accent-color)';
        } else {
             statusSpan.textContent = '';
        }

        li.appendChild(img);
        li.appendChild(nameSpan);
        li.appendChild(statusSpan);
        lobbyPlayersList.appendChild(li);
    });

    if (state.isHost) {
        const audioReady = !!roomState?.audioUrl;
        if (!audioReady) {
             lobbyInstructions.textContent = "Upload an audio file to begin.";
        } else if (getEnabledPatternNames().length === 0) {
            lobbyInstructions.textContent = "Enable at least one pattern.";
        } else {
             lobbyInstructions.textContent = "You are the host. Start the game when ready.";
        }
    } else {
        lobbyInstructions.textContent = "Waiting for the host to start the game...";
    }
}

export function toggleSpectatorMessage(show) {
     const { spectatorMessage } = uiElements;
     if (spectatorMessage) {
         spectatorMessage.style.display = show ? 'flex' : 'none';
     }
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

export function updateHealthVisuals() {
    const { gameContainer } = uiElements;
    const { playerHealth, maxHealth } = state;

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

    const blur = effectIntensity * 60;
    const spread = effectIntensity * 50;
    const alpha = effectIntensity * 0.6;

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

    currentColor.lerp(targetColor, Math.min(1, 10 * deltaTime)); 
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