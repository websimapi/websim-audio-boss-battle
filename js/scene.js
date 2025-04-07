import * as THREE from 'three';
import { gameContainer, settings } from './config.js';
import { getAudioIntensity } from './audio.js'; // For environment updates

export let scene, camera, renderer;
export let ambientLight, bossLight;
export const originalCameraPos = new THREE.Vector3();
let cameraShakeIntensity = 0;
let cameraShakeDuration = 0;
let cameraShakeStartTime = 0;


export function initScene(player, boss) {
    scene = new THREE.Scene();

    const aspect = gameContainer.clientWidth / gameContainer.clientHeight || 1;
    const frustumSize = 12;
    camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2,
        frustumSize * aspect / 2,
        frustumSize / 2,
        frustumSize / -2,
        0.1,
        1000
    );
    camera.position.z = 10;
    originalCameraPos.copy(camera.position);

    renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('game-canvas'), antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0); // Transparent background
    renderer.setSize(gameContainer.clientWidth, gameContainer.clientHeight);

    // Lighting
    ambientLight = new THREE.AmbientLight(0x404060, 1); // Softer ambient
    scene.add(ambientLight);

    bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5); // Boss point light (starts off)
    if(boss) bossLight.position.copy(boss.position).setZ(2);
    scene.add(bossLight);

    // Add initial objects if they exist
    if (player) scene.add(player);
    if (boss) scene.add(boss);


    window.addEventListener('resize', () => onWindowResize(player, boss), false);
    onWindowResize(player, boss); // Initial resize call

    console.log("Scene initialized");
}

export function onWindowResize(player, boss) {
    const containerWidth = gameContainer.clientWidth;
    const containerHeight = gameContainer.clientHeight;

    if (!containerWidth || !containerHeight || !renderer || !camera) return;

    renderer.setSize(containerWidth, containerHeight);

    const aspect = containerWidth / containerHeight;
    const frustumSize = 12; // Keep consistent with init
    camera.left = frustumSize * aspect / -2;
    camera.right = frustumSize * aspect / 2;
    camera.top = frustumSize / 2;
    camera.bottom = frustumSize / -2;
    camera.updateProjectionMatrix();

    // Reposition player/boss based on new camera boundaries if they exist
    if (player) {
        const playerRadius = player.geometry.parameters.radius || 0.15; // Get radius
        player.position.y = camera.bottom + playerRadius + 0.5; // Maintain offset from bottom
    }
     if (boss) {
        boss.position.y = camera.top - 1.5; // Maintain offset from top
    }

    // Update original camera position after potential player/boss adjustments if needed
    // (though originalCameraPos is mainly for shake)
    // originalCameraPos.set(camera.position.x, camera.position.y, camera.position.z);
}

export function updateEnvironment(audioData, elapsedTime, deltaTime, difficultyFactor) {
    const {
        smoothedIntensity: intensity,
        smoothedBass: bass,
        smoothedLowMid: lowMid,
        smoothedHighMid: highMid,
        smoothedTreble: treble,
    } = audioData;
    const time = performance.now(); // Use performance.now for consistency

    // --- Background Color ---
    const baseHue = 0.6; // Bluish base
    const hueShift = (treble - bass) * 0.1; // Shift towards red with bass, blue with treble
    const baseLightness = 0.02 + difficultyFactor * 0.03; // Gradually brighter over time
    // Make pulse more reactive and dynamic
    const pulseLightness = (intensity * 0.06 + bass * 0.08 + lowMid * 0.03 + highMid * 0.02)
                         * (1 + Math.sin(time * 0.006 * (1 + bass * 1.5 + lowMid * 0.5)));
    const targetLightness = Math.min(0.35, baseLightness + pulseLightness); // Cap lightness

    const currentColorStr = gameContainer.style.backgroundColor;
    // Provide a default color if parsing fails
    const currentColor = new THREE.Color(currentColorStr && CSS.supports('color', currentColorStr) ? currentColorStr : '#020204');
    const targetColor = new THREE.Color().setHSL(
        (baseHue + hueShift + 1.0) % 1.0, // Ensure hue wraps around correctly
        0.75, // Keep saturation relatively constant
        targetLightness
    );
    // Lerp smoothly towards the target color
    currentColor.lerp(targetColor, 10 * deltaTime); // Faster interpolation
    gameContainer.style.backgroundColor = currentColor.getStyle();


    // --- Ambient Light ---
    if (ambientLight) {
         // Base intensity + reaction to audio + difficulty scaling
         const targetAmbientIntensity = 0.7 + intensity * 0.5 + difficultyFactor * 0.25;
         ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, targetAmbientIntensity, 3 * deltaTime); // Smooth transition

         // Shift color based on frequency content
         const ambientTargetColor = new THREE.Color(0x404060) // Base blue-gray
            .lerp(new THREE.Color(0x554070), treble * 0.6) // More purple/blue with treble
            .lerp(new THREE.Color(0x405560), lowMid * 0.4) // More cyan/green with mids
            .lerp(new THREE.Color(0x604050), bass * 0.3); // More red/purple with bass
         ambientLight.color.lerp(ambientTargetColor, 3 * deltaTime); // Smooth color transition
    }
}

// --- Camera Shake ---
export function shakeCamera(intensity, duration) {
    const now = performance.now();
    // Trigger shake if intensity is higher OR previous shake finished
    if (duration > 0 && (intensity >= cameraShakeIntensity || now > cameraShakeStartTime + cameraShakeDuration)) {
        cameraShakeIntensity = intensity;
        cameraShakeDuration = duration;
        cameraShakeStartTime = now;
        // If starting a new shake, capture the current *unshaken* position
         if (now > cameraShakeStartTime + cameraShakeDuration || cameraShakeIntensity === 0) {
             // Only update originalCameraPos if not currently shaking OR starting a new shake after previous ended
             // This prevents capturing a shaken position as the original
              if(camera) originalCameraPos.copy(camera.position);
         }
    }
}

export function applyCameraShake(currentTime) {
     if (!camera) return; // Guard against camera not being initialized

    if (cameraShakeDuration > 0 && cameraShakeStartTime > 0) {
        const elapsedShakeTime = currentTime - cameraShakeStartTime;
        if (elapsedShakeTime < cameraShakeDuration) {
            const remainingRatio = 1 - (elapsedShakeTime / cameraShakeDuration);
            // Use a smoother falloff (e.g., quadratic)
            const currentShakeIntensity = cameraShakeIntensity * remainingRatio * remainingRatio;
            // Generate random offsets based on current shake intensity
            const shakeOffsetX = (Math.random() - 0.5) * currentShakeIntensity * 2;
            const shakeOffsetY = (Math.random() - 0.5) * currentShakeIntensity * 2;
            // Apply shake relative to the original position
            camera.position.x = originalCameraPos.x + shakeOffsetX;
            camera.position.y = originalCameraPos.y + shakeOffsetY;
        } else {
            // Shake ended, reset state and position
            cameraShakeDuration = 0;
            cameraShakeIntensity = 0;
            cameraShakeStartTime = 0;
            camera.position.copy(originalCameraPos); // Reset to original
        }
    } else if (cameraShakeIntensity === 0) {
        // Ensure camera is at original position if no shake is active
        // This handles the case where a shake might end between frames
        if(camera.position.x !== originalCameraPos.x || camera.position.y !== originalCameraPos.y) {
             camera.position.copy(originalCameraPos);
        }
    }
}