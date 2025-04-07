// --- UI Interactions and Element Management ---
import { availablePatterns, setPatternEnabled, getEnabledPatternNames } from './config.js';
import { setupAudioContext as initializeAudio, closeAudioContext } from './audio.js';
import { state, startGame, stopGame, resetGameState } from './game.js';

// --- DOM Element References ---
// Export uiElements so game.js can access it if needed, but primarily managed here
export let uiElements = {};

export function cacheUIElements() {
    const overlayElement = document.getElementById('overlay'); // Get overlay first

    uiElements = {
        canvas: document.getElementById('game-canvas'),
        audioUpload: document.getElementById('audio-upload'),
        startButton: document.getElementById('start-button'),
        audioPlayer: document.getElementById('audio-player'),
        timeSurvivedDisplay: document.getElementById('time-survived'),
        intensityDisplay: document.getElementById('intensity'),
        playerHealthDisplay: document.getElementById('player-health'),
        gameContainer: document.getElementById('game-container'),
        overlay: overlayElement, // Use the variable
        loadingMessage: document.getElementById('loading-message'),
        overlayMessage: overlayElement ? overlayElement.querySelector('p') : null, // Safely query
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
    };

    // Add checks for critical elements and log errors if they fail
    let criticalElementMissing = false;
    if (!uiElements.gameContainer) {
        console.error("Initialization Error: Could not find required element #game-container in the DOM.");
        criticalElementMissing = true;
    }
    if (!uiElements.canvas) {
        console.error("Initialization Error: Could not find required element #game-canvas in the DOM.");
        criticalElementMissing = true;
    }
    if (!uiElements.overlay) {
        // Less critical for core rendering, but UI will break
        console.error("Initialization Warning: Could not find required element #overlay in the DOM.");
    }
     if (!uiElements.startButton) {
        console.warn("Initialization Warning: Could not find #start-button.");
     }
      if (!uiElements.audioPlayer) {
        console.warn("Initialization Warning: Could not find #audio-player.");
     }
     if (!uiElements.overlayMessage) {
        // This is less critical, but good to know
        console.warn("Initialization Warning: Could not find 'p' element within #overlay for messages.");
    }

    // If critical elements are missing, prevent further initialization potentially?
    // For now, just logging is sufficient to identify the problem.
}

export function setupUIEventListeners() {
    // Check if elements cache is populated, wait slightly if not (though should be)
    if (!Object.keys(uiElements).length) {
        console.warn("UI Elements not cached when setupUIEventListeners called. Retrying shortly...");
        // This is a fallback, ideally cacheUIElements runs before this.
        setTimeout(setupUIEventListeners, 100);
        return;
    }
     // Add null checks before adding listeners
    uiElements.audioUpload?.addEventListener('change', handleAudioUpload);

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
        } else if (!state.audioContext && uiElements.audioPlayer?.src) {
            // Attempt to init audio context if not present but audio is loaded
            console.warn("AudioContext not initialized, attempting now...");
            handleAudioUpload({ target: { files: [null] }}); // Re-trigger handler logic slightly
            // Might need a better way to re-init context on start click if needed
            alert("Audio context wasn't ready. Please try starting again.");

        } else if (state.audioContext) {
             startGame();
        } else {
            alert("Please upload an audio file first.");
        }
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
}

// --- Event Handlers ---

function handleAudioUpload(event) {
    // Use a placeholder if event.target.files isn't available (e.g., manual trigger)
    const file = event?.target?.files?.[0];
    const { audioPlayer, loadingMessage, startButton, overlayMessage } = uiElements;

    // Check required UI elements exist
    if (!audioPlayer || !loadingMessage || !startButton || !overlayMessage) {
        console.error("Cannot handle audio upload: Required UI elements missing.");
        if (overlayMessage) overlayMessage.textContent = "UI Error. Please reload.";
        return;
    }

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

                startButton.disabled = !validatePatternSelection();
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
        // No file selected or triggered manually without a file
        if (event?.target?.files) { // Only reset if it was a user action clearing the input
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
        } else if (!audioPlayer.src) {
            // If called manually and no src exists, keep button disabled
             startButton.disabled = true;
             overlayMessage.textContent = "Upload an audio file and press Start!";
        } else {
            // If called manually but src *does* exist, maybe enable start button
             startButton.disabled = !validatePatternSelection();
             overlayMessage.textContent = `Audio loaded. Adjust settings and Start.`;
        }

    }
}

function handleControlSchemeChange(event) {
    if (!event?.target) return;
    state.settings.controlScheme = event.target.value;
    console.log("Control Scheme changed to:", state.settings.controlScheme);
    // Reset keyboard keys if switching away from WASD
    if (state.settings.controlScheme !== 'wasd') {
         Object.keys(state.keys).forEach(key => state.keys[key] = false);
    }
}

function handleSettingChange(event) {
     if (!event?.target) return;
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
            // Update maxHealth directly here when startHealth changes
            state.maxHealth = state.settings.startHealth;
            break; // Ensure break was here
        case 'regen-rate-slider':
            state.settings.regenMultiplier = parsedValue;
            break;
    }
    updateSettingsDisplay();
}

function handlePatternSelectionChange(event) {
    if (event?.target?.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;
        setPatternEnabled(patternName, isEnabled);
        validatePatternSelection(); // Re-validate start button status
    }
}

// --- UI Update Functions ---

export function updateSettingsDisplay() {
    const { settings } = state;
    const {
        difficultyValueSpan, bulletDensityValueSpan, patternComplexityValueSpan,
        startHealthValueSpan, regenRateValueSpan, playerHealthDisplay
    } = uiElements;

    // Add null checks for safety
    if (difficultyValueSpan) difficultyValueSpan.textContent = settings.baseDifficulty.toFixed(1);
    if (bulletDensityValueSpan) bulletDensityValueSpan.textContent = settings.bulletDensity.toFixed(1);
    if (patternComplexityValueSpan) patternComplexityValueSpan.textContent = settings.patternComplexity.toFixed(1);
    if (startHealthValueSpan) startHealthValueSpan.textContent = settings.startHealth.toString(); // Use toString()
    if (regenRateValueSpan) regenRateValueSpan.textContent = settings.regenMultiplier.toFixed(1);

    // Update the main health display if it's visible (relevant before game start)
    // Check if game is NOT running before updating this based on settings
    if (!state.gameRunning && playerHealthDisplay) {
        playerHealthDisplay.textContent = settings.startHealth.toString();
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
    const enabledCount = getEnabledPatternNames().length; // Use getter function
    const isValid = enabledCount > 0;

    if (patternNoteElement) {
        patternNoteElement.style.color = isValid ? '#999' : '#ff6666'; // Indicate error state more clearly
        patternNoteElement.style.fontWeight = isValid ? 'normal' : 'bold';
    }

    let disableStart = true; // Start assuming disabled
    if (isValid && audioPlayer?.src && audioPlayer.readyState >= 2 && loadingMessage?.style.display !== 'block') {
        // HAVE_CURRENT_DATA (2) or more means enough data to play has loaded
        disableStart = false;
    }

    if (startButton) {
         startButton.disabled = disableStart;
    }
    // Log state for debugging validation
    // console.log(`Validation: ValidPatterns=${isValid}, AudioSrc=${!!audioPlayer?.src}, AudioReadyState=${audioPlayer?.readyState}, Loading=${loadingMessage?.style.display === 'block'} => Start Disabled: ${disableStart}`);
    return isValid;
}

export function setSettingsEnabled(enabled) {
     const {
        difficultySlider, bulletDensitySlider, patternComplexitySlider,
        startHealthSlider, regenRateSlider, controlSchemeRadios,
        patternListElement, gameSettingsContainer, audioUpload
    } = uiElements;

    // Ensure elements exist before trying to disable/enable
    const elementsToToggle = [
        difficultySlider, bulletDensitySlider, patternComplexitySlider,
        startHealthSlider, regenRateSlider, audioUpload
    ].filter(el => el); // Filter out null elements

    controlSchemeRadios?.forEach(radio => elementsToToggle.push(radio));
    patternListElement?.querySelectorAll('input[type="checkbox"]').forEach(cb => elementsToToggle.push(cb));

    elementsToToggle.forEach(el => { el.disabled = !enabled; });

    // Adjust opacity and pointer events for visual feedback
    if (gameSettingsContainer) {
        gameSettingsContainer.style.opacity = enabled ? '1' : '0.6';
        gameSettingsContainer.style.pointerEvents = enabled ? 'auto' : 'none';
    }
     // Make file upload label look disabled too
    const uploadLabel = document.querySelector('label[for="audio-upload"]');
    if (uploadLabel) {
        uploadLabel.style.opacity = enabled ? '1' : '0.6';
        uploadLabel.style.cursor = enabled ? 'pointer' : 'not-allowed';
         // Prevent clicking the label from triggering the input when disabled
         // Use a more robust way to prevent click if needed, but style is often enough
        // if (!enabled) {
        //     uploadLabel.onclick = (e) => e.preventDefault();
        // } else {
        //     uploadLabel.onclick = null;
        // }
    }
}

export function updateGameStatsUI() {
     const { timeSurvivedDisplay, intensityDisplay, playerHealthDisplay } = uiElements;
     const { elapsedTime, audioData, playerHealth } = state;

     // Add checks for elements before updating
     if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
     if (intensityDisplay) intensityDisplay.textContent = (audioData?.overallIntensity ?? 0).toFixed(2);
     if (playerHealthDisplay) playerHealthDisplay.textContent = Math.max(0, Math.round(playerHealth)).toString();
}

export function showOverlay(message) {
     const { overlay, overlayMessage, gameContainer } = uiElements;
     // Check elements exist
     if (overlay) overlay.style.display = 'flex';
     if (overlayMessage) overlayMessage.textContent = message;
     if (gameContainer) gameContainer.style.display = 'none';
     setSettingsEnabled(true);
     validatePatternSelection(); // Re-validate start button based on current state
}

export function hideOverlay() {
     const { overlay, gameContainer } = uiElements;
     // Check elements exist
     if (overlay) overlay.style.display = 'none';
     if (gameContainer) gameContainer.style.display = 'block';
     setSettingsEnabled(false); // Disable settings when game is active
}

export function updateHealthVisuals() {
    const { gameContainer } = uiElements;
    // Use state.maxHealth which should be updated when settings change
    const { playerHealth, maxHealth } = state;

    // Check required element and valid maxHealth
    if (!gameContainer || maxHealth <= 0) return;

    const healthRatio = Math.max(0, Math.min(1, playerHealth / maxHealth));
    const effectIntensity = 1 - healthRatio;

    // Use config values directly from state.settings if available, fallback to defaults
    const maxBlur = state.settings?.VIGNETTE_MAX_BLUR ?? 60;
    const maxSpread = state.settings?.VIGNETTE_MAX_SPREAD ?? 50;
    const maxAlpha = state.settings?.VIGNETTE_MAX_ALPHA ?? 0.6;

    // Calculate current effect values based on health ratio
    // Use Math.pow for a non-linear effect (more intense at low health)
    const curvedIntensity = Math.pow(effectIntensity, 1.5);
    const blur = curvedIntensity * maxBlur;
    const spread = curvedIntensity * maxSpread;
    const alpha = curvedIntensity * maxAlpha;

    // Apply styles using CSS variables
    gameContainer.style.setProperty('--vignette-blur', `${blur.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-alpha', alpha.toFixed(2));
}

export function updateEnvironmentVisuals(deltaTime) {
    const { gameContainer } = uiElements; // Removed ambientLight reference here, handle in state
    const { audioData, difficultyFactor, settings, ambientLight } = state; // Get ambientLight from state

    // Add checks for required data/elements
    if (!audioData || !gameContainer || !settings || !ambientLight) return;

    const { smoothedIntensity, smoothedBass, smoothedLowMid, smoothedHighMid, smoothedTreble } = audioData;
    const time = performance.now();

    // --- Background Color ---
    // Use settings from state.settings, with fallbacks to CONFIG defaults if needed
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

    // Calculate pulse using a combination of sin waves for more variability
    const pulseTimeFactor = time * speedBase;
    const pulseWave = (Math.sin(pulseTimeFactor * (1 + smoothedBass * speedBass)) + Math.sin(pulseTimeFactor * 0.7 * (1 + smoothedLowMid * speedLowMid)) ) / 2; // Average two waves
    const pulseLightness = (smoothedIntensity * pulseIntensity + smoothedBass * pulseBass + smoothedLowMid * pulseLowMid + smoothedHighMid * pulseHighMid) * (0.5 + pulseWave * 0.5); // Scale 0 to 1

    const targetLightness = Math.min(settings.BACKGROUND_LIGHTNESS_MAX ?? 0.35, baseLightness + pulseLightness);

    const currentColorStr = gameContainer.style.backgroundColor;
    const defaultBgColor = '#020204';
    let currentColor;
    try {
        // Use a default if parsing fails or it's the initial empty string
        currentColor = new THREE.Color(currentColorStr && CSS.supports('color', currentColorStr) ? currentColorStr : defaultBgColor);
    } catch (e) {
        currentColor = new THREE.Color(defaultBgColor); 
    }

    const targetColor = new THREE.Color().setHSL(
        (baseHue + hueShift + 1.0) % 1.0, // Wrap hue
        0.75, // Fixed saturation for consistency
        targetLightness
    );

    // Lerp color
    const lerpFactor = settings.BACKGROUND_LERP_FACTOR ?? 10;
    // Clamp lerp factor to prevent excessive jumps with large deltaTime
    const effectiveLerp = Math.min(1.0, lerpFactor * deltaTime);
    currentColor.lerp(targetColor, effectiveLerp);
    gameContainer.style.backgroundColor = currentColor.getStyle();

     // --- Ambient Light ---
    // ambientLight is directly from state now
    const intensityBase = settings.AMBIENT_LIGHT_INTENSITY_BASE ?? 0.7;
    const intensityFactor = settings.AMBIENT_LIGHT_INTENSITY_FACTOR ?? 0.5;
    const difficultyFactorLight = settings.AMBIENT_LIGHT_DIFFICULTY_FACTOR ?? 0.25;
    const targetAmbientIntensity = intensityBase + smoothedIntensity * intensityFactor + difficultyFactor * difficultyFactorLight;
    const lerpFactorLight = settings.AMBIENT_LIGHT_LERP_FACTOR ?? 3;
    const effectiveLightLerp = Math.min(1.0, lerpFactorLight * deltaTime); // Clamp lerp

    ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, targetAmbientIntensity, effectiveLightLerp);

    const trebleFactor = settings.AMBIENT_LIGHT_COLOR_TREBLE_FACTOR ?? 0.6;
    const lowMidFactor = settings.AMBIENT_LIGHT_COLOR_LOWMID_FACTOR ?? 0.4;
    const bassFactor = settings.AMBIENT_LIGHT_COLOR_BASS_FACTOR ?? 0.3;
    // Define base color within the function for clarity
    const baseAmbientColor = new THREE.Color(0x404060);
    const ambientTargetColor = baseAmbientColor.clone() // Start with base color
        .lerp(new THREE.Color(0x554070), smoothedTreble * trebleFactor) // Lerp towards treble color
        .lerp(new THREE.Color(0x405560), smoothedLowMid * lowMidFactor) // Lerp towards mid color
        .lerp(new THREE.Color(0x604050), smoothedBass * bassFactor); // Lerp towards bass color

    ambientLight.color.lerp(ambientTargetColor, effectiveLightLerp);

}