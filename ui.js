// --- UI Interactions and Element Management ---
import { availablePatterns, setPatternEnabled, getEnabledPatternNames } from './config.js';
import { setupAudioContext as initializeAudio, closeAudioContext } from './audio.js';
import { state, startGame, stopGame, resetGameState } from './game.js';

// --- DOM Element References ---
// Export uiElements so other modules can potentially access it if needed (though direct access is discouraged)
export let uiElements = {};

export function cacheUIElements() {
    uiElements = {
        canvas: document.getElementById('game-canvas'),
        audioUpload: document.getElementById('audio-upload'),
        startButton: document.getElementById('start-button'),
        audioPlayer: document.getElementById('audio-player'),
        timeSurvivedDisplay: document.getElementById('time-survived'),
        intensityDisplay: document.getElementById('intensity'),
        playerHealthDisplay: document.getElementById('player-health'),
        gameContainer: document.getElementById('game-container'),
        overlay: document.getElementById('overlay'),
        loadingMessage: document.getElementById('loading-message'),
        overlayMessage: document.getElementById('overlay').querySelector('p'), // Get the p tag inside overlay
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
}

export function setupUIEventListeners() {
    if (!Object.keys(uiElements).length) {
        console.error("UI Elements not cached. Call cacheUIElements() first.");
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
                startGame(); // Call startGame from game.js
            }).catch(e => {
                console.error("Error resuming AudioContext:", e);
                alert("Could not resume audio. Please interact with the page (e.g., click) and try again.");
                stopGame("Audio Resume Failed"); // Ensure game stops if resume fails
            });
        } else {
            startGame(); // Call startGame from game.js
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
    updateSettingsDisplay(); // Update display based on default settings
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
            if (uiElements.audioUpload) uiElements.audioUpload.value = null; // Reset file input visually
            // Clean up blob URL on error too
            if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                URL.revokeObjectURL(audioPlayer.src);
                audioPlayer.src = '';
            }
            // Ensure audio context is reset if it failed during setup previously
             closeAudioContext(); // Use the function from audio.js
             state.audioContext = null; // Reset state variables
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

                startButton.disabled = !validatePatternSelection(); // Check pattern validity as well
                overlayMessage.textContent = `Ready to play: ${file.name}`;
                console.log("Audio loaded and context ready:", file.name);
            } else {
                // Handle failure in initializeAudio
                overlayMessage.textContent = "Error initializing audio processing. Please try another file or reload.";
                startButton.disabled = true;
            }
            loadingMessage.style.display = 'none'; // Hide loading message regardless of success/fail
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
        closeAudioContext(); // Use the function from audio.js
        state.audioContext = null; // Reset state variables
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
    const parsedValue = type === 'range' ? parseFloat(value) : value; // Parse ranges as floats

    // Update the central state object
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
            state.settings.startHealth = parseInt(value); // Health is integer
            state.maxHealth = state.settings.startHealth; // Update maxHealth as well
            break; // Added missing break
        case 'regen-rate-slider':
            state.settings.regenMultiplier = parsedValue;
            break;
    }
    updateSettingsDisplay(); // Update the text labels next to sliders
}

function handlePatternSelectionChange(event) {
    if (event.target.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;
        setPatternEnabled(patternName, isEnabled); // Update the pattern status in config.js
        validatePatternSelection(); // Re-validate if start button should be enabled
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
    // Use state.maxHealth which is updated from the slider
    if (playerHealthDisplay) playerHealthDisplay.textContent = state.maxHealth.toString();
}

export function populatePatternList() {
    const { patternListElement } = uiElements;
    if (!patternListElement) return;

    patternListElement.innerHTML = ''; // Clear existing list items
    availablePatterns.forEach(pattern => {
        const li = document.createElement('li');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `pattern-${pattern.name}`;
        checkbox.checked = pattern.enabled;
        checkbox.dataset.patternName = pattern.name; // Store name for event handler

        const label = document.createElement('label');
        label.htmlFor = `pattern-${pattern.name}`;
        label.textContent = pattern.label;

        li.appendChild(checkbox);
        li.appendChild(label);
        patternListElement.appendChild(li);
    });
    validatePatternSelection(); // Check validity after populating
}

// Checks if at least one pattern is selected and enables/disables start button
export function validatePatternSelection() {
    const { patternNoteElement, startButton, audioPlayer, loadingMessage } = uiElements;
    const enabledCount = getEnabledPatternNames().length; // Use getter from config
    const isValid = enabledCount > 0;
    if (patternNoteElement) {
        patternNoteElement.style.color = isValid ? '#999' : '#ff6666'; // Change color if invalid
    }
    // Start button enabled only if patterns are valid AND audio is loaded AND not currently loading
    if (startButton) {
         startButton.disabled = !isValid || !audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA || loadingMessage.style.display === 'block';
    }
    return isValid;
}

// Enable/disable all settings controls (sliders, radios, checkboxes, upload)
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
    // Corrected querySelectorAll and removed extra parenthesis
    patternListElement?.querySelectorAll('input[type="checkbox"]').forEach(cb => elementsToToggle.push(cb));
    if (audioUpload) elementsToToggle.push(audioUpload);

    elementsToToggle.forEach(el => { if (el) el.disabled = !enabled; });

    // Adjust opacity and pointer events for visual feedback
    if (gameSettingsContainer) {
        gameSettingsContainer.style.opacity = enabled ? '1' : '0.6';
        gameSettingsContainer.style.pointerEvents = enabled ? 'auto' : 'none';
    }
     // Make file upload label look disabled too
    // Corrected querySelector and removed extra parenthesis
    const uploadLabel = document.querySelector('label[for="audio-upload"]');
    if (uploadLabel) {
        uploadLabel.style.opacity = enabled ? '1' : '0.6';
        uploadLabel.style.cursor = enabled ? 'pointer' : 'not-allowed';
         // Prevent clicking the label from triggering the input when disabled
        if (!enabled) {
            uploadLabel.onclick = (e) => e.preventDefault();
        } else {
            uploadLabel.onclick = null; // Restore default behavior
        }
    }
}

// Updates the stats display (time, intensity, health) during gameplay
export function updateGameStatsUI() {
     const { timeSurvivedDisplay, intensityDisplay, playerHealthDisplay } = uiElements;
     const { elapsedTime, audioData, playerHealth } = state;

     if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
     // Use raw overallIntensity for display, smoothedIntensity for gameplay visuals/logic
     if (intensityDisplay) intensityDisplay.textContent = (audioData?.overallIntensity ?? 0).toFixed(2);
     if (playerHealthDisplay) playerHealthDisplay.textContent = Math.max(0, Math.round(playerHealth)).toString(); // Show integer health
}

// Shows the overlay (start/game over screen)
export function showOverlay(message) {
     const { overlay, overlayMessage, gameContainer } = uiElements; // Correctly reference uiElements
     if (overlay) overlay.style.display = 'flex';
     if (overlayMessage) overlayMessage.textContent = message;
     if (gameContainer) gameContainer.style.display = 'none';
     setSettingsEnabled(true); // Enable settings when overlay is shown
}

// Hides the overlay and shows the game container
export function hideOverlay() {
     const { overlay, gameContainer } = uiElements;
     if (overlay) overlay.style.display = 'none'; // Corrected: removed extra parenthesis
     if (gameContainer) gameContainer.style.display = 'block';
     setSettingsEnabled(false); // Disable settings when game starts
}

// Updates the vignette effect based on player health
export function updateHealthVisuals() {
    const { gameContainer } = uiElements;
    const { playerHealth, maxHealth } = state;

    if (!gameContainer || maxHealth <= 0) return;

    const healthRatio = Math.max(0, Math.min(1, playerHealth / maxHealth));
    const effectIntensity = 1 - healthRatio; // 0 = full health, 1 = zero health

    // Get configured max values from state.settings (merge config and state?)
    // Using direct config values for simplicity here, assuming they exist.
    const maxBlur = state.settings.VIGNETTE_MAX_BLUR ?? 60;
    const maxSpread = state.settings.VIGNETTE_MAX_SPREAD ?? 50;
    const maxAlpha = state.settings.VIGNETTE_MAX_ALPHA ?? 0.6;

    // Calculate current effect values based on health ratio
    // Maybe use a curve (e.g., easeOutQuad) for a nicer effect ramp-up
    const easedIntensity = effectIntensity * effectIntensity; // Simple quadratic curve
    const blur = easedIntensity * maxBlur;
    const spread = easedIntensity * maxSpread;
    const alpha = easedIntensity * maxAlpha;

    // Apply styles using CSS variables
    gameContainer.style.setProperty('--vignette-blur', `${blur.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-alpha', alpha.toFixed(2));
}

// Updates background color and ambient light based on audio and game state
export function updateEnvironmentVisuals(deltaTime) {
    const { gameContainer } = uiElements; // Removed ambientLight reference as it's in state
    const { audioData, difficultyFactor } = state;
    if (!audioData || !gameContainer) return;

    const { smoothedIntensity, smoothedBass, smoothedLowMid, smoothedHighMid, smoothedTreble } = audioData;
    const time = performance.now(); // Use performance.now() for smoother time

    // --- Background Color ---
    // Get base values and factors from state.settings (or fallback to config constants)
    const baseHue = state.settings.BACKGROUND_HUE_BASE ?? 0.6;
    const hueShiftFactor = state.settings.BACKGROUND_HUE_SHIFT_FACTOR ?? 0.1;
    const baseLightness = (state.settings.BACKGROUND_LIGHTNESS_BASE ?? 0.02) + difficultyFactor * (state.settings.BACKGROUND_LIGHTNESS_DIFFICULTY_FACTOR ?? 0.03);
    const pulseIntensity = state.settings.BACKGROUND_LIGHTNESS_PULSE_INTENSITY ?? 0.06;
    const pulseBass = state.settings.BACKGROUND_LIGHTNESS_PULSE_BASS ?? 0.08;
    const pulseLowMid = state.settings.BACKGROUND_LIGHTNESS_PULSE_LOWMID ?? 0.03;
    const pulseHighMid = state.settings.BACKGROUND_LIGHTNESS_PULSE_HIGHMID ?? 0.02;
    const speedBase = state.settings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASE ?? 0.006;
    const speedBass = state.settings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASS ?? 1.5;
    const speedLowMid = state.settings.BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_LOWMID ?? 0.5;
    const maxLightness = state.settings.BACKGROUND_LIGHTNESS_MAX ?? 0.35;
    const lerpFactorBg = state.settings.BACKGROUND_LERP_FACTOR ?? 10;

    const hueShift = (smoothedTreble - smoothedBass) * hueShiftFactor;
    const pulseLightness = (smoothedIntensity * pulseIntensity + smoothedBass * pulseBass + smoothedLowMid * pulseLowMid + smoothedHighMid * pulseHighMid)
                           * (0.5 + 0.5 * Math.sin(time * speedBase * (1 + smoothedBass * speedBass + smoothedLowMid * speedLowMid))); // Use 0.5 offset for smoother 0-1 range pulse

    const targetLightness = Math.min(maxLightness, baseLightness + pulseLightness);

    // Read current background color once
    const currentBgColorStyle = gameContainer.style.backgroundColor;
    const defaultBgColor = '#020204'; // Default dark color
    let currentBgColor;
    try {
        // Ensure the style is valid CSS color before creating THREE.Color
        currentBgColor = new THREE.Color(currentBgColorStyle && CSS.supports('color', currentBgColorStyle) ? currentBgColorStyle : defaultBgColor);
    } catch (e) {
        console.warn("Could not parse current background color:", currentBgColorStyle, "Using default.");
        currentBgColor = new THREE.Color(defaultBgColor); // Fallback
    }


    const targetColor = new THREE.Color().setHSL(
        (baseHue + hueShift + 1.0) % 1.0, // Ensure hue wraps around 0-1
        0.75, // Keep saturation constant
        targetLightness
    );

    // Lerp color towards the target
    currentBgColor.lerp(targetColor, lerpFactorBg * deltaTime);
    gameContainer.style.backgroundColor = currentBgColor.getStyle(); // Set the CSS style

     // --- Ambient Light ---
     if (state.ambientLight) { // Check if ambientLight exists in the state
        // Get factors from settings or fallbacks
        const intensityBase = state.settings.AMBIENT_LIGHT_INTENSITY_BASE ?? 0.7;
        const intensityFactor = state.settings.AMBIENT_LIGHT_INTENSITY_FACTOR ?? 0.5;
        const difficultyFactorLight = state.settings.AMBIENT_LIGHT_DIFFICULTY_FACTOR ?? 0.25;
        const trebleFactor = state.settings.AMBIENT_LIGHT_COLOR_TREBLE_FACTOR ?? 0.6;
        const lowMidFactor = state.settings.AMBIENT_LIGHT_COLOR_LOWMID_FACTOR ?? 0.4;
        const bassFactor = state.settings.AMBIENT_LIGHT_COLOR_BASS_FACTOR ?? 0.3;
        const lerpFactorLight = state.settings.AMBIENT_LIGHT_LERP_FACTOR ?? 3;


        const targetAmbientIntensity = intensityBase + smoothedIntensity * intensityFactor + difficultyFactor * difficultyFactorLight;
        state.ambientLight.intensity = THREE.MathUtils.lerp(state.ambientLight.intensity, targetAmbientIntensity, lerpFactorLight * deltaTime);

        // Define base ambient color
        const baseAmbientColor = new THREE.Color(0x404060);
        // Define target colors for different frequency ranges
        const trebleColorTarget = new THREE.Color(0x554070); // Example: More purple for treble
        const lowMidColorTarget = new THREE.Color(0x405560); // Example: More cyan/blue for low-mid
        const bassColorTarget = new THREE.Color(0x604050); // Example: More red for bass

        // Create a target color and lerp towards it based on frequencies
        const ambientTargetColor = baseAmbientColor.clone(); // Start with base
        ambientTargetColor.lerp(trebleColorTarget, smoothedTreble * trebleFactor);
        ambientTargetColor.lerp(lowMidColorTarget, smoothedLowMid * lowMidFactor);
        ambientTargetColor.lerp(bassColorTarget, smoothedBass * bassFactor);

        state.ambientLight.color.lerp(ambientTargetColor, lerpFactorLight * deltaTime);
    }
}

// Export uiElements for potential use elsewhere (e.g., game.js getting container size)
export { uiElements };