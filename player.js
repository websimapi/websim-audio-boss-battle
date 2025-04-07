// --- Player Logic ---
import * as THREE from 'three';
import { PLAYER_RADIUS, PLAYER_COLOR_NORMAL, PLAYER_COLOR_HIT, PLAYER_HIT_DURATION, PLAYER_BASE_SPEED, MOUSE_FOLLOW_LERP_FACTOR, PLAYER_REGEN_RATE, PLAYER_REGEN_INTERVAL } from './config.js';
import { state } from './game.js'; // Access game state like keys, controlScheme, health, etc.
import { applyDamage } from './game.js'; // To handle boss collision damage
import { getCameraViewBounds, clampPositionToView } from './utils.js'; // Import utilities

export function createPlayer(scene) {
    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16); 
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    const player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.userData.lastBossDamageTime = 0; // Initialize collision cooldown timer
    scene.add(player);
    return player;
}

export function updatePlayer(deltaTime, player, camera, renderer, mouseTargetWorldPosition) {
    if (!player || !player.visible || !renderer || !camera) return;

    const playerRadius = PLAYER_RADIUS;
    const bounds = getCameraViewBounds(camera, renderer); // Get current view bounds

    if (state.settings.controlScheme === 'wasd') {
        let dx = 0;
        let dy = 0;
        // Use state.keys directly
        if (state.keys['arrowleft'] || state.keys['a']) dx -= 1;
        if (state.keys['arrowright'] || state.keys['d']) dx += 1;
        if (state.keys['arrowup'] || state.keys['w']) dy += 1;
        if (state.keys['arrowdown'] || state.keys['s']) dy -= 1;

        const moveVector = new THREE.Vector2(dx, dy);
        if (moveVector.lengthSq() > 0) {
            moveVector.normalize();
        }

        player.position.x += moveVector.x * PLAYER_BASE_SPEED * deltaTime;
        player.position.y += moveVector.y * PLAYER_BASE_SPEED * deltaTime;

    } else if (state.settings.controlScheme === 'mouse') {
        // Ensure mouseTargetWorldPosition is clamped before lerping
        // (Clamping is now done in handleMouseMove where it's calculated)
        player.position.lerp(mouseTargetWorldPosition, Math.min(1, deltaTime * MOUSE_FOLLOW_LERP_FACTOR));
    }

    // Clamp player position using the utility function
    clampPositionToView(player.position, playerRadius, bounds);
}

export function handlePlayerHit() {
    if (!state.player || state.playerHealth <= 0) return;

    state.player.material.color.set(PLAYER_COLOR_HIT);
    setTimeout(() => {
        if (state.gameRunning && state.player && state.player.material && state.playerHealth > 0) {
            state.player.material.color.set(PLAYER_COLOR_NORMAL);
        }
    }, PLAYER_HIT_DURATION);
}

export function handleRegeneration(currentTime) {
    const actualRegenRate = PLAYER_REGEN_RATE * state.settings.regenMultiplier;

    if (!state.gameRunning || state.playerHealth <= 0 || state.playerHealth >= state.maxHealth || actualRegenRate <= 0) {
        return; 
    }

    const regenInterval = PLAYER_REGEN_INTERVAL; 

    if (currentTime - state.lastRegenTime >= regenInterval) {
        state.playerHealth = Math.min(state.maxHealth, state.playerHealth + actualRegenRate);
        state.playerHealth = Math.round(state.playerHealth); 
        state.lastRegenTime = currentTime; 
        console.log(`Regenerated ${actualRegenRate.toFixed(1)} HP. Current: ${state.playerHealth}`);
        return true; 
    }
    return false; 
}

export function checkBossCollision(player, boss) {
    if (!player || !player.visible || !boss || !boss.visible || !boss.geometry || !boss.geometry.boundingSphere) {
        return; 
    }

    const playerRadius = PLAYER_RADIUS;
    const playerCenter = player.position;

    const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x; 
    const bossCenter = boss.position;
    const bossCollisionRadius = bossRadius * 0.8; 

    const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
    const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

    if (playerBossDistanceSq <= playerBossRadiiSumSq) {
        const bossDamageCooldown = 250; 
        const now = performance.now();
        if (!player.userData.lastBossDamageTime || (now - player.userData.lastBossDamageTime > bossDamageCooldown)) {
            const bass = state.audioData?.smoothedBass ?? 0; 
            const bossDamage = 10 + Math.floor(bass * 15);
            applyDamage(bossDamage, 'boss'); 
            player.userData.lastBossDamageTime = now; 
        }
    }
}