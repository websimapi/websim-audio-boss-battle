// --- Boss Logic ---
import * as THREE from 'three';
import {
    BOSS_COLOR_BASE, BOSS_PULSATE_SPEED, BOSS_SWAY_BASE_SPEED, BOSS_SWAY_INTENSITY_FACTOR,
    BOSS_SWAY_DIFFICULTY_FACTOR, BOSS_SWAY_MAX_FRACTION, BOSS_SWAY_AVG_FACTOR, BOSS_SWAY_LOWMID_FACTOR,
    BOSS_SCALE_BASE, BOSS_SCALE_PULSE_FACTOR, BOSS_SCALE_LERP_FACTOR,
    BOSS_EMISSIVE_INTENSITY_BASE, BOSS_EMISSIVE_INTENSITY_BASS_FACTOR, BOSS_EMISSIVE_INTENSITY_FACTOR,
    BOSS_LIGHT_BASS_FACTOR, BOSS_LIGHT_INTENSITY_FACTOR, BOSS_LIGHT_DIFFICULTY_FACTOR, BOSS_LIGHT_LERP_FACTOR,
    BOSS_ROTATION_SPEED_BASE, BOSS_ROTATION_SPEED_INTENSITY_FACTOR, BOSS_ROTATION_SPEED_DIFFICULTY_FACTOR,
    PROXIMITY_BOMB_THRESHOLD_DISTANCE, PROXIMITY_BOMB_COOLDOWN_BASE, PROXIMITY_BOMB_COOLDOWN_INTENSITY_FACTOR,
    PROXIMITY_BOMB_AUDIO_TRIGGER_THRESHOLD
} from './config.js';
import { spawnBullet } from './bullet.js'; // Import spawnBullet for bombs
import { state } from './game.js'; // Access game state (difficultyFactor, audioData)

export function createBoss(scene) {
    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1); // Detail level 1
    const bossMaterial = new THREE.MeshStandardMaterial({
        color: BOSS_COLOR_BASE,
        wireframe: false, // Solid look
        metalness: 0.3,
        roughness: 0.6,
        emissive: BOSS_COLOR_BASE,
        emissiveIntensity: 0.2
    });
    const boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.userData = { lastAvg: 0 }; // Initialize user data for smoothing
    scene.add(boss);
    return boss;
}

export function updateBoss(deltaTime, elapsedTime, boss, camera, renderer, bossLight) {
    if (!boss || !boss.visible || !state.audioData) return; // Ensure boss and audio data exist

    const { smoothedIntensity, smoothedBass, average, smoothedTreble, smoothedLowMid, bass } = state.audioData; // Added raw bass
    const { player, settings } = state; // Get player and settings
    const difficultyFactor = state.difficultyFactor;

    // --- Swaying Movement ---
    const swaySpeed = BOSS_SWAY_BASE_SPEED + smoothedIntensity * BOSS_SWAY_INTENSITY_FACTOR + Math.pow(difficultyFactor, 1.5) * BOSS_SWAY_DIFFICULTY_FACTOR;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    // Smooth the average audio level for sway range calculation
    const smoothedAverage = THREE.MathUtils.lerp(boss.userData.lastAvg || 0, average, deltaTime * 5);
    boss.userData.lastAvg = smoothedAverage;
    const maxSway = (frustumWidth / 2) * (BOSS_SWAY_MAX_FRACTION + smoothedAverage * BOSS_SWAY_AVG_FACTOR + smoothedLowMid * BOSS_SWAY_LOWMID_FACTOR);
    const targetX = Math.sin(elapsedTime * swaySpeed) * maxSway;
    // Smoothly move towards the target X position
    boss.position.x = THREE.MathUtils.lerp(boss.position.x, targetX, deltaTime * 8);
    // Keep Y position fixed relative to the camera top
    boss.position.y = camera.top - 1.5;

    // --- Pulsating Scale ---
    const baseScale = BOSS_SCALE_BASE;
    const pulseAmount = smoothedBass * BOSS_SCALE_PULSE_FACTOR;
    // Use sine wave for pulsing effect, influenced by bass
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + smoothedBass)) * 0.5);
    const currentScale = boss.scale.x;
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, BOSS_SCALE_LERP_FACTOR * deltaTime);
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    // Ensure bounding sphere is calculated for collisions/offsets
    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();

    // --- Color Shifting ---
    const targetColor = new THREE.Color(BOSS_COLOR_BASE).offsetHSL(
        (smoothedTreble - smoothedLowMid) * 0.08, // Shift hue based on treble/mid balance
        0, // Keep saturation constant
        smoothedIntensity * 0.15 // Adjust lightness based on intensity
    );
    boss.material.color.lerp(targetColor, 4 * deltaTime);

    // --- Emissive Intensity and Color ---
    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xffaa00), smoothedBass * 0.8 + smoothedLowMid * 0.2); // Shift towards orange/yellow with bass/mids
    boss.material.emissive.lerp(targetEmissiveColor, 8 * deltaTime);
    boss.material.emissiveIntensity = BOSS_EMISSIVE_INTENSITY_BASE + smoothedBass * BOSS_EMISSIVE_INTENSITY_BASS_FACTOR + smoothedIntensity * BOSS_EMISSIVE_INTENSITY_FACTOR;

    // --- Point Light Update (if exists) ---
    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2); // Position light slightly in front
        const targetLightIntensity = (smoothedBass * BOSS_LIGHT_BASS_FACTOR + smoothedIntensity * BOSS_LIGHT_INTENSITY_FACTOR) * (1.0 + difficultyFactor * BOSS_LIGHT_DIFFICULTY_FACTOR);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, BOSS_LIGHT_LERP_FACTOR * deltaTime);
        bossLight.color.lerp(targetEmissiveColor, 4 * deltaTime); // Match emissive color
    }

    // --- Rotation ---
    const rotSpeedFactor = BOSS_ROTATION_SPEED_BASE + smoothedIntensity * BOSS_ROTATION_SPEED_INTENSITY_FACTOR + difficultyFactor * BOSS_ROTATION_SPEED_DIFFICULTY_FACTOR;
    // Apply rotation based on delta time for frame rate independence
    boss.rotation.x = (boss.rotation.x + (0.006 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2); // Simulate 60fps speed
    boss.rotation.y = (boss.rotation.y + (0.009 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);

    // --- Proximity Bomb Logic ---
    if (settings.enableProximityBombs && player && player.visible) {
        const distanceSq = boss.position.distanceToSquared(player.position);
        const thresholdSq = PROXIMITY_BOMB_THRESHOLD_DISTANCE * PROXIMITY_BOMB_THRESHOLD_DISTANCE;

        if (distanceSq < thresholdSq) {
            const now = performance.now();
            // Dynamic cooldown based on intensity (less intense = longer cooldown)
            const dynamicCooldown = PROXIMITY_BOMB_COOLDOWN_BASE + (1.0 - smoothedIntensity) * PROXIMITY_BOMB_COOLDOWN_INTENSITY_FACTOR;
            const timeSinceLastBomb = now - (state.lastBombDropTime || 0);

            // Check cooldown, audio trigger (using raw bass for punchiness)
            if (timeSinceLastBomb > dynamicCooldown && bass > PROXIMITY_BOMB_AUDIO_TRIGGER_THRESHOLD) {
                 console.log(`Player close (${Math.sqrt(distanceSq).toFixed(1)} < ${PROXIMITY_BOMB_THRESHOLD_DISTANCE}), bass (${bass.toFixed(2)} > ${PROXIMITY_BOMB_AUDIO_TRIGGER_THRESHOLD}), cooldown (${timeSinceLastBomb.toFixed(0)} > ${dynamicCooldown.toFixed(0)}) -> Dropping bomb!`);
                spawnBullet({
                    type: 'bomb',
                    targetX: player.position.x // Target player's current X
                });
                state.lastBombDropTime = now; // Update last drop time
            }
        }
    }
}