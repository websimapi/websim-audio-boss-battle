// Sets up all event listeners and delegates actions to handlers provided by the main script

import * as UI from './uiManager.js'; // Need access to UI elements for listeners

let handleAudioUploadCallback;
let handleStartGameCallback;
let handleControlSchemeChangeCallback;
let handleKeyDownCallback;
let handleKeyUpCallback;
let handleMouseMoveCallback;
let handleMouseLeaveCallback;
let handleMouseEnterCallback;
let handleWindowResizeCallback;


export function setupEventListeners(
    audioUploadHandler,
    startGameHandler,
    controlSchemeHandler,
    keyDownHandler,
    keyUpHandler,
    mouseMoveHandler,
    mouseLeaveHandler,
    mouseEnterHandler,
    windowResizeHandler
) {
    handleAudioUploadCallback = audioUploadHandler;
    handleStartGameCallback = startGameHandler;
    handleControlSchemeChangeCallback = controlSchemeHandler;
    handleKeyDownCallback = keyDownHandler;
    handleKeyUpCallback = keyUpHandler;
    handleMouseMoveCallback = mouseMoveHandler;
    handleMouseLeaveCallback = mouseLeaveHandler;
    handleMouseEnterCallback = mouseEnterHandler;
    handleWindowResizeCallback = windowResizeHandler;

    // --- Get UI elements ---
    const audioUploadInput = UI.getAudioUploadInput();
    const startButton = UI.getStartButton();
    const controlSchemeRadios = UI.getControlSchemeRadios();
    const gameCanvas = UI.getCanvas();

    // --- Assign Listeners ---
    if (audioUploadInput) {
        audioUploadInput.addEventListener('change', handleAudioFileSelect);
    } else {
        console.error("Audio upload input not found for listener setup.");
    }

    if (startButton) {
        startButton.addEventListener('click', handleStartButtonClick);
    } else {
        console.error("Start button not found for listener setup.");
    }

    if (controlSchemeRadios && controlSchemeRadios.length > 0) {
        controlSchemeRadios.forEach(radio => {
            radio.addEventListener('change', handleControlSchemeSelect);
        });
    } else {
        console.error("Control scheme radios not found for listener setup.");
    }

    // Keyboard Listeners (document level)
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);

    // Mouse Listeners (canvas level)
    if (gameCanvas) {
        gameCanvas.addEventListener('mousemove', handleMouseMove);
        gameCanvas.addEventListener('mouseleave', handleMouseLeave);
        gameCanvas.addEventListener('mouseenter', handleMouseEnter);
    } else {
        console.error("Game canvas not found for mouse listener setup.");
    }


    // Window Resize Listener
    window.addEventListener('resize', handleWindowResize);

    console.log("Event listeners set up.");
}

// --- Internal Event Handlers ---

function handleAudioFileSelect(event) {
    const file = event.target.files[0];
    if (file && handleAudioUploadCallback) {
        handleAudioUploadCallback(file);
    }
    // Reset input value to allow re-uploading the same file name
     event.target.value = null;
}

function handleStartButtonClick() {
    if (handleStartGameCallback) {
        handleStartGameCallback();
    }
}

function handleControlSchemeSelect(event) {
    if (handleControlSchemeChangeCallback) {
        handleControlSchemeChangeCallback(event.target.value);
    }
}

function handleKeyDown(event) {
    if (handleKeyDownCallback) {
         // Prevent default for spacebar to avoid page scrolling
         if (event.code === 'Space') {
             event.preventDefault();
         }
        handleKeyDownCallback(event.key.toLowerCase(), event.code, performance.now());
    }
}

function handleKeyUp(event) {
    if (handleKeyUpCallback) {
        handleKeyUpCallback(event.key.toLowerCase());
    }
}

function handleMouseMove(event) {
    if (handleMouseMoveCallback) {
        const canvas = UI.getCanvas();
         if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        // Calculate normalized device coordinates (-1 to +1)
        const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        handleMouseMoveCallback(x, y);
    }
}

function handleMouseLeave() {
    if (handleMouseLeaveCallback) {
        handleMouseLeaveCallback();
    }
}

function handleMouseEnter() {
     if (handleMouseEnterCallback) {
         handleMouseEnterCallback();
     }
}

function handleWindowResize() {
    if (handleWindowResizeCallback) {
        handleWindowResizeCallback();
    }
}