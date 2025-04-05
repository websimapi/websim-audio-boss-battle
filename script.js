import * as THREE from 'three';
import * as State from './state.js';
import * as Constants from './constants.js';
import * as UI from './uiManager.js';
import * as Audio from './audioManager.js';
import * as Graphics from './graphicsManager.js';
import * as GameLogic from './gameLogic.js';
import * as Events from './eventManager.js';
import { getCameraVisibleBounds } from './utils.js'; // Import needed utils

// --- Main Initialization Sequence ---

function initGame() {
    console.log("Initializing game...");
    UI.initializeUI(); // Get DOM elements
    Graphics.initThree(UI.getCanvas()); // Setup Three.js scene, camera, renderer

    // Set initial sizes based on the container
    handleResize(); // Call resize once after Three.js is set up

    // Setup event listeners, passing necessary handlers
    Events.setupEventListeners(
        handleAudioUpload,
        handleStartGame,
        handleControlSchemeChange,
        handleKeyDown,
        handleKeyUp,
        handleMouseMove,
        handleMouseLeave,
        handleMouseEnter,
        handleWindowResize
    );

    // Show initial overlay
    UI.showOverlay("Audio Boss Battle", "Upload an audio file and press Start!");
    UI.disableStartButton(); // Disabled until audio loads

    console.log("Game initialized, waiting for audio upload.");
}

// --- Core Game Flow Handlers ---

function handleAudioUpload(file) {
    UI.showLoadingMessage();
    UI.disableStartButton();
    UI.updateOverlayStatus("Loading audio...");

    Audio.loadAudio(file)
        .then(audioBuffer => {
            Audio.initAudioAnalysis(audioBuffer);
            UI.hideLoadingMessage();
            if (State.getGameState() !== 'playing') { // Enable start only if not already playing (e.g., after game over)
                 UI.enableStartButton();
            }
            UI.updateOverlayStatus("Audio loaded. Ready to start!");
            State.setAudioLoaded(true);
            console.log("Audio ready.");
        })
        .catch(error => {
            console.error("Error processing audio:", error);
            UI.hideLoadingMessage();
            UI.updateOverlayStatus("Error loading audio. Please try a different file.");
            UI.disableStartButton();
            State.setAudioLoaded(false);
        });
}

function handleStartGame() {
    if (!State.isAudioLoaded() || State.getGameState() === 'playing') {
        console.warn("Cannot start game. Audio not loaded or game already in progress.");
        return;
    }
    console.log("Starting game...");
    GameLogic.startGame(Graphics.getScene(), Graphics.getPlayer(), Graphics.getBullets()); // Pass scene for clearing bullets if needed
    Audio.startAudio();
    Graphics.startAnimationLoop(gameLoop); // Start the rendering loop
    UI.hideOverlay();
    UI.showGameUI();
}

function gameLoop(currentTime, timeDelta) {
    // 1. Update Audio Analysis & Intensity
    const intensity = Audio.updateAnalysis();
    UI.updateIntensity(intensity);
    State.setCurrentIntensity(intensity); // Store for other modules if needed

    // 2. Update Game Time
    State.updateElapsedTime(timeDelta);
    UI.updateTimeSurvived(State.getElapsedTime());

    // 3. Update Graphics (Boss, Player, Bullets) based on time and intensity
    Graphics.updateGraphics(currentTime, timeDelta, intensity, State.getKeysPressed(), State.getMousePosition(), State.isMouseInside(), State.getControlScheme());

    // 4. Game Logic (Spawning, Collisions)
    GameLogic.updateGameLogic(currentTime, Graphics.getPlayer(), Graphics.getBoss(), Graphics.getBullets(), Graphics.getScene(), intensity);

    // 5. Check Game Over Condition
    if (State.getPlayerHealth() <= 0) {
        handleGameOver();
        return false; // Stop the loop
    }

    // 6. Render Scene (done within Graphics.startAnimationLoop)
     // Graphics.render(); // render call is now inside startAnimationLoop's requestAnimationFrame

    // 7. Update UI Stats
    UI.updateHealth(State.getPlayerHealth());
    UI.updateJumpStatus(State.isJumping(), State.getJumpCooldownRemaining(currentTime));


    return true; // Continue the loop
}

function handleGameOver(message = "Game Over!") {
    console.log("Game Over triggered.");
    Audio.stopAudio();
    Graphics.stopAnimationLoop(); // Stop the rendering loop
    const finalTime = State.getElapsedTime();
    GameLogic.gameOver(); // Sets game state
    UI.showOverlay(message, `You survived for ${finalTime.toFixed(2)} seconds. Play again?`);
    UI.updateStartButtonText("Restart Game");
    if (State.isAudioLoaded()) {
        UI.enableStartButton();
    }
    UI.hideGameUI(); // Hide stats etc.
}

// --- Event Handler Implementations ---

function handleControlSchemeChange(scheme) {
    State.setControlScheme(scheme);
    console.log("Control scheme changed to:", scheme);
     if (scheme !== 'wasd') {
         State.clearKeysPressed(); // Reset keys if switching away from WASD
     }
}

function handleKeyDown(key, code, currentTime) {
    if (State.getControlScheme() === 'wasd' && State.getGameState() === 'playing') {
        State.setKeyPressed(key, true);
    }
    if (code === 'Space' && State.getGameState() === 'playing') {
        GameLogic.attemptJump(currentTime, Graphics.getPlayer()); // Pass player for jump state
    }
}

function handleKeyUp(key) {
    if (State.getControlScheme() === 'wasd' && State.getGameState() === 'playing') {
         State.setKeyPressed(key, false);
     }
}

function handleMouseMove(normalizedX, normalizedY) {
     if (State.getControlScheme() === 'mouse' && State.getGameState() === 'playing') {
         State.setMousePosition(normalizedX, normalizedY);
         State.setMouseInside(true);
     }
}

function handleMouseLeave() {
     if (State.getControlScheme() === 'mouse' && State.getGameState() === 'playing') {
         State.setMouseInside(false);
         console.log("Mouse left canvas");
     }
}

function handleMouseEnter() {
     if (State.getControlScheme() === 'mouse' && State.getGameState() === 'playing') {
         State.setMouseInside(true);
         console.log("Mouse entered canvas");
     }
}

function handleWindowResize() {
     handleResize(); // Use the same resize logic
}

function handleResize() {
    const { width, height } = UI.getContainerSize();
    if (width > 0 && height > 0) {
        Graphics.resize(width, height);
        // Update camera bounds potentially needed by player movement clamping
        const bounds = getCameraVisibleBounds(Graphics.getCamera());
        State.setCameraBounds(bounds); // Store bounds if needed elsewhere
    } else {
        console.warn("Container size is zero, skipping resize.");
    }
}


// --- Start the application ---
initGame();