// --- Utility Functions ---
import * as THREE from 'three';
import { state, originalCameraPos } from './state.js'; // Access game state

// --- Simple Seeded Pseudo-Random Number Generator (LCG) ---
// Source: https://stackoverflow.com/a/19303725/1481690 (slightly modified)
let _seed = 1; // Default seed

export function setSeed(seed) {
    _seed = seed;
    // console.log("PRNG Seed set to:", _seed);
}

export function seededRandom() {
    // LCG parameters (these can be tweaked, common values used here)
    const a = 1664525;
    const c = 1013904223;
    const m = Math.pow(2, 32); // 2^32

    _seed = (a * _seed + c) % m;
    return _seed / m; // Return value between 0 (inclusive) and 1 (exclusive)
}
// --- End PRNG ---

export function shakeCamera(intensity, duration) {
    // Don't shake camera during replay
    if (state.replayMode) return;
    if (duration > 0 && (intensity >= state.cameraShakeIntensity || performance.now() > state.cameraShakeStartTime + state.cameraShakeDuration)) {
        state.cameraShakeIntensity = intensity;
        state.cameraShakeDuration = duration;
        state.cameraShakeStartTime = performance.now();
        // Ensure originalCameraPos reflects the non-shaken position if starting a new shake
        if (performance.now() > state.cameraShakeStartTime + state.cameraShakeDuration) {
            if (state.camera) originalCameraPos.copy(state.camera.position);
        }
    }
}

export function applyCameraShake(currentTime) {
    if (!state.camera) return;

    if (state.cameraShakeDuration > 0 && state.cameraShakeStartTime > 0) {
        const elapsedShakeTime = currentTime - state.cameraShakeStartTime;
        if (elapsedShakeTime < state.cameraShakeDuration) {
            const remainingRatio = 1 - (elapsedShakeTime / state.cameraShakeDuration);
            // Use a smoother falloff (e.g., quadratic)
            const currentShakeIntensity = state.cameraShakeIntensity * remainingRatio * remainingRatio;
            const shakeOffsetX = (seededRandom() - 0.5) * currentShakeIntensity * 2;
            const shakeOffsetY = (seededRandom() - 0.5) * currentShakeIntensity * 2;
            state.camera.position.x = originalCameraPos.x + shakeOffsetX;
            state.camera.position.y = originalCameraPos.y + shakeOffsetY;
        } else {
            // Reset shake state and camera position smoothly
            state.cameraShakeDuration = 0;
            state.cameraShakeIntensity = 0;
            state.cameraShakeStartTime = 0;
            state.camera.position.lerp(originalCameraPos, 0.2); // Lerp back to original
             // Snap back if very close to avoid infinite lerp
            if (state.camera.position.distanceToSquared(originalCameraPos) < 0.001) {
                state.camera.position.copy(originalCameraPos);
            }
        }
    } else if (state.camera.position.distanceToSquared(originalCameraPos) > 0.001) {
        // If shake ended but camera isn't back, continue lerping
         state.camera.position.lerp(originalCameraPos, 0.2);
         if (state.camera.position.distanceToSquared(originalCameraPos) < 0.001) {
            state.camera.position.copy(originalCameraPos);
         }
    } else {
         // If shake is not active and camera is in position, ensure original pos is up-to-date
         if (!originalCameraPos.equals(state.camera.position)) {
            originalCameraPos.copy(state.camera.position);
         }
    }
}