// Manages all interactions with the DOM elements

let overlay, overlayTitle, overlayText, controlsDiv, audioUploadButton, audioUploadInput, startButton, controlSchemeRadios, loadingMessage;
let gameContainer, gameCanvas, statsDiv, playerHealthSpan, timeSurvivedSpan, intensitySpan, jumpStatusSpan;

export function initializeUI() {
    overlay = document.getElementById('overlay');
    overlayTitle = document.getElementById('overlay').querySelector('h2');
    overlayText = document.getElementById('overlay').querySelector('p');
    controlsDiv = document.getElementById('controls');
    // Assuming the label acts as the button visually
    audioUploadButton = document.querySelector('label[for="audio-upload"]');
    audioUploadInput = document.getElementById('audio-upload');
    startButton = document.getElementById('start-button');
    controlSchemeRadios = document.querySelectorAll('input[name="control-scheme"]');
    loadingMessage = document.getElementById('loading-message');

    gameContainer = document.getElementById('game-container');
    gameCanvas = document.getElementById('game-canvas');
    statsDiv = document.getElementById('stats');
    playerHealthSpan = document.getElementById('player-health');
    timeSurvivedSpan = document.getElementById('time-survived');
    intensitySpan = document.getElementById('intensity');
    jumpStatusSpan = document.getElementById('jump-status');

    if (!overlay || !gameContainer || !gameCanvas || !statsDiv || !playerHealthSpan || !timeSurvivedSpan || !intensitySpan || !jumpStatusSpan) {
        console.error("UI Initialization Error: One or more essential elements not found!");
    }
}

// --- Getters for elements needed by other modules ---
export const getCanvas = () => gameCanvas;
export const getAudioUploadInput = () => audioUploadInput;
export const getStartButton = () => startButton;
export const getControlSchemeRadios = () => controlSchemeRadios;

export function getContainerSize() {
    if (!gameContainer) return { width: 0, height: 0 };
    return {
        width: gameContainer.clientWidth,
        height: gameContainer.clientHeight
    };
}


// --- Overlay Management ---
export function showOverlay(title, text) {
    if (!overlay || !overlayTitle || !overlayText || !controlsDiv) return;
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlay.style.display = 'flex';
    controlsDiv.style.display = 'flex'; // Ensure controls are visible in overlay
}

export function hideOverlay() {
    if (!overlay) return;
    overlay.style.display = 'none';
}

export function updateOverlayStatus(text) {
     if (!overlayText) return;
     overlayText.textContent = text;
}

// --- Button/Control States ---
export function enableStartButton() {
    if (!startButton) return;
    startButton.disabled = false;
}

export function disableStartButton() {
    if (!startButton) return;
    startButton.disabled = true;
}

export function updateStartButtonText(text) {
    if (!startButton) return;
    startButton.textContent = text;
}

export function showLoadingMessage() {
    if (!loadingMessage) return;
    loadingMessage.style.display = 'block';
}

export function hideLoadingMessage() {
    if (!loadingMessage) return;
    loadingMessage.style.display = 'none';
}

// --- Game UI Management ---
export function showGameUI() {
    if (!gameContainer || !statsDiv) return;
    gameContainer.style.display = 'block';
    statsDiv.style.display = 'block'; // Ensure stats are visible during game
}

export function hideGameUI() {
    if (!gameContainer || !statsDiv) return;
    gameContainer.style.display = 'none';
    statsDiv.style.display = 'none';
}

// --- Stat Updates ---
export function updateHealth(health) {
    if (!playerHealthSpan) return;
    playerHealthSpan.textContent = health;
}

export function updateTimeSurvived(time) {
    if (!timeSurvivedSpan) return;
    timeSurvivedSpan.textContent = time.toFixed(2);
}

export function updateIntensity(intensity) {
    if (!intensitySpan) return;
    intensitySpan.textContent = intensity.toFixed(2);
}

export function updateJumpStatus(isJumping, cooldownRemaining) {
    if (!jumpStatusSpan) return;
    if (isJumping) {
         jumpStatusSpan.textContent = 'Jumping';
         jumpStatusSpan.style.color = '#aaaaff'; // Light blue for jumping
    } else if (cooldownRemaining > 0) {
        jumpStatusSpan.textContent = `Cooldown (${cooldownRemaining.toFixed(1)}s)`;
        jumpStatusSpan.style.color = '#ffcc00'; // Yellowish for cooldown
    } else {
        jumpStatusSpan.textContent = 'Ready';
        jumpStatusSpan.style.color = '#00ff00'; // Green for ready
    }
}