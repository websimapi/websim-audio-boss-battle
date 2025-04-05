import * as Constants from './constants.js';

// --- Game State ---
let gameState = 'menu'; // 'menu', 'loading', 'playing', 'gameover'
let audioLoaded = false;
let startTime = 0;
let elapsedTime = 0; // in seconds
let playerHealth = Constants.INITIAL_PLAYER_HEALTH;
let currentControlScheme = 'wasd'; // 'wasd' or 'mouse'
let currentIntensity = 0;

// --- Player State ---
let isJumpingVar = false;
let jumpStartTime = 0;
let lastJumpEndTime = -Constants.JUMP_COOLDOWN; // Allow immediate first jump
let lastHitTime = 0; // For collision invulnerability

// --- Input State ---
const keysPressed = {}; // For WASD control
let mousePosition = { x: 0, y: 0 }; // Normalized mouse position (-1 to 1)
let isMouseInside = true; // Track if mouse is inside the canvas

// --- Graphics/World State ---
let cameraBounds = { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } }; // Visible bounds based on camera

// --- Getters ---
export const getGameState = () => gameState;
export const isAudioLoaded = () => audioLoaded;
export const getElapsedTime = () => elapsedTime;
export const getPlayerHealth = () => playerHealth;
export const getControlScheme = () => currentControlScheme;
export const getCurrentIntensity = () => currentIntensity; 
export const isJumping = () => isJumpingVar;
export const getJumpStartTime = () => jumpStartTime;
export const getLastJumpEndTime = () => lastJumpEndTime;
export const getLastHitTime = () => lastHitTime;
export const getKeysPressed = () => keysPressed;
export const getMousePosition = () => mousePosition;
export const isMouseInsideCanvas = () => isMouseInside;
export const getCameraBounds = () => cameraBounds;

export function getJumpCooldownRemaining(currentTime) {
    if (isJumpingVar) return 0; // No cooldown applies while jumping
    const timeSinceLastJumpEnd = currentTime - lastJumpEndTime;
    const cooldownTime = Constants.JUMP_COOLDOWN;
    return Math.max(0, (cooldownTime - timeSinceLastJumpEnd) / 1000); // Remaining seconds
}


// --- Setters ---
export function setGameState(newState) {
    gameState = newState;
    console.log("Game state changed to:", newState);
}

export function setAudioLoaded(loaded) {
    audioLoaded = loaded;
}

export function resetGameStartTime() {
    startTime = performance.now();
    elapsedTime = 0;
}

export function updateElapsedTime(deltaTime) {
    // Expecting deltaTime in milliseconds from requestAnimationFrame
    elapsedTime += deltaTime / 1000;
}


export function setPlayerHealth(health) {
    playerHealth = Math.max(0, health); // Ensure health doesn't go below 0
}

export function decreasePlayerHealth(amount) {
    playerHealth = Math.max(0, playerHealth - amount);
}

export function resetPlayerState() {
    playerHealth = Constants.INITIAL_PLAYER_HEALTH;
    isJumpingVar = false;
    lastJumpEndTime = -Constants.JUMP_COOLDOWN;
    lastHitTime = 0;
    // Keep control scheme, keysPressed, mousePosition as they are
}

export function setControlScheme(scheme) {
    currentControlScheme = scheme;
}

export function setCurrentIntensity(intensity) {
    currentIntensity = intensity;
}

export function setJumping(jumping) {
    isJumpingVar = jumping;
}

export function setJumpStartTime(time) {
    jumpStartTime = time;
}

export function setLastJumpEndTime(time) {
    lastJumpEndTime = time;
}

export function setLastHitTime(time) {
    lastHitTime = time;
}

export function setKeyPressed(key, isDown) {
    keysPressed[key.toLowerCase()] = isDown;
}

export function clearKeysPressed() {
     Object.keys(keysPressed).forEach(key => keysPressed[key] = false);
}


export function setMousePosition(x, y) {
    mousePosition.x = x;
    mousePosition.y = y;
}

export function setMouseInside(inside) {
    isMouseInside = inside;
}

export function setCameraBounds(bounds) {
    cameraBounds = bounds;
}
