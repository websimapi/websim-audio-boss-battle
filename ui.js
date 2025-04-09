// --- UI Interactions and Element Management ---
import * as THREE from 'three';
import { availablePatterns, setPatternEnabled, getEnabledPatternNames } from './config.js';
import { setupAudioContext as initializeAudio, closeAudioContext } from './audio.js';
import { state, startGame, stopGame, resetGameState, startReplay } from './game.js';
import { mpState, createLobby, joinLobby, leaveLobby, toggleReady, startMultiplayerGame, uploadMultiplayerAudio, sendChatMessage, addChatMessage } from './multiplayer.js';

// --- DOM Element References ---
// Make uiElements exportable so other modules could potentially access it if needed (though prefer passing elements)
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
        overlayMessage: document.getElementById('overlay').querySelector('p'),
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
    };
    // Add a check to ensure essential elements were found
    if (!uiElements.canvas || !uiElements.overlay || !uiElements.gameContainer || !uiElements.replayButton) {
        console.error("Essential UI elements (canvas, overlay, gameContainer, replayButton) not found! Check HTML IDs.");
    }
}

export function setupUIEventListeners() {
    if (!Object.keys(uiElements).length || !uiElements.canvas) { // Check for canvas as a proxy for initialization
        console.error("UI Elements not cached or essential elements missing. Call cacheUIElements() first.");
        return;
    }

    // Audio Upload
    uiElements.audioUpload?.addEventListener('change', handleAudioUpload);

    // Start Button
    uiElements.startButton?.addEventListener('click', () => {
         // Resume audio context if suspended (often required after user interaction)
        if (state.audioContext && state.audioContext.state === 'suspended') {
            state.audioContext.resume().then(() => {
                console.log("AudioContext resumed on Start.");
                startGame();
            }).catch(e => {
                console.error("Error resuming AudioContext:", e);
                alert("Could not resume audio. Please interact with the page (e.g., click) and try again.");
                stopGame("Audio Resume Failed");
            });
        } else {
            startGame();
        }
    });

    // Replay Button
    uiElements.replayButton?.addEventListener('click', () => {
        console.log("Replay button clicked");
         // Resume audio context if suspended (needed for replay audio too)
         if (state.audioContext && state.audioContext.state === 'suspended') {
             state.audioContext.resume().then(() => {
                 console.log("AudioContext resumed for Replay.");
                 startReplay();
             }).catch(e => {
                 console.error("Error resuming AudioContext for Replay:", e);
                 alert("Could not resume audio for replay. Please interact with the page (e.g., click) and try again.");
                 stopGame("Audio Resume Failed"); // Stop if audio can't resume
             });
         } else {
            startReplay();
         }
    });

    // Exit Replay Button
    uiElements.exitReplayButton?.addEventListener('click', () => {
        console.log("Exit Replay button clicked");
        stopGame("Replay Exited"); // Stop the game/replay loop
        // Ensure replay mode is explicitly turned off
        state.replayMode = false;
        hideReplayControls(); // Hide replay controls immediately
        // showOverlay is called by stopGame, which should handle showing the regular overlay
    });


    // Control Scheme Selection
    uiElements.controlSchemeRadios?.forEach(radio => {
        radio.addEventListener('change', handleControlSchemeChange);
    });

    // Settings Sliders
    uiElements.difficultySlider?.addEventListener('input', handleSettingChange);
    uiElements.bulletDensitySlider?.addEventListener('input', handleSettingChange);
    uiElements.patternComplexitySlider?.addEventListener('input', handleSettingChange);
    uiElements.startHealthSlider?.addEventListener('input', handleSettingChange);
    uiElements.regenRateSlider?.addEventListener('input', handleSettingChange);

    // Pattern Selection Checkboxes
    uiElements.patternListElement?.addEventListener('change', handlePatternSelectionChange);

    // Initial Population
    populatePatternList();
    updateSettingsDisplay();
    validatePatternSelection(); // Ensure button state is correct initially
    hideReplayControls(); // Ensure replay controls are hidden initially

    // Set up multiplayer event listeners
    setupMultiplayerEventListeners();
}

// --- Event Handlers ---

function handleAudioUpload(event) {
    const file = event.target.files[0];
    const { audioPlayer, loadingMessage, startButton, overlayMessage } = uiElements;

    if (!audioPlayer || !loadingMessage || !startButton || !overlayMessage) return;

    if (file) {
        loadingMessage.style.display = 'block';
        startButton.disabled = true;
        overlayMessage.textContent = "Loading audio...";

        // Clean up previous audio object URL
        if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioPlayer.src);
        }

        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;

        // Handle potential errors during loading metadata
        audioPlayer.onerror = (e) => {
            console.error("Audio loading error:", e);
            alert("Error loading audio file. It might be corrupted or an unsupported format.");
            loadingMessage.style.display = 'none';
            overlayMessage.textContent = "Error loading audio. Please try another file.";
            startButton.disabled = true;
            if (uiElements.audioUpload) uiElements.audioUpload.value = null;
            // Clean up blob URL on error too
            if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                URL.revokeObjectURL(audioPlayer.src);
                audioPlayer.src = '';
            }
            // Ensure audio context is reset if it failed during setup previously
             closeAudioContext();
             state.audioContext = null;
             state.analyser = null;
             state.source = null;
             state.dataArray = null;
        };

        // Setup audio context *after* metadata is loaded
        audioPlayer.onloadedmetadata = () => {
            // Attempt to setup/reuse the audio context
            const audioSetupResult = initializeAudio(audioPlayer, startButton, overlayMessage);

            if (audioSetupResult) {
                 // Update game state with the new context details
                state.audioContext = audioSetupResult.audioContext;
                state.analyser = audioSetupResult.analyser;
                state.source = audioSetupResult.source;
                state.dataArray = audioSetupResult.dataArray;

                startButton.disabled = !validatePatternSelection(); // Check pattern selection validity
                overlayMessage.textContent = `Ready to play: ${file.name}`;
                console.log("Audio loaded and context ready:", file.name);
            } else {
                // Handle failure in initializeAudio
                overlayMessage.textContent = "Error initializing audio processing. Please try another file or reload.";
                startButton.disabled = true;
            }
            loadingMessage.style.display = 'none';
        };

    } else {
        // No file selected
        startButton.disabled = true;
        overlayMessage.textContent = "Upload an audio file and press Start!";
        // Clean up if a file was previously loaded and then cancelled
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
    // Reset keyboard keys if switching away from WASD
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
            // If game isn't running, update player health immediately
            if (!state.gameRunning) {
                state.playerHealth = state.settings.startHealth;
                updateGameStatsUI(); // Update the stats display
                 updateHealthVisuals(); // Update vignette based on new max health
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
        validatePatternSelection(); // Re-validate after change
    }
}

// --- UI Update Functions ---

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

    // Update the main health display if it's visible (relevant before game start)
    // Use state.playerHealth which reflects changes from the slider immediately if game not running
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
    validatePatternSelection(); // Validate after populating
}

export function validatePatternSelection() {
    const { patternNoteElement, startButton, audioPlayer, loadingMessage } = uiElements;
    const enabledCount = getEnabledPatternNames().length; 
    const isValid = enabledCount > 0;
    if (patternNoteElement) {
        // Use style properties directly for reliable detection in CSS
        patternNoteElement.style.color = isValid ? '' : 'rgb(255, 102, 102)'; // Use a specific color value for CSS targeting
        patternNoteElement.style.fontWeight = isValid ? '' : 'bold';
        // Remove styles if valid to revert to CSS defaults
        if (isValid) {
            patternNoteElement.removeAttribute('style');
        }
    }
    if (startButton) {
         // Disable if patterns invalid OR audio not ready OR audio loading
         const audioReady = audioPlayer && audioPlayer.src && audioPlayer.readyState >= audioPlayer.HAVE_METADATA;
         const isLoading = loadingMessage && loadingMessage.style.display !== 'none'; // Check if NOT hidden
         startButton.disabled = !isValid || !audioReady || isLoading;
    }
    return isValid;
}

export function setSettingsEnabled(enabled) {
     const {
        difficultySlider, bulletDensitySlider, patternComplexitySlider,
        startHealthSlider, regenRateSlider, controlSchemeRadios,
        patternListElement, gameSettingsContainer, audioUpload
    } = uiElements;

    const elementsToToggle = [
        difficultySlider, bulletDensitySlider, patternComplexitySlider,
        startHealthSlider, regenRateSlider
    ];
    controlSchemeRadios?.forEach(radio => elementsToToggle.push(radio));
    patternListElement?.querySelectorAll('input[type="checkbox"]').forEach(cb => elementsToToggle.push(cb));
    if (audioUpload) elementsToToggle.push(audioUpload);

    elementsToToggle.forEach(el => { if (el) el.disabled = !enabled; });

    // Adjust opacity and pointer events for visual feedback
    if (gameSettingsContainer) {
        gameSettingsContainer.style.opacity = enabled ? '1' : '0.6';
        gameSettingsContainer.style.pointerEvents = enabled ? 'auto' : 'none';
    }
     // Make file upload label look disabled too
    const uploadLabel = document.querySelector('label[for="audio-upload"]');
    if (uploadLabel) {
        // Directly manipulate style for disabling look instead of relying on complex CSS selectors
        if (!enabled) {
            uploadLabel.style.opacity = '0.6';
            uploadLabel.style.cursor = 'not-allowed';
            uploadLabel.style.pointerEvents = 'none'; // Prevent clicks entirely
             // Add specific class for styling if needed, although direct style might be simpler here
            // uploadLabel.classList.add('disabled');
        } else {
            uploadLabel.style.opacity = '1';
            uploadLabel.style.cursor = 'pointer';
            uploadLabel.style.pointerEvents = 'auto';
            // uploadLabel.classList.remove('disabled');
        }
    }
}

export function updateGameStatsUI() {
     const { timeSurvivedDisplay, intensityDisplay, playerHealthDisplay } = uiElements;
     const { elapsedTime, audioData, playerHealth } = state;

     if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
     // Use raw intensity for display, smoothed for gameplay
     if (intensityDisplay) intensityDisplay.textContent = (audioData?.overallIntensity ?? 0).toFixed(2);
     // Ensure player health display shows the rounded value (regen rounds it)
     if (playerHealthDisplay) playerHealthDisplay.textContent = Math.max(0, Math.round(playerHealth)).toString();
}

export function showOverlay(message, showReplayOption = false) {
     const { overlay, overlayMessage, gameContainer, replayButton, startButton, audioUpload } = uiElements;
     const statusMessageElement = overlay?.querySelector('.status-message'); // Use specific class

     if (overlay) overlay.style.display = 'flex';
     if (statusMessageElement) statusMessageElement.textContent = message; // Update the correct paragraph
     if (gameContainer) gameContainer.style.display = 'none';
     setSettingsEnabled(true); // Enable settings when overlay is shown

     // Show/hide replay button based on flag and if data exists
     if (replayButton) {
         replayButton.style.display = (showReplayOption && state.replayData && state.replayData.length > 0) ? 'inline-flex' : 'none'; // Use inline-flex
     }
     hideReplayControls(); // Ensure replay controls are hidden when main overlay shows

     // Ensure start button state is correct based on audio readiness and pattern validity
     validatePatternSelection();
}

export function hideOverlay() {
     const { overlay, gameContainer, replayButton } = uiElements;
     if (overlay) overlay.style.display = 'none';
     if (gameContainer) gameContainer.style.display = 'block';
     setSettingsEnabled(false); // Disable settings when game starts
     if (replayButton) replayButton.style.display = 'none'; // Always hide replay button when overlay is hidden
}

// Functions to control replay UI visibility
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

    // Use defaults from config if not found in state.settings (though they should be)
    const VIGNETTE_MAX_BLUR = state.settings?.VIGNETTE_MAX_BLUR ?? 60;
    const VIGNETTE_MAX_SPREAD = state.settings?.VIGNETTE_MAX_SPREAD ?? 50;
    const VIGNETTE_MAX_ALPHA = state.settings?.VIGNETTE_MAX_ALPHA ?? 0.6;


    if (!gameContainer || maxHealth <= 0) {
        // If health/container invalid, ensure effect is off
        if (gameContainer) {
            gameContainer.style.setProperty('--vignette-blur', `0px`);
            gameContainer.style.setProperty('--vignette-spread', `0px`);
            gameContainer.style.setProperty('--vignette-alpha', '0');
        }
        return;
    }

    const healthRatio = Math.max(0, Math.min(1, playerHealth / maxHealth));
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
    const { audioData, difficultyFactor, settings } = state; 

    if (!audioData || !gameContainer) return;

    const { smoothedIntensity, smoothedBass, smoothedLowMid, smoothedHighMid, smoothedTreble } = audioData;
    const time = performance.now();

    // --- Background Color ---
    // Use settings from state or fallback to defaults from config.js if needed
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

    // Lerp color
    const lerpFactor = settings.BACKGROUND_LERP_FACTOR ?? 10;
    currentColor.lerp(targetColor, Math.min(1, lerpFactor * deltaTime)); 
    gameContainer.style.backgroundColor = currentColor.getStyle();

     // --- Ambient Light ---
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

// --- Multiplayer UI Functions ---

// Switch between singleplayer and multiplayer modes
export function switchGameMode(mode) {
    if (mode === 'singleplayer') {
        document.getElementById('singleplayer-controls').style.display = 'flex';
        document.getElementById('multiplayer-controls').style.display = 'none';
        document.getElementById('singleplayer-mode-btn').classList.add('active');
        document.getElementById('multiplayer-mode-btn').classList.remove('active');
    } else if (mode === 'multiplayer') {
        document.getElementById('singleplayer-controls').style.display = 'none';
        document.getElementById('multiplayer-controls').style.display = 'flex';
        document.getElementById('singleplayer-mode-btn').classList.remove('active');
        document.getElementById('multiplayer-mode-btn').classList.add('active');
    }
}

// Show multiplayer options (create/join lobby)
export function showMultiplayerOptions() {
    document.getElementById('lobby-actions').style.display = 'flex';
    document.getElementById('join-lobby-form').style.display = 'none';
    document.getElementById('lobby-details').style.display = 'none';
}

// Show join lobby form
export function showJoinLobbyForm() {
    document.getElementById('lobby-actions').style.display = 'none';
    document.getElementById('join-lobby-form').style.display = 'flex';
    document.getElementById('lobby-id-input').focus();
}

// Hide join lobby form
export function hideJoinLobbyForm() {
    document.getElementById('lobby-actions').style.display = 'flex';
    document.getElementById('join-lobby-form').style.display = 'none';
}

// Show lobby details
export function showLobbyDetails(lobbyId, isHost) {
    document.getElementById('lobby-actions').style.display = 'none';
    document.getElementById('join-lobby-form').style.display = 'none';
    document.getElementById('lobby-details').style.display = 'flex';
    document.getElementById('current-lobby-id').textContent = lobbyId;
    
    // Show/hide host controls
    document.getElementById('host-controls').style.display = isHost ? 'flex' : 'none';
    
    // Clear players list and chat
    document.getElementById('players-list').innerHTML = '';
    document.getElementById('chat-messages').innerHTML = '';
}

// Hide lobby details
export function hideLobbyDetails() {
    document.getElementById('lobby-details').style.display = 'none';
    showMultiplayerOptions();
}

// Update ready button
export function updateReadyButton(isReady) {
    const readyBtn = document.getElementById('ready-button');
    const readyStatus = document.getElementById('ready-status');
    
    if (isReady) {
        readyBtn.classList.add('ready');
        readyStatus.textContent = 'Ready!';
    } else {
        readyBtn.classList.remove('ready');
        readyStatus.textContent = 'Ready Up';
    }
}

// Update host controls visibility
export function updateHostControls(isHost) {
    document.getElementById('host-controls').style.display = isHost ? 'flex' : 'none';
}

// Show loading indicator
export function showLoadingIndicator(message = "Loading...") {
    const loadingMsg = document.getElementById('loading-message') || uiElements.loadingMessage;
    if (loadingMsg) {
        loadingMsg.querySelector('div').textContent = message;
        loadingMsg.style.display = 'flex';
    }
}

// Hide loading indicator
export function hideLoadingIndicator() {
    const loadingMsg = document.getElementById('loading-message') || uiElements.loadingMessage;
    if (loadingMsg) {
        loadingMsg.style.display = 'none';
    }
}

// Enable multiplayer start button
export function enableMultiplayerStartButton() {
    const startBtn = document.getElementById('mp-start-button');
    if (startBtn) {
        startBtn.disabled = false;
    }
}

// Show notification toast
export function showNotification(message, type = "info") {
    // Create notification element if it doesn't exist
    let notificationContainer = document.getElementById('notification-container');
    
    if (!notificationContainer) {
        notificationContainer = document.createElement('div');
        notificationContainer.id = 'notification-container';
        notificationContainer.style.position = 'fixed';
        notificationContainer.style.top = '20px';
        notificationContainer.style.right = '20px';
        notificationContainer.style.zIndex = '1000';
        document.body.appendChild(notificationContainer);
    }
    
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    
    // Style the notification
    notification.style.backgroundColor = type === 'error' ? 'rgba(255, 68, 68, 0.9)' : 
                                        type === 'success' ? 'rgba(68, 255, 136, 0.9)' :
                                        type === 'warning' ? 'rgba(255, 204, 0, 0.9)' : 
                                        'rgba(0, 234, 255, 0.9)';
    notification.style.color = '#fff';
    notification.style.padding = '12px 20px';
    notification.style.borderRadius = '5px';
    notification.style.marginBottom = '10px';
    notification.style.boxShadow = '0 3px 10px rgba(0, 0, 0, 0.2)';
    notification.style.transition = 'all 0.3s ease';
    notification.style.animation = 'fade-in 0.3s, fade-out 0.3s 2.7s';
    
    // Add to container
    notificationContainer.appendChild(notification);
    
    // Remove after 3 seconds
    setTimeout(() => {
        notification.style.opacity = '0';
        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 300);
    }, 3000);
}

// Show multiplayer display during gameplay
export function showMultiplayerDisplay() {
    const mpDisplay = document.getElementById('multiplayer-display');
    if (mpDisplay) {
        mpDisplay.style.display = 'block';
    }
}

// Hide multiplayer display
export function hideMultiplayerDisplay() {
    const mpDisplay = document.getElementById('multiplayer-display');
    if (mpDisplay) {
        mpDisplay.style.display = 'none';
    }
}

// Update multiplayer display with player data
export function updateMultiplayerDisplay(presence) {
    const mpDisplay = document.getElementById('multiplayer-display');
    const playersList = document.getElementById('mp-players-list');
    const playerCount = document.getElementById('player-count');
    
    if (!mpDisplay || !playersList || !playerCount) return;
    
    // Update player count
    const activePlayers = Object.values(presence).filter(p => !p.isSpectator && !p.dead).length;
    const spectators = Object.values(presence).filter(p => p.isSpectator || p.dead).length;
    
    playerCount.textContent = `Players: ${activePlayers}${spectators > 0 ? ` (${spectators} spectators)` : ''}`;
    
    // Clear and rebuild players list
    playersList.innerHTML = '';
    
    // Sort players: alive first, then spectators, then dead
    const sortedPlayers = Object.entries(mpState.room.peers)
        .sort(([idA, _a], [idB, _b]) => {
            const playerA = presence[idA] || {};
            const playerB = presence[idB] || {};
            
            // Alive players first
            if (!playerA.dead && !playerA.isSpectator && (playerB.dead || playerB.isSpectator)) return -1;
            if (!playerB.dead && !playerB.isSpectator && (playerA.dead || playerA.isSpectator)) return 1;
            
            // Then spectators
            if (playerA.isSpectator && playerB.dead) return -1;
            if (playerB.isSpectator && playerA.dead) return 1;
            
            return 0;
        });
    
    sortedPlayers.forEach(([clientId, peerInfo]) => {
        const playerData = presence[clientId] || {};
        const isHost = playerData.isHost || false;
        const isSelf = clientId === mpState.room.clientId;
        const isDead = playerData.dead || false;
        const isSpectator = playerData.isSpectator || false;
        
        const playerItem = document.createElement('li');
        playerItem.className = 'mp-player-item';
        playerItem.dataset.clientId = clientId;
        
        // Create avatar
        const avatarDiv = document.createElement('div');
        avatarDiv.className = 'mp-player-avatar';
        if (peerInfo.avatarUrl) {
            const avatarImg = document.createElement('img');
            avatarImg.src = peerInfo.avatarUrl;
            avatarImg.alt = peerInfo.username || 'Player';
            avatarDiv.appendChild(avatarImg);
        }
        
        // Create player info
        const infoDiv = document.createElement('div');
        infoDiv.className = 'mp-player-info';
        
        const nameSpan = document.createElement('span');
        nameSpan.className = 'mp-player-name';
        nameSpan.textContent = `${peerInfo.username || 'Player'}${isSelf ? ' (You)' : ''}${isHost ? ' [Host]' : ''}`;
        
        // Health bar
        const healthDiv = document.createElement('div');
        healthDiv.className = 'mp-player-health';
        
        const healthBar = document.createElement('div');
        healthBar.className = 'mp-player-health-bar';
        const healthPercent = Math.max(0, Math.min(100, ((playerData.health || 0) / state.maxHealth) * 100));
        healthBar.style.width = `${healthPercent}%`;
        
        // If player is dead, show dead status
        if (isDead) {
            healthBar.style.backgroundColor = 'var(--danger-color)';
            
            const deadSpan = document.createElement('span');
            deadSpan.className = 'mp-spectator';
            deadSpan.textContent = '(Dead)';
            infoDiv.appendChild(deadSpan);
        } else if (isSpectator) {
            healthBar.style.backgroundColor = 'var(--text-medium)';
            
            const spectatorSpan = document.createElement('span');
            spectatorSpan.className = 'mp-spectator';
            spectatorSpan.textContent = '(Spectator)';
            infoDiv.appendChild(spectatorSpan);
        }
        
        healthDiv.appendChild(healthBar);
        infoDiv.appendChild(nameSpan);
        infoDiv.appendChild(healthDiv);
        
        // Build player item
        playerItem.appendChild(avatarDiv);
        playerItem.appendChild(infoDiv);
        
        playersList.appendChild(playerItem);
    });
}

// Update a player's death status in the UI
export function updatePlayerDeathStatus(clientId) {
    const playerItem = document.querySelector(`.mp-player-item[data-clientId="${clientId}"]`);
    if (!playerItem) return;
    
    const healthBar = playerItem.querySelector('.mp-player-health-bar');
    if (healthBar) {
        healthBar.style.width = '0%';
        healthBar.style.backgroundColor = 'var(--danger-color)';
    }
    
    const infoDiv = playerItem.querySelector('.mp-player-info');
    if (infoDiv && !infoDiv.querySelector('.mp-spectator')) {
        const deadSpan = document.createElement('span');
        deadSpan.className = 'mp-spectator';
        deadSpan.textContent = '(Dead)';
        infoDiv.appendChild(deadSpan);
    }
}

// Set up multiplayer event listeners
export function setupMultiplayerEventListeners() {
    // Mode switching
    document.getElementById('singleplayer-mode-btn').addEventListener('click', () => {
        switchGameMode('singleplayer');
    });
    
    document.getElementById('multiplayer-mode-btn').addEventListener('click', () => {
        switchGameMode('multiplayer');
    });
    
    // Create lobby
    document.getElementById('create-lobby-btn').addEventListener('click', async () => {
        const success = await createLobby();
        if (!success) {
            showNotification("Failed to create lobby", "error");
        }
    });
    
    // Join lobby button
    document.getElementById('join-lobby-btn').addEventListener('click', () => {
        showJoinLobbyForm();
    });
    
    // Cancel join
    document.getElementById('cancel-join-btn').addEventListener('click', () => {
        hideJoinLobbyForm();
    });
    
    // Connect to lobby
    document.getElementById('connect-to-lobby-btn').addEventListener('click', async () => {
        const lobbyId = document.getElementById('lobby-id-input').value.trim();
        if (!lobbyId) {
            showNotification("Please enter a valid Lobby ID", "warning");
            return;
        }
        
        const success = await joinLobby(lobbyId);
        if (!success) {
            showNotification("Failed to join lobby. Check the Lobby ID", "error");
        }
    });
    
    // Leave lobby
    document.getElementById('leave-lobby-btn').addEventListener('click', () => {
        leaveLobby();
    });
    
    // Ready button
    document.getElementById('ready-button').addEventListener('click', () => {
        toggleReady();
    });
    
    // Multiplayer audio upload
    document.getElementById('mp-audio-upload').addEventListener('change', (event) => {
        const file = event.target.files[0];
        if (file) {
            uploadMultiplayerAudio(file);
        }
    });
    
    // Start multiplayer game
    document.getElementById('mp-start-button').addEventListener('click', async () => {
        const success = await startMultiplayerGame();
        if (!success) {
            showNotification("Failed to start game", "error");
        }
    });
    
    // Settings button
    document.getElementById('mp-settings-button').addEventListener('click', () => {
        const settingsSection = document.getElementById('game-settings');
        if (settingsSection.style.display === 'none') {
            settingsSection.style.display = 'flex';
            document.getElementById('mp-settings-button').textContent = 'Hide Settings';
        } else {
            settingsSection.style.display = 'none';
            document.getElementById('mp-settings-button').textContent = 'Game Settings';
        }
    });
    
    // Chat input
    document.getElementById('send-chat-btn').addEventListener('click', () => {
        const chatInput = document.getElementById('chat-input');
        if (chatInput.value.trim()) {
            sendChatMessage(chatInput.value);
            chatInput.value = '';
        }
    });
    
    document.getElementById('chat-input').addEventListener('keypress', (event) => {
        if (event.key === 'Enter') {
            const chatInput = document.getElementById('chat-input');
            if (chatInput.value.trim()) {
                sendChatMessage(chatInput.value);
                chatInput.value = '';
            }
        }
    });
}