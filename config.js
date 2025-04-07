// --- Game Configuration ---

export const PLAYER_RADIUS = 0.15;
export const PLAYER_COLOR_NORMAL = 0x00ff00;
export const PLAYER_COLOR_HIT = 0xffffff;
export const PLAYER_HIT_DURATION = 150; // ms

export const BOSS_COLOR_BASE = 0xff0000;
export const BOSS_PULSATE_SPEED = 2; // Base speed factor for boss pulsation

export const BULLET_COLOR_LOW = 0xffa500; // Example base color for low intensity
export const BULLET_COLOR_HIGH = 0xff4500; // Example base color for high intensity

export const PLAYER_REGEN_RATE = 1; // HP per interval
export const PLAYER_REGEN_INTERVAL = 5000; // ms

export const MAX_DIFFICULTY_TIME = 240; // Seconds to reach max time-based difficulty
export const DIFFICULTY_POWER_SCALE = 1.2; // How quickly difficulty ramps up with time (higher is faster ramp)

export const PLAYER_BASE_SPEED = 7.5; // Units per second for WASD controls
export const MOUSE_FOLLOW_LERP_FACTOR = 15; // Stiffness of mouse follow

export const BOSS_SWAY_BASE_SPEED = 0.35;
export const BOSS_SWAY_INTENSITY_FACTOR = 1.2;
export const BOSS_SWAY_DIFFICULTY_FACTOR = 0.4;
export const BOSS_SWAY_MAX_FRACTION = 0.30; // Base fraction of screen width
export const BOSS_SWAY_AVG_FACTOR = 0.3;
export const BOSS_SWAY_LOWMID_FACTOR = 0.25;

export const BOSS_SCALE_BASE = 0.85;
export const BOSS_SCALE_PULSE_FACTOR = 0.65;
export const BOSS_SCALE_LERP_FACTOR = 10;

export const BOSS_EMISSIVE_INTENSITY_BASE = 0.05;
export const BOSS_EMISSIVE_INTENSITY_BASS_FACTOR = 0.7;
export const BOSS_EMISSIVE_INTENSITY_FACTOR = 0.2;

export const BOSS_LIGHT_BASS_FACTOR = 3.0;
export const BOSS_LIGHT_INTENSITY_FACTOR = 1.0;
export const BOSS_LIGHT_DIFFICULTY_FACTOR = 0.3;
export const BOSS_LIGHT_LERP_FACTOR = 8;

export const BOSS_ROTATION_SPEED_BASE = 0.4;
export const BOSS_ROTATION_SPEED_INTENSITY_FACTOR = 1.8;
export const BOSS_ROTATION_SPEED_DIFFICULTY_FACTOR = 0.6;

export const BULLET_BASE_SPEED = 2.8;
export const BULLET_SPEED_INTENSITY_FACTOR = 2.5;
export const BULLET_SPEED_HIGHMID_FACTOR = 1.0;
export const BULLET_SPEED_DIFFICULTY_FACTOR = 2.8;
export const BULLET_SPEED_DENSITY_FACTOR = 0.1; // How much density affects speed (+/- from 1.0)

export const BULLET_SIZE_MIN_BASE = 0.06;
export const BULLET_SIZE_MAX_BASE = 0.32;
export const BULLET_SIZE_DIFFICULTY_BONUS = 0.03;

export const BULLET_SHADER_PULSE_SPEED_BASE = 4.0;
export const BULLET_SHADER_PULSE_SPEED_BASS = 12.0;
export const BULLET_SHADER_PULSE_SPEED_INTENSITY = 4.0;
export const BULLET_SHADER_PULSE_MAG_BASE = 0.1;
export const BULLET_SHADER_PULSE_MAG_BASS = 0.3;
export const BULLET_SHADER_NOISE_FREQ_BASE = 5.0;
export const BULLET_SHADER_NOISE_FREQ_TREBLE = 15.0;
export const BULLET_SHADER_NOISE_SPEED_BASE = 0.5;
export const BULLET_SHADER_NOISE_SPEED_INTENSITY = 1.0;
export const BULLET_SHADER_NOISE_INTENSITY_BASE = 0.1;
export const BULLET_SHADER_NOISE_INTENSITY_FACTOR = 0.25;
export const BULLET_SHADER_NOISE_INTENSITY_BASS = 0.5;
export const BULLET_SHADER_OPACITY_BASE = 0.65;
export const BULLET_SHADER_OPACITY_INTENSITY = 0.35;

export const PATTERN_CHANGE_INTERVAL_BASE = 12; // seconds
export const PATTERN_CHANGE_INTERVAL_MIN = 5; // seconds
export const PATTERN_CHANGE_DIFFICULTY_FACTOR = 5; // How much difficulty reduces interval

export const BULLET_SPAWN_INTERVAL_MAX_BASE = 0.65; // seconds
export const BULLET_SPAWN_INTERVAL_MIN_BASE = 0.06; // seconds
export const BULLET_SPAWN_DIFFICULTY_FACTOR = 0.7; // How much difficulty reduces interval
export const BULLET_SPAWN_INTENSITY_POWER = 1.6; // How strongly intensity reduces interval

export const MAX_BULLETS_BASE = 380;
export const MAX_BULLETS_DIFFICULTY_FACTOR = 200;

export const CAMERA_SHAKE_BULLET_INTENSITY = 0.1;
export const CAMERA_SHAKE_BULLET_DURATION = 120; // ms
export const CAMERA_SHAKE_BOSS_INTENSITY = 0.15;
export const CAMERA_SHAKE_BOSS_DURATION = 150; // ms

export const BACKGROUND_HUE_BASE = 0.6;
export const BACKGROUND_HUE_SHIFT_FACTOR = 0.1; // Based on (treble - bass)
export const BACKGROUND_LIGHTNESS_BASE = 0.02;
export const BACKGROUND_LIGHTNESS_DIFFICULTY_FACTOR = 0.03;
export const BACKGROUND_LIGHTNESS_PULSE_INTENSITY = 0.06;
export const BACKGROUND_LIGHTNESS_PULSE_BASS = 0.08;
export const BACKGROUND_LIGHTNESS_PULSE_LOWMID = 0.03;
export const BACKGROUND_LIGHTNESS_PULSE_HIGHMID = 0.02;
export const BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASE = 0.006;
export const BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_BASS = 1.5;
export const BACKGROUND_LIGHTNESS_PULSE_SPEED_FACTOR_LOWMID = 0.5;
export const BACKGROUND_LIGHTNESS_MAX = 0.35;
export const BACKGROUND_LERP_FACTOR = 10;

export const AMBIENT_LIGHT_INTENSITY_BASE = 0.7;
export const AMBIENT_LIGHT_INTENSITY_FACTOR = 0.5;
export const AMBIENT_LIGHT_DIFFICULTY_FACTOR = 0.25;
export const AMBIENT_LIGHT_COLOR_TREBLE_FACTOR = 0.6;
export const AMBIENT_LIGHT_COLOR_LOWMID_FACTOR = 0.4;
export const AMBIENT_LIGHT_COLOR_BASS_FACTOR = 0.3;
export const AMBIENT_LIGHT_LERP_FACTOR = 3;

export const VIGNETTE_MAX_BLUR = 60; // px
export const VIGNETTE_MAX_SPREAD = 50; // px
export const VIGNETTE_MAX_ALPHA = 0.6;

// --- Proximity Bomb Configuration ---
export const PROXIMITY_BOMB_THRESHOLD_DISTANCE = 3.5; // Units away from boss to trigger bombs
export const PROXIMITY_BOMB_COOLDOWN_BASE = 1200; // ms base cooldown
export const PROXIMITY_BOMB_COOLDOWN_INTENSITY_FACTOR = 2500; // ms added based on low intensity
export const PROXIMITY_BOMB_AUDIO_TRIGGER_THRESHOLD = 0.7; // Raw bass level (0-1) needed to trigger
export const PROXIMITY_BOMB_SIZE = 0.35; // Unit radius
export const PROXIMITY_BOMB_COLOR = 0xff2222; // Reddish color
export const PROXIMITY_BOMB_DAMAGE = 15; // Base damage
export const PROXIMITY_BOMB_SPEED = 2.5; // Units per second

// --- Initial Game Settings ---
export const defaultSettings = {
    baseDifficulty: 1.0,
    bulletDensity: 1.0,
    patternComplexity: 1.0,
    startHealth: 100,
    regenMultiplier: 1.0,
    controlScheme: 'wasd',
    enableProximityBombs: false, // Default proximity bombs to off
};

// --- Bullet Pattern Definitions ---
export let availablePatterns = [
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

// Function to update a pattern's enabled status
export function setPatternEnabled(name, enabled) {
    const pattern = availablePatterns.find(p => p.name === name);
    if (pattern) {
        pattern.enabled = enabled;
    }
}

// Function to get currently enabled pattern names
export function getEnabledPatternNames() {
    return availablePatterns.filter(p => p.enabled).map(p => p.name);
}