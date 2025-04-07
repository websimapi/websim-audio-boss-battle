import * as THREE from 'three';

// --- DOM Elements ---
export const canvas = document.getElementById('game-canvas');
export const audioUpload = document.getElementById('audio-upload');
export const startButton = document.getElementById('start-button');
export const audioPlayer = document.getElementById('audio-player');
export const timeSurvivedDisplay = document.getElementById('time-survived');
export const intensityDisplay = document.getElementById('intensity');
export const playerHealthDisplay = document.getElementById('player-health');
export const gameContainer = document.getElementById('game-container');
export const overlay = document.getElementById('overlay');
export const loadingMessage = document.getElementById('loading-message');
export const overlayMessage = overlay?.querySelector('p'); 
export const controlSchemeRadios = document.querySelectorAll('input[name="control-scheme"]');
export const patternListElement = document.getElementById('pattern-list');
export const patternNoteElement = document.querySelector('.pattern-note');

// --- Settings Elements & Variables ---
export const difficultySlider = document.getElementById('difficulty-slider');
export const bulletDensitySlider = document.getElementById('bullet-density-slider');
export const patternComplexitySlider = document.getElementById('pattern-complexity-slider');
export const startHealthSlider = document.getElementById('start-health-slider');
export const regenRateSlider = document.getElementById('regen-rate-slider');
export const difficultyValueSpan = document.getElementById('difficulty-value');
export const bulletDensityValueSpan = document.getElementById('bullet-density-value');
export const patternComplexityValueSpan = document.getElementById('pattern-complexity-value');
export const startHealthValueSpan = document.getElementById('start-health-value');
export const regenRateValueSpan = document.getElementById('regen-rate-value');

export const settings = {
    baseDifficulty: 1.0,
    bulletDensity: 1.0,
    patternComplexity: 1.0,
    startHealth: 100,
    regenMultiplier: 1.0,
    controlScheme: 'wasd',
    enabledPatternNames: [],
};

export function readSettings() {
    settings.baseDifficulty = parseFloat(difficultySlider.value);
    settings.bulletDensity = parseFloat(bulletDensitySlider.value);
    settings.patternComplexity = parseFloat(patternComplexitySlider.value);
    settings.startHealth = parseInt(startHealthSlider.value);
    settings.regenMultiplier = parseFloat(regenRateSlider.value);
    const checkedControl = document.querySelector('input[name="control-scheme"]:checked');
    settings.controlScheme = checkedControl ? checkedControl.value : 'wasd'; 

    settings.enabledPatternNames = availablePatterns
        .filter(p => p.enabled)
        .map(p => p.name);

    console.log("Applying settings:", settings);

    if (settings.enabledPatternNames.length === 0) {
        console.warn("No bullet patterns enabled! Defaulting to 'randomSpread'");
        settings.enabledPatternNames = ['randomSpread'];
        const firstCheckbox = patternListElement?.querySelector('input[type="checkbox"]');
        if (firstCheckbox) {
            firstCheckbox.checked = true;
            const pattern = availablePatterns.find(p => p.name === firstCheckbox.dataset.patternName);
            if (pattern) pattern.enabled = true;
        }
    }
}

export function updateSettingsDisplay() {
    if (difficultyValueSpan) difficultyValueSpan.textContent = settings.baseDifficulty.toFixed(1);
    if (bulletDensityValueSpan) bulletDensityValueSpan.textContent = settings.bulletDensity.toFixed(1);
    if (patternComplexityValueSpan) patternComplexityValueSpan.textContent = settings.patternComplexity.toFixed(1);
    if (startHealthValueSpan) startHealthValueSpan.textContent = settings.startHealth;
    if (regenRateValueSpan) regenRateValueSpan.textContent = settings.regenMultiplier.toFixed(1);
}

export function setSettingsEnabled(enabled) {
    if (difficultySlider) difficultySlider.disabled = !enabled;
    if (bulletDensitySlider) bulletDensitySlider.disabled = !enabled;
    if (patternComplexitySlider) patternComplexitySlider.disabled = !enabled;
    if (startHealthSlider) startHealthSlider.disabled = !enabled;
    if (regenRateSlider) regenRateSlider.disabled = !enabled;
    controlSchemeRadios?.forEach(radio => radio.disabled = !enabled);

    const patternCheckboxes = patternListElement?.querySelectorAll('input[type="checkbox"]');
    patternCheckboxes?.forEach(checkbox => checkbox.disabled = !enabled);
    if (patternListElement) {
        patternListElement.style.opacity = enabled ? '1' : '0.6';
        patternListElement.style.pointerEvents = enabled ? 'auto' : 'none';
    }

    const settingsContainer = document.getElementById('game-settings');
    if (settingsContainer) {
        settingsContainer.style.opacity = enabled ? '1' : '0.6';
    }
}

// --- Constants ---
export const PLAYER_RADIUS = 0.15;
export const PLAYER_COLOR_NORMAL = 0x00ff00;
export const PLAYER_COLOR_HIT = 0xffffff;
export const PLAYER_HIT_DURATION = 150;

export const BOSS_COLOR_BASE = new THREE.Color(0xff0000);
export const BOSS_PULSATE_SPEED = 2;

export const PLAYER_REGEN_RATE_BASE = 1; 
export const PLAYER_REGEN_INTERVAL = 5000;

export const MAX_DIFFICULTY_TIME = 240;
export const DIFFICULTY_POWER_SCALE = 1.2;

// --- Bullet Patterns ---
export const availablePatterns = [
    { name: 'randomSpread', label: 'Random Spread', enabled: true, minDifficulty: 0, minIntensity: 0 },
    { name: 'targetedStream', label: 'Targeted Stream', enabled: true, minDifficulty: 0.15, minIntensity: 0.3 },
    { name: 'spiralOut', label: 'Spiral Out', enabled: true, minDifficulty: 0.35, minIntensity: 0.4 },
    { name: 'wallSweep', label: 'Wall Sweep', enabled: true, minDifficulty: 0.3, minIntensity: 0.35 },
    { name: 'bassPulse', label: 'Bass Pulse', enabled: true, minDifficulty: 0.2, minIntensity: 0.6, requires: 'bass' },
    { name: 'midBurst', label: 'Mid Burst', enabled: true, minDifficulty: 0.25, minIntensity: 0.5, requires: 'mid' },
    { name: 'crossfire', label: 'Crossfire', enabled: true, minDifficulty: 0.45, minIntensity: 0.4 },
    { name: 'wave', label: 'Wave', enabled: true, minDifficulty: 0.5, minIntensity: 0.45 },
    { name: 'shotgun', label: 'Shotgun Blast', enabled: true, minDifficulty: 0.4, minIntensity: 0.55 },
];