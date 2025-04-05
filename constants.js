export const PLAYER_SIZE = 0.5;
export const PLAYER_SPEED = 0.15;
export const PLAYER_BASE_Y = -5;
export const PLAYER_LERP_FACTOR_WASD = 0.2;
export const PLAYER_LERP_FACTOR_MOUSE = 0.1;
export const PLAYER_JUMP_HEIGHT = 1.5;
export const PLAYER_SHADOW_SIZE = PLAYER_SIZE * 0.8;
export const PLAYER_SHADOW_BASE_Y = -7; // Slightly below player base Y
export const PLAYER_SHADOW_OPACITY = 0.4;

export const BOSS_SIZE = 2;
export const BOSS_BASE_Y = 5;

export const BULLET_BASE_SPEED = 0.08;
export const BULLET_SPAWN_RATE_FACTOR = 50; // Lower is faster spawn
export const BULLET_INTENSITY_THRESHOLD = 140; // Value above which bullets spawn more rapidly (currently unused directly for rate, affects speed/size)
export const BULLET_MAX_COUNT = 150;
export const BULLET_MIN_SIZE_FACTOR = 0.1;
export const BULLET_MAX_SIZE_FACTOR = 1.0;
export const BULLET_INTENSITY_SIZE_SCALE = 150; // Intensity value that roughly maps to max size factor
export const BULLET_BOUNDS_MARGIN = 5; // How far offscreen bullets can go before despawn

export const DAMAGE_PER_BULLET = 10;
export const DAMAGE_PER_BOSS_COLLISION = 15;
export const COLLISION_COOLDOWN = 500; // ms invulnerability after hit

export const JUMP_DURATION = 3000; // ms
export const JUMP_COOLDOWN = 8000; // ms

export const INITIAL_PLAYER_HEALTH = 100;

export const AUDIO_FFT_SIZE = 256; // Smaller FFT size for faster analysis