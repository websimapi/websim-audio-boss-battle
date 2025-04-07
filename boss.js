// --- Boss Logic ---
import * as THREE from 'three';
import {
    BOSS_COLOR_BASE, BOSS_PULSATE_SPEED, BOSS_SWAY_BASE_SPEED, BOSS_SWAY_INTENSITY_FACTOR,
    BOSS_SWAY_DIFFICULTY_FACTOR, BOSS_SWAY_MAX_FRACTION, BOSS_SWAY_AVG_FACTOR, BOSS_SWAY_LOWMID_FACTOR,
    BOSS_SCALE_BASE, BOSS_SCALE_PULSE_FACTOR, BOSS_SCALE_LERP_FACTOR,
    BOSS_EMISSIVE_INTENSITY_BASE, BOSS_EMISSIVE_INTENSITY_BASS_FACTOR, BOSS_EMISSIVE_INTENSITY_FACTOR,
    BOSS_LIGHT_BASS_FACTOR, BOSS_LIGHT_INTENSITY_FACTOR, BOSS_LIGHT_DIFFICULTY_FACTOR, BOSS_LIGHT_LERP_FACTOR,
    BOSS_ROTATION_SPEED_BASE, BOSS_ROTATION_SPEED_INTENSITY_FACTOR, BOSS_ROTATION_SPEED_DIFFICULTY_FACTOR
} from './config.js';
import { state } from './game.js'; // Access game state
import { seededRandom } from './utils.js'; // Use seeded random

// Boss geometry and material can be shared or created once
const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1);
const bossMaterial = new THREE.MeshStandardMaterial({
    color: BOSS_COLOR_BASE,
    wireframe: false,
    metalness: 0.3,
    roughness: 0.6,
    emissive: BOSS_COLOR_BASE,
    emissiveIntensity: 0.2
});

export function createBoss(scene) {
    const boss = new THREE.Mesh(bossGeometry, bossMaterial.clone()); // Clone material
    boss.userData = { lastAvg: 0 }; // Initialize user data for smoothing
    scene.add(boss);
    return boss;
}

export function updateBoss(deltaTime, elapsedTime, boss, camera, renderer, bossLight) {
    // Movement and appearance should be deterministic based on elapsedTime and Seed
    // Use local audioData only for non-deterministic *visual* effects (emissive, light intensity)

    if (!boss || !boss.visible || !state.audioData || !camera || !renderer.domElement) return;

    // Use local audio for visual flair, difficulty is synced
    const { smoothedIntensity, smoothedBass, average, smoothedTreble, smoothedLowMid } = state.audioData;
    const difficultyFactor = state.difficultyFactor; // Synced difficulty

    // --- Swaying Movement (Deterministic) ---
    // Use elapsedTime and potentially seededRandom for sway variation if needed
    const swaySpeed = BOSS_SWAY_BASE_SPEED + state.settings.patternComplexity * 0.1; // Example: Make sway depend slightly on complexity setting
    const aspect = renderer.domElement.width / renderer.domElement.height;
    if (!aspect || !camera.top || !camera.bottom) return; // Guard invalid camera
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    // Deterministic sway range based on difficulty/settings, not audio average
    const maxSway = (frustumWidth / 2) * (BOSS_SWAY_MAX_FRACTION + difficultyFactor * 0.1);
    // Use elapsedTime for deterministic sway position
    const targetX = Math.sin(elapsedTime * swaySpeed) * maxSway;
    boss.position.x = THREE.MathUtils.lerp(boss.position.x, targetX, deltaTime * 8); // Smooth local movement
    boss.position.y = camera.top - 1.5; // Keep fixed relative to camera top

    // --- Pulsating Scale (Deterministic part + local audio visual) ---
    const baseScale = BOSS_SCALE_BASE;
    // Deterministic pulse based on time/difficulty? Or just visual?
    // For now, keep visual pulse based on local bass for effect
    const pulseAmount = smoothedBass * BOSS_SCALE_PULSE_FACTOR;
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + smoothedBass)) * 0.5);
    const currentScale = boss.scale.x;
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, BOSS_SCALE_LERP_FACTOR * deltaTime);
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();

    // --- Color Shifting (Local Visual) ---
    const targetColor = new THREE.Color(BOSS_COLOR_BASE).offsetHSL(
        (smoothedTreble - smoothedLowMid) * 0.08,
        0,
        smoothedIntensity * 0.15
    );
    boss.material.color.lerp(targetColor, 4 * deltaTime);

    // --- Emissive Intensity and Color (Local Visual) ---
    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xffaa00), smoothedBass * 0.8 + smoothedLowMid * 0.2);
    boss.material.emissive.lerp(targetEmissiveColor, 8 * deltaTime);
    boss.material.emissiveIntensity = BOSS_EMISSIVE_INTENSITY_BASE + smoothedBass * BOSS_EMISSIVE_INTENSITY_BASS_FACTOR + smoothedIntensity * BOSS_EMISSIVE_INTENSITY_FACTOR;

    // --- Point Light Update (Local Visual) ---
    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2);
        const targetLightIntensity = (smoothedBass * BOSS_LIGHT_BASS_FACTOR + smoothedIntensity * BOSS_LIGHT_INTENSITY_FACTOR) * (1.0 + difficultyFactor * BOSS_LIGHT_DIFFICULTY_FACTOR);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, BOSS_LIGHT_LERP_FACTOR * deltaTime);
        bossLight.color.lerp(targetEmissiveColor, 4 * deltaTime);
    }

    // --- Rotation (Deterministic) ---
    const rotSpeedFactor = BOSS_ROTATION_SPEED_BASE + state.settings.patternComplexity * 0.5 + difficultyFactor * BOSS_ROTATION_SPEED_DIFFICULTY_FACTOR;
    // Apply rotation based on delta time using synced elapsedTime for consistency? No, rotation purely visual based on delta is fine.
    boss.rotation.x = (boss.rotation.x + (0.006 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
    boss.rotation.y = (boss.rotation.y + (0.009 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
}