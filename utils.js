// --- Utility Functions ---
import * as THREE from 'three';
import { originalCameraPos, state } from './game.js'; // Access game state

export function shakeCamera(intensity, duration) {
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
            const shakeOffsetX = (Math.random() - 0.5) * currentShakeIntensity * 2;
            const shakeOffsetY = (Math.random() - 0.5) * currentShakeIntensity * 2;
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

// --- New Utilities for DRY ---

/**
 * Calculates the world-space boundaries of the camera's view.
 * @param {THREE.OrthographicCamera} camera The game camera.
 * @param {THREE.WebGLRenderer} renderer The game renderer (to get aspect ratio).
 * @param {number} [margin=0] An optional margin to add outside the view.
 * @returns {{minX: number, maxX: number, minY: number, maxY: number}} The view boundaries.
 */
export function getCameraViewBounds(camera, renderer, margin = 0) {
    if (!camera || !renderer || !renderer.domElement) {
        console.warn("Cannot get camera bounds: Camera or renderer missing.");
        return { minX: -1, maxX: 1, minY: -1, maxY: 1 }; // Default fallback
    }
    // Ensure camera properties are up-to-date (especially after resize)
    // It's generally better to ensure the camera projection matrix is updated
    // *before* calling this, e.g., during resize events.

    return {
        minX: camera.left - margin,
        maxX: camera.right + margin,
        minY: camera.bottom - margin,
        maxY: camera.top + margin,
    };
}

/**
 * Clamps a 3D position vector's X and Y coordinates within the given bounds,
 * considering an object's radius.
 * @param {THREE.Vector3} position The position vector to clamp (modified in place).
 * @param {number} radius The radius of the object (to prevent clipping edges).
 * @param {{minX: number, maxX: number, minY: number, maxY: number}} bounds The camera view bounds (from getCameraViewBounds).
 */
export function clampPositionToView(position, radius, bounds) {
    position.x = Math.max(bounds.minX + radius, Math.min(bounds.maxX - radius, position.x));
    position.y = Math.max(bounds.minY + radius, Math.min(bounds.maxY - radius, position.y));
    // Z is not clamped by this function
}

/**
 * Safely disposes of a THREE.Mesh and its resources (geometry, material, uniforms).
 * Removes the mesh from its parent (usually the scene).
 * @param {THREE.Mesh} mesh The mesh to dispose.
 * @param {THREE.Scene} scene The scene to remove the mesh from (optional, but recommended).
 */
export function disposeMesh(mesh, scene) {
    if (!mesh) return;

    // Remove from scene/parent
    if (scene && mesh.parent === scene) {
        scene.remove(mesh);
    } else if (mesh.parent) {
        mesh.parent.remove(mesh); // Remove from group if applicable
    }

    // Dispose geometry
    if (mesh.geometry) {
        mesh.geometry.dispose();
    }

    // Dispose material and textures/uniforms
    if (mesh.material) {
        // If it's an array of materials
        if (Array.isArray(mesh.material)) {
            mesh.material.forEach(material => disposeMaterial(material));
        } else {
            disposeMaterial(mesh.material);
        }
    }
}

/**
 * Helper for disposeMesh to handle material disposal, including uniforms.
 * @param {THREE.Material} material
 */
function disposeMaterial(material) {
    if (!material) return;

    // Dispose textures attached to the material
    for (const key of Object.keys(material)) {
        const value = material[key];
        if (value && typeof value === 'object' && value.isTexture) {
            value.dispose();
        }
    }

    // Dispose uniforms if it's a ShaderMaterial
    if (material.uniforms) {
        Object.values(material.uniforms).forEach(uniform => {
            if (uniform.value && typeof uniform.value.dispose === 'function') {
                uniform.value.dispose(); // Dispose textures in uniforms
            }
        });
    }

    // Dispose the material itself
    material.dispose();
}