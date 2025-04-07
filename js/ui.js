import {
    overlay, gameContainer, timeSurvivedDisplay, intensityDisplay, playerHealthDisplay,
    patternListElement, patternNoteElement, startButton, availablePatterns,
    loadingMessage, settings, audioPlayer, overlayMessage 
} from './config.js';

// --- Overlay and Game State Display ---
export function showOverlay(message) {
    if (overlay) overlay.style.display = 'flex';
    if (gameContainer) gameContainer.style.display = 'none';
    if (overlayMessage) overlayMessage.textContent = message;
}

export function hideOverlay() {
    if (overlay) overlay.style.display = 'none';
    if (gameContainer) gameContainer.style.display = 'block';
    // Maybe call onWindowResize here if container size changed due to display change
}

export function updateStatsDisplay(elapsedTime, intensity, health) {
    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = intensity.toFixed(2);
    if (playerHealthDisplay) playerHealthDisplay.textContent = Math.max(0, Math.round(health)).toString(); // Ensure non-negative integer
}

// --- Health Visuals (Vignette) ---
export function updateHealthVisuals(currentHealth, maxHealth) {
    if (!gameContainer || maxHealth <= 0) return; // Safety checks

    // Calculate health ratio (0 to 1)
    const healthRatio = Math.max(0, Math.min(1, currentHealth / maxHealth));
    // Effect intensity is inverse of health (more effect when low health)
    const effectIntensity = 1 - healthRatio;

    // Define max effect values
    const maxBlur = 60; // Max CSS blur in pixels
    const maxSpread = 50; // Max CSS shadow spread in pixels
    const maxAlpha = 0.6; // Max opacity for the vignette color

    // Calculate current effect values based on intensity
    const blur = effectIntensity * maxBlur;
    const spread = effectIntensity * maxSpread;
    const alpha = effectIntensity * maxAlpha;

    // Apply styles using CSS variables
    gameContainer.style.setProperty('--vignette-blur', `${blur.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-alpha', alpha.toFixed(2));
}

// --- Settings UI ---
export function populatePatternList() {
    if (!patternListElement) return;
    patternListElement.innerHTML = ''; // Clear existing list items

    availablePatterns.forEach(pattern => {
        const li = document.createElement('li');

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `pattern-${pattern.name}`;
        checkbox.checked = pattern.enabled; // Set initial state from config
        checkbox.dataset.patternName = pattern.name; // Store name for event handling

        const label = document.createElement('label');
        label.htmlFor = `pattern-${pattern.name}`;
        label.textContent = pattern.label; // User-friendly name

        li.appendChild(checkbox);
        li.appendChild(label);
        patternListElement.appendChild(li);
    });

    validatePatternSelection(); // Update validation state after populating
}

export function handlePatternSelectionChange(event) {
    if (event.target.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;

        // Find the pattern in the config and update its 'enabled' status
        const pattern = availablePatterns.find(p => p.name === patternName);
        if (pattern) {
            pattern.enabled = isEnabled;
            console.log(`Pattern "${pattern.label}" ${isEnabled ? 'enabled' : 'disabled'}`);
        }
        validatePatternSelection(); // Re-validate after change
    }
}

export function validatePatternSelection() {
    const enabledCount = availablePatterns.filter(p => p.enabled).length;
    const isValid = enabledCount > 0;

    // Update visual cue (e.g., note color)
    if (patternNoteElement) {
        patternNoteElement.style.color = isValid ? '#999' : '#ff6666'; // Red if invalid
        patternNoteElement.textContent = isValid ? 'Select at least one pattern.' : 'ERROR: Select at least one pattern!';
    }

    // Enable/disable start button based on validity and audio state
    if (startButton) {
         const audioReady = audioPlayer && audioPlayer.src && audioPlayer.readyState >= audioPlayer.HAVE_METADATA;
         const isLoading = loadingMessage && loadingMessage.style.display === 'block';
         startButton.disabled = !isValid || !audioReady || isLoading;
    }
    return isValid; // Return validation result
}