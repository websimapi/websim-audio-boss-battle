// --- UI Interactions and Element Management ---
import * as THREE from 'three';
import { availablePatterns, setPatternEnabled, getEnabledPatternNames } from './config.js';
import { setupAudioContext as initializeAudio, closeAudioContext } from './audio.js';
import { state, startGame, stopGame, resetGameState, startReplay, loadSharedReplay } from './game.js';
import * as DB from './db.js'; // Import our database module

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
        galleryOverlay: document.getElementById('replay-gallery-overlay'),
        replayList: document.getElementById('replay-list'),
        closeGalleryButton: document.getElementById('close-gallery-button'),
        sortSelect: document.getElementById('sort-select'),
        usernameSearch: document.getElementById('username-search'),
        searchButton: document.getElementById('search-button'),
        browseReplaysButton: document.getElementById('browse-replays-button'),
        shareReplayButton: document.getElementById('share-replay-button'),
        uploadProgressOverlay: document.getElementById('upload-progress-overlay'),
        uploadStatus: document.getElementById('upload-status'),
        uploadProgressBar: document.getElementById('upload-progress-bar'),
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

    // Gallery Buttons
    uiElements.browseReplaysButton?.addEventListener('click', showReplayGallery);
    uiElements.closeGalleryButton?.addEventListener('click', hideReplayGallery);
    uiElements.sortSelect?.addEventListener('change', refreshReplayList);
    uiElements.searchButton?.addEventListener('click', refreshReplayList);
    uiElements.shareReplayButton?.addEventListener('click', handleShareReplay);

    // Initial Population
    populatePatternList();
    updateSettingsDisplay();
    validatePatternSelection(); // Ensure button state is correct initially
    hideReplayControls(); // Ensure replay controls are hidden initially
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

export function showOverlay(message, showReplayOption = false, showShareOption = false) {
     const { overlay, overlayMessage, gameContainer, replayButton, shareReplayButton, startButton, audioUpload } = uiElements;
     const statusMessageElement = overlay?.querySelector('.status-message'); // Use specific class

     if (overlay) overlay.style.display = 'flex';
     if (statusMessageElement) statusMessageElement.textContent = message; // Update the correct paragraph
     if (gameContainer) gameContainer.style.display = 'none';
     setSettingsEnabled(true); // Enable settings when overlay is shown

     // Show/hide replay button based on flag and if data exists
     if (replayButton) {
         replayButton.style.display = (showReplayOption && state.replayData && state.replayData.length > 0) ? 'inline-flex' : 'none'; // Use inline-flex
     }
     
     // Show/hide share button based on flag and if data exists
     if (shareReplayButton) {
         shareReplayButton.style.display = (showShareOption && state.replayData && state.replayData.length > 0) ? 'inline-flex' : 'none';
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

// --- Replay Gallery Functions ---
async function tryFetchWithCorsProxies(url) {
    // Array of CORS proxies to try
    const corsProxies = [
        { url: 'https://cors-anywhere.herokuapp.com/', name: 'CORS Anywhere' },
        { url: 'https://api.allorigins.win/raw?url=', name: 'All Origins' },
        { url: 'https://thingproxy.freeboard.io/fetch/', name: 'Thing Proxy' },
        { url: 'https://api.codetabs.com/v1/proxy?quest=', name: 'CodeTabs' },
        { url: 'https://yacdn.org/proxy/', name: 'YaCDN' },
        { url: 'https://api.sangy.co/cors?url=', name: 'Sangy' }
    ];

    // First try direct access
    try {
        const response = await fetch(url);
        if (response.ok) {
            return await response.blob();
        }
    } catch (error) {
        console.log("Direct fetch failed, trying proxies...");
    }

    // Try each proxy in sequence
    for (const proxy of corsProxies) {
        try {
            console.log(`Trying ${proxy.name}...`);
            const proxyUrl = proxy.url + encodeURIComponent(url);
            const response = await fetch(proxyUrl);
            if (response.ok) {
                return await response.blob();
            }
        } catch (error) {
            console.log(`${proxy.name} failed:`, error.message);
            continue; // Try next proxy
        }
    }

    throw new Error("All CORS proxy attempts failed");
}

async function loadSharedReplay(replayData) {
    try {
        console.log("Loading shared replay:", replayData.id);
        
        if (!replayData.audioUrl || !replayData.playerData || !replayData.bulletEvents || !replayData.gameSeed) {
            throw new Error("Shared replay data is incomplete");
        }
        
        // Load the audio with CORS handling
        const { audioPlayer } = uiElements;
        if (!audioPlayer) {
            throw new Error("Audio player not found");
        }
        
        // Show loading message
        if (uiElements.overlayMessage) {
            uiElements.overlayMessage.textContent = "Loading audio file...";
        }
        
        // Try to fetch the audio file with CORS proxies
        try {
            const audioBlob = await tryFetchWithCorsProxies(replayData.audioUrl);
            const blobUrl = URL.createObjectURL(audioBlob);
            audioPlayer.src = blobUrl;
            
            // Clean up old blob URL when done
            audioPlayer.onload = () => {
                URL.revokeObjectURL(blobUrl);
            };
        } catch (error) {
            throw new Error(`Failed to load audio: ${error.message}`);
        }
        
        // Set up a promise to wait for audio to load
        const audioLoadPromise = new Promise((resolve, reject) => {
            audioPlayer.onloadedmetadata = () => resolve();
            audioPlayer.onerror = () => reject(new Error("Failed to load audio file"));
            setTimeout(() => reject(new Error("Audio loading timed out")), 30000);
        });
        
        // Wait for audio to load
        await audioLoadPromise;
        
        // Set up audio context
        const audioSetupResult = initializeAudio(audioPlayer, uiElements.startButton, uiElements.overlayMessage);
        if (!audioSetupResult) {
            throw new Error("Failed to set up audio context");
        }
        
        // Update state with audio context
        state.audioContext = audioSetupResult.audioContext;
        state.analyser = audioSetupResult.analyser;
        state.source = audioSetupResult.source;
        state.dataArray = audioSetupResult.dataArray;
        
        // Apply settings from the replay
        if (replayData.settings) {
            state.settings = { ...replayData.settings };
        }
        
        // Set replay data
        state.replayData = replayData.playerData;
        state.bulletReplayEvents = replayData.bulletEvents;
        state.recordedAudioData = replayData.audioData;
        state.gameSeed = replayData.gameSeed;
        
        // Start replay mode
        state.replayMode = true;
        
        // Now use the existing replay start function
        startReplay();
        
        return true;
    } catch (error) {
        console.error("Error loading shared replay:", error);
        showOverlay(`Error loading replay: ${error.message}`);
        return false;
    }
}

async function handleShareReplay() {
    if (!state.replayData || state.replayData.length === 0 || !state.bulletReplayEvents || !state.recordedAudioData) {
        alert("No replay data available to share. Please play a game first.");
        return;
    }
    
    try {
        // Show upload progress overlay
        if (uiElements.uploadProgressOverlay) {
            uiElements.uploadProgressOverlay.style.display = 'flex';
        }
        
        if (uiElements.uploadStatus) {
            uiElements.uploadStatus.textContent = "Uploading audio file...";
        }
        
        if (uiElements.uploadProgressBar) {
            uiElements.uploadProgressBar.style.width = "10%";
        }
        
        // Get audio file
        const audioPlayer = uiElements.audioPlayer;
        if (!audioPlayer || !audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA) {
            throw new Error("Audio not loaded properly");
        }
        
        // Convert blob URL to actual Blob object
        const response = await fetch(audioPlayer.src);
        const blob = await response.blob();
        
        // Create a File object from the Blob
        const fileName = audioPlayer.src.split('/').pop() || "audio-file";
        const audioFile = new File([blob], fileName, { type: blob.type });
        
        // Update progress
        if (uiElements.uploadProgressBar) {
            uiElements.uploadProgressBar.style.width = "30%";
        }
        
        // Upload the file to get a URL
        if (uiElements.uploadStatus) {
            uiElements.uploadStatus.textContent = "Processing audio...";
        }
        
        console.log("Uploading audio file...");
        const audioUrl = await window.websim.upload(audioFile);
        console.log("Audio uploaded successfully:", audioUrl);
        
        // Update progress
        if (uiElements.uploadProgressBar) {
            uiElements.uploadProgressBar.style.width = "60%";
        }
        
        if (uiElements.uploadStatus) {
            uiElements.uploadStatus.textContent = "Saving replay data...";
        }
        
        // Get song name from file name
        const songName = audioFile.name.replace(/\.[^/.]+$/, "") || "Unknown Song"; // Remove extension
        
        // Prepare replay data for database
        const replayData = {
            songName: songName,
            audioUrl: audioUrl,
            duration: state.elapsedTime,
            score: Math.round(state.elapsedTime * 10), // Simple score based on time survived
            settings: { ...state.settings }, // Create a copy of settings
            playerData: state.replayData,
            bulletEvents: state.bulletReplayEvents,
            audioData: state.recordedAudioData,
            gameSeed: state.gameSeed
        };
        
        console.log("Prepared replay data:", {
            songName: replayData.songName,
            duration: replayData.duration,
            settingsKeys: Object.keys(replayData.settings || {}),
            playerDataLength: replayData.playerData?.length,
            bulletEventsLength: replayData.bulletEvents?.length,
            audioDataLength: replayData.audioData?.length
        });
        
        // Update progress
        if (uiElements.uploadProgressBar) {
            uiElements.uploadProgressBar.style.width = "80%";
        }
        
        // Get DB instance from our db.js module instead of using window.room
        const room = DB.getRoom();
        if (!room) {
            throw new Error("Database connection not available");
        }
        
        console.log("Saving replay to database...");
        // Save to database using our db module function
        const savedReplay = await DB.saveReplay(replayData);
        console.log("Replay saved successfully:", savedReplay?.id);
        
        // Update progress
        if (uiElements.uploadProgressBar) {
            uiElements.uploadProgressBar.style.width = "100%";
        }
        
        if (uiElements.uploadStatus) {
            uiElements.uploadStatus.textContent = "Replay shared successfully!";
        }
        
        // Show success message and hide progress overlay after a delay
        setTimeout(() => {
            if (uiElements.uploadProgressOverlay) {
                uiElements.uploadProgressOverlay.style.display = 'none';
            }
            
            alert("Your replay has been shared successfully!");
        }, 1500);
        
    } catch (error) {
        console.error("Error sharing replay:", error);
        
        if (uiElements.uploadStatus) {
            uiElements.uploadStatus.textContent = "Error: " + (error.message || "Failed to share replay");
        }
        
        // Hide progress overlay after a delay
        setTimeout(() => {
            if (uiElements.uploadProgressOverlay) {
                uiElements.uploadProgressOverlay.style.display = 'none';
            }
            
            alert("Error sharing replay: " + (error.message || "Unknown error"));
        }, 2000);
    }
}

async function refreshReplayList() {
    if (!uiElements.replayList) return;
    
    // Show loading state
    uiElements.replayList.innerHTML = `
        <div class="replay-list-loading">
            <div class="spinner"></div>
            <div>Loading replays...</div>
        </div>
    `;
    
    try {
        // Get database room
        const room = DB.getRoom();
        if (!room) {
            throw new Error("Database connection not available");
        }
        
        console.log("Setting up subscription to replay collection...");
        
        // Use subscription to properly handle async data loading
        const unsubscribe = room.collection('audioboss_replay').subscribe(replays => {
            console.log(`Received ${replays.length} replays from database subscription`);
            
            // Get sort option
            const sortOption = uiElements.sortSelect ? uiElements.sortSelect.value : 'newest';
            
            // Get search term
            const searchTerm = uiElements.usernameSearch ? uiElements.usernameSearch.value.trim() : '';
            
            // Make a copy to avoid modifying the original array
            let displayReplays = [...replays];
            
            // Apply filters if needed
            if (searchTerm) {
                displayReplays = displayReplays.filter(replay => 
                    replay.username && replay.username.toLowerCase().includes(searchTerm.toLowerCase())
                );
            }
            
            // Apply sorting
            switch (sortOption) {
                case 'highest':
                    displayReplays.sort((a, b) => (b.score || 0) - (a.score || 0));
                    break;
                case 'longest':
                    displayReplays.sort((a, b) => (b.duration || 0) - (a.duration || 0));
                    break;
                case 'newest':
                default:
                    // Already sorted by newest first by default
                    break;
            }
            
            // Render list
            if (displayReplays.length === 0) {
                uiElements.replayList.innerHTML = `
                    <div class="replay-list-empty">
                        <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="currentColor"><path d="M20 3H4c-1.103 0-2 .897-2 2v14c0 1.103.897 2 2 2h16c1.103 0 2-.897 2-2V5c0-1.103-.897-2-2-2zM4 19V5h16l.002 14H4z"></path><path d="M13 7h-2v6h6v-2h-4z"></path></svg>
                        <div>No replays found. Be the first to share one!</div>
                    </div>
                `;
                return;
            }
            
            let html = '';
            for (const replay of displayReplays) {
                const date = new Date(replay.created_at);
                const formattedDate = `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
                const duration = replay.duration ? formatTime(replay.duration) : "?";
                const score = replay.score || 0;
                
                html += `
                    <div class="replay-item" data-id="${replay.id}">
                        <div class="replay-info">
                            <div class="replay-title">${replay.songName || 'Unnamed Song'}</div>
                            <div class="replay-details">
                                <span><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M9 7h2v5h5v2H9V7zm1-5C4.48 2 0 6.48 0 12s4.48 10 10 10 10-4.48 10-10S15.52 2 10 2zM12 20c-4.411 0-8-3.589-8-8s3.567-8 7.953-8C16.391 4 20 7.589 20 12s-3.589 8-8 8z"></path><path d="M11 7h2v7h-2zm0 8h2v2h-2z"></path></svg> ${duration}</span>
                                <span><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19 22V4c0-1.103-.897-2-2-2H7c-1.103 0-2 .897-2 2v18l7-4.666L19 22zM8.006 8h7.988v2H8.006V8zm0 4h7.988v2H8.006v-2z"></path></svg> ${score}</span>
                                <span><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.486 2 2 6.486 2 12s4.486 10 10 10 10-4.486 10-10S17.514 2 12 2zm0 18c-4.411 0-8-3.589-8-8s3.589-8 8-8 8 3.589 8 8-3.589 8-8 8z"></path><path d="M13 7h-2v6h6v-2h-4z"></path></svg> ${formattedDate}</span>
                            </div>
                        </div>
                        <div class="replay-user">
                            <img src="https://images.websim.ai/avatar/${replay.username}" alt="${replay.username}'s avatar">
                            <span>${replay.username}</span>
                        </div>
                        <div class="replay-actions">
                            <button class="button primary-action play-replay-btn" data-id="${replay.id}">
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M7 6v12l10-6z"></path></svg>
                                Play Replay
                            </button>
                        </div>
                    </div>
                `;
            }
            
            uiElements.replayList.innerHTML = html;
            
            // Add event listeners to play buttons
            document.querySelectorAll('.play-replay-btn').forEach(button => {
                button.addEventListener('click', () => {
                    const replayId = button.getAttribute('data-id');
                    playSharedReplay(replayId);
                });
            });
            
            // Store the unsubscribe function for cleanup
            uiElements.replayList.dataset.unsubscribe = "active";
        });
        
        // Store the unsubscribe function on the element for cleanup
        uiElements.replayList._unsubscribe = unsubscribe;
        
    } catch (error) {
        console.error("Error loading replays:", error);
        uiElements.replayList.innerHTML = `
            <div class="replay-list-empty">
                <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="currentColor"><path d="M11.953 2C6.465 2 2 6.486 2 12s4.486 10 10 10 10-4.486 10-10S17.493 2 11.953 2zM12 20c-4.411 0-8-3.589-8-8s3.567-8 7.953-8C16.391 4 20 7.589 20 12s-3.589 8-8 8z"></path><path d="M11 7h2v7h-2zm0 8h2v2h-2z"></path></svg>
                <div>Error loading replays: ${error.message || "Please try again later."}</div>
            </div>
        `;
    }
}

function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

async function playSharedReplay(replayId) {
    try {
        // Show loading
        uiElements.replayList.innerHTML = `
            <div class="replay-list-loading">
                <div class="spinner"></div>
                <div>Loading replay data...</div>
            </div>
        `;
        
        // Get room instance
        const room = DB.getRoom();
        if (!room) {
            throw new Error("Database connection not available");
        }
        
        // Get the replay directly from the collection using the ID
        console.log("Fetching specific replay:", replayId);
        
        // Subscribe temporarily to get the specific replay
        let replay = null;
        const tempUnsubscribe = room.collection('audioboss_replay').subscribe(replays => {
            replay = replays.find(r => r.id === replayId);
            if (replay) {
                console.log("Found replay in subscription:", replay.id);
            }
        });
        
        // Wait a bit for the subscription to work
        await new Promise(resolve => setTimeout(resolve, 500));
        tempUnsubscribe();
        
        if (!replay) {
            throw new Error("Replay not found");
        }
        
        // Hide gallery and show loading
        hideReplayGallery();
        uiElements.overlayMessage.textContent = "Loading shared replay...";
        
        // Load and start the replay
        await loadSharedReplay(replay);
        
    } catch (error) {
        console.error("Error playing shared replay:", error);
        alert("Error loading replay: " + (error.message || "Please try again"));
        
        // Refresh the list to remove loading state
        refreshReplayList();
    }
}

function showReplayGallery() {
    if (uiElements.galleryOverlay) {
        uiElements.galleryOverlay.style.display = 'flex';
        uiElements.overlay.style.display = 'none';
        
        // Load replays when gallery is opened
        refreshReplayList();
    }
}

function hideReplayGallery() {
    if (uiElements.galleryOverlay) {
        uiElements.galleryOverlay.style.display = 'none';
        uiElements.overlay.style.display = 'flex';
        
        // Clean up subscription when hiding the gallery
        if (uiElements.replayList && uiElements.replayList._unsubscribe) {
            uiElements.replayList._unsubscribe();
            uiElements.replayList._unsubscribe = null;
        }
    }
}