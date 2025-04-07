// --- Player Logic ---
import * as THREE from 'three';
import { PLAYER_RADIUS, PLAYER_COLOR_NORMAL, PLAYER_COLOR_HIT, PLAYER_HIT_DURATION, PLAYER_BASE_SPEED, MOUSE_FOLLOW_LERP_FACTOR, PLAYER_REGEN_RATE, PLAYER_REGEN_INTERVAL } from './config.js';
import { state } from './game.js'; // Access game state like keys, controlScheme, health, etc.
import { applyDamage } from './game.js'; // To handle boss collision damage

export function createPlayer(scene) {
    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16);
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    const player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.userData.lastBossDamageTime = 0; // Initialize collision cooldown timer
    scene.add(player);
    return player;
}

// New function to update player position from replay data
function updatePlayerFromReplayData(deltaTime, player) {
    const { replayData, elapsedTime, replayIndex } = state;
    if (!replayData || replayData.length === 0 || !player) return;

    // Ensure replayIndex is valid
    if (state.replayIndex === undefined || state.replayIndex < 0 || state.replayIndex >= replayData.length -1) {
        // Handle edge cases: Start of replay or somehow index is invalid
        state.replayIndex = 0;
        if (replayData.length > 0) {
            player.position.x = replayData[0].x;
            player.position.y = replayData[0].y;
        }
        return;
    }

    // Find the segment containing the current elapsedTime
    while (state.replayIndex < replayData.length - 2 && elapsedTime >= replayData[state.replayIndex + 1].t) {
        state.replayIndex++;
    }

    // Interpolate between the current and next data points
    const dataPoint1 = replayData[state.replayIndex];
    const dataPoint2 = replayData[state.replayIndex + 1];

    if (!dataPoint1 || !dataPoint2 || dataPoint1.t === dataPoint2.t) {
        // Avoid division by zero or invalid data
        player.position.x = dataPoint1?.x ?? player.position.x;
        player.position.y = dataPoint1?.y ?? player.position.y;
        return;
    }

    const alpha = Math.max(0, Math.min(1, (elapsedTime - dataPoint1.t) / (dataPoint2.t - dataPoint1.t)));

    player.position.x = THREE.MathUtils.lerp(dataPoint1.x, dataPoint2.x, alpha);
    player.position.y = THREE.MathUtils.lerp(dataPoint1.y, dataPoint2.y, alpha);
}

export function updatePlayer(deltaTime, player, camera, renderer, mouseTargetWorldPosition) {
    if (!player || !player.visible) return;

    // --- Check Replay Mode ---
    if (state.replayMode) {
        updatePlayerFromReplayData(deltaTime, player);
        // Make player semi-transparent during replay
        if (player.material instanceof THREE.MeshBasicMaterial && player.material.opacity !== 0.6) {
            player.material.transparent = true;
            player.material.opacity = 0.6;
            player.material.needsUpdate = true;
        }
        return; // Skip regular input handling in replay mode
    } else {
        // Ensure player is opaque when not in replay mode
        if (player.material instanceof THREE.MeshBasicMaterial && player.material.opacity !== 1.0) {
            player.material.transparent = false;
            player.material.opacity = 1.0;
            player.material.needsUpdate = true;
        }
    }

    // --- Regular Input Handling ---
    const playerRadius = PLAYER_RADIUS;

    const aspect = renderer.domElement.width / renderer.domElement.height;
    const minX = camera.left + playerRadius;
    const maxX = camera.right - playerRadius;
    const minY = camera.bottom + playerRadius;
    const maxY = camera.top - playerRadius;

    if (state.settings.controlScheme === 'wasd') {
        let dx = 0;
        let dy = 0;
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
        player.position.lerp(mouseTargetWorldPosition, Math.min(1, deltaTime * MOUSE_FOLLOW_LERP_FACTOR));
    }

    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
}

export function handlePlayerHit() {
    // Do nothing during replay
    if (state.replayMode || !state.player || state.playerHealth <= 0) return;

    state.player.material.color.set(PLAYER_COLOR_HIT);
    setTimeout(() => {
        // Check gameRunning and player existence *inside* the timeout
        if (state.gameRunning && state.player && state.player.material && state.playerHealth > 0 && !state.replayMode) {
            state.player.material.color.set(PLAYER_COLOR_NORMAL);
        }
    }, PLAYER_HIT_DURATION);
}

export function handleRegeneration(currentTime) {
    // Do nothing during replay
    if (state.replayMode) return false;

    const actualRegenRate = PLAYER_REGEN_RATE * state.settings.regenMultiplier;

    if (!state.gameRunning || state.playerHealth <= 0 || state.playerHealth >= state.maxHealth || actualRegenRate <= 0) {
        return false; // Return boolean indicating if regen occurred
    }

    const regenInterval = PLAYER_REGEN_INTERVAL;

    if (currentTime - state.lastRegenTime >= regenInterval) {
        state.playerHealth = Math.min(state.maxHealth, state.playerHealth + actualRegenRate);
        state.playerHealth = Math.round(state.playerHealth);
        state.lastRegenTime = currentTime;
        return true;
    }
    return false;
}

export function checkBossCollision(player, boss) {
    // Do nothing during replay
    if (state.replayMode || !player || !player.visible || !boss || !boss.visible || !boss.geometry || !boss.geometry.boundingSphere) {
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