import * as THREE from 'three';
import { BOSS_COLOR_BASE, BOSS_PULSATE_SPEED, settings } from './config.js';
import { camera, renderer, bossLight } from './scene.js'; // Import scene elements

export let boss;

export function createBoss() {
    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1); // More detailed geometry
    const bossMaterial = new THREE.MeshStandardMaterial({
        color: BOSS_COLOR_BASE,
        wireframe: false,
        metalness: 0.3,
        roughness: 0.6,
        emissive: BOSS_COLOR_BASE, // Start with base emissive color
        emissiveIntensity: 0.2    // Start with low emissive intensity
    });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.userData = {}; // Initialize userData for custom properties like lastAvg
    // Initial position set after camera is ready
    console.log("Boss created");
    return boss;
}

export function resetBossState() {
    if (boss) {
         // Position boss based on current camera view
        boss.position.set(0, camera.top - 1.5, 0); // Center X, offset from top Y
        boss.scale.set(1, 1, 1);
        boss.rotation.set(0, 0, 0);
        boss.visible = true;
        boss.material.color.set(BOSS_COLOR_BASE);
        boss.material.emissive.set(BOSS_COLOR_BASE);
        boss.material.emissiveIntensity = 0.2;
        boss.userData = {}; // Clear previous state like lastAvg
    }
    if (bossLight) {
        bossLight.intensity = 0; // Reset light intensity
        if (boss) bossLight.position.copy(boss.position).setZ(2); // Reposition light
        bossLight.color.set(BOSS_COLOR_BASE); // Reset light color
    }
}


export function updateBoss(audioData, elapsedTime, deltaTime, difficultyFactor, gameState) {
    if (!boss || !gameState.gameRunning) return; // Ensure boss exists and game is running

    // Destructure smoothed audio data for clarity
    const {
        smoothedIntensity: intensity,
        smoothedBass: bass,
        average, // Use the raw normalized average for sway
        smoothedTreble: treble,
        smoothedLowMid: lowMid,
    } = audioData;

    // --- Movement (Sway) ---
    // Use a smoothed average for smoother sway, initialize if needed
    boss.userData.lastAvg = THREE.MathUtils.lerp(boss.userData.lastAvg || 0, average, deltaTime * 5);
    const smoothedAverage = boss.userData.lastAvg;

    // Calculate sway parameters
    const swaySpeed = 0.35 + intensity * 1.2 + Math.pow(difficultyFactor, 1.5) * 0.4; // Speed increases with intensity and difficulty
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    // Sway range influenced by overall average audio level and low-mids
    const maxSway = (frustumWidth / 2) * (0.30 + smoothedAverage * 0.3 + lowMid * 0.25);
    const targetX = Math.sin(elapsedTime * swaySpeed) * maxSway; // Oscillate based on time

    // Smoothly interpolate position
    boss.position.x = THREE.MathUtils.lerp(boss.position.x, targetX, deltaTime * 8); // Adjust lerp factor for responsiveness
    boss.position.y = camera.top - 1.5; // Keep fixed vertical offset from camera top

    // --- Pulsating Scale ---
    const baseScale = 0.85;
    const pulseAmount = bass * 0.65; // Scale pulse driven mainly by bass
    // Combine sine wave with bass level for dynamic pulsing
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + bass)) * 0.5);
    const currentScale = boss.scale.x; // Assuming uniform scaling
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, 10 * deltaTime); // Smooth scale change
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    // Ensure bounding sphere is computed for potential collisions or effects
    if (boss.geometry && !boss.geometry.boundingSphere) {
        boss.geometry.computeBoundingSphere();
    }

    // --- Material Appearance (Color & Emission) ---
    // Adjust base color slightly based on treble/low-mid balance
    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(
        (treble - lowMid) * 0.08, // Shift hue slightly
        0,                        // Keep saturation the same
        intensity * 0.15          // Increase lightness slightly with intensity
    );
    boss.material.color.lerp(targetColor, 4 * deltaTime); // Smooth color transition

    // Emissive color driven by bass/low-mid, intensity controls brightness
    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xffaa00), bass * 0.8 + lowMid * 0.2); // Shift towards orange/yellow
    boss.material.emissive.lerp(targetEmissiveColor, 8 * deltaTime); // Faster emissive color change
    boss.material.emissiveIntensity = 0.05 + bass * 0.7 + intensity * 0.2; // Emissive brightness

    // --- Point Light ---
    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2); // Keep light near the boss
        // Light intensity driven by bass, overall intensity, and difficulty
        const targetLightIntensity = (bass * 3.0 + intensity * 1.0) * (1.0 + difficultyFactor * 0.3);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, 8 * deltaTime); // Smooth intensity change
        bossLight.color.lerp(targetEmissiveColor, 4 * deltaTime); // Match emissive color, slightly slower transition
    }

    // --- Rotation ---
    const rotSpeedFactor = 0.4 + intensity * 1.8 + difficultyFactor * 0.6; // Rotation speed based on intensity and difficulty
    // Continuous slow rotation
    boss.rotation.x = (boss.rotation.x + (0.006 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2); // Normalize angle
    boss.rotation.y = (boss.rotation.y + (0.009 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2); // Normalize angle
}