// --- Player Logic ---
import * as THREE from 'three';
import { PLAYER_RADIUS, PLAYER_COLOR_NORMAL, PLAYER_COLOR_HIT, PLAYER_HIT_DURATION, PLAYER_BASE_SPEED, MOUSE_FOLLOW_LERP_FACTOR, PLAYER_REGEN_RATE, PLAYER_REGEN_INTERVAL } from './config.js';
import { state } from './game.js'; // Access game state like keys, controlScheme, health, etc.
import { applyDamage } from './game.js'; // To handle boss collision damage

export function createPlayer(scene) {
    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16);
    // Use MeshBasicMaterial for simpler visuals, less affected by lighting
    const playerMaterial = new THREE.MeshBasicMaterial({
         color: PLAYER_COLOR_NORMAL,
         side: THREE.DoubleSide,
         transparent: false, // Initially opaque
         opacity: 1.0
    });
    const player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.userData.lastBossDamageTime = 0; // Initialize collision cooldown timer
    scene.add(player);
    return player;
}

// Updates player position from replay data
function updatePlayerPositionFromReplayData(deltaTime, player) {
    const { replayData, elapsedTime, replayIndex } = state;
    if (!replayData || replayData.length === 0 || !player) return;

    // replayIndex is updated and validated in the main gameLoop now
    if (replayIndex < 0 || replayIndex >= replayData.length - 1) {
        // Handle edge cases or invalid index - set to first/last known good position
        const pos = replayData[replayIndex] ?? replayData[0] ?? { x: 0, y: -5 }; // Fallbacks
        player.position.x = pos.x;
        player.position.y = pos.y;
        return;
    }

    // Interpolate between the current and next data points for smooth movement
    const dataPoint1 = replayData[replayIndex];
    const dataPoint2 = replayData[replayIndex + 1];

    if (!dataPoint1 || !dataPoint2 || dataPoint1.t === dataPoint2.t) {
        // Avoid division by zero or invalid data
        player.position.x = dataPoint1?.x ?? player.position.x;
        player.position.y = dataPoint1?.y ?? player.position.y;
        return;
    }

    // Calculate interpolation alpha (clamp between 0 and 1)
    const alpha = Math.max(0, Math.min(1, (elapsedTime - dataPoint1.t) / (dataPoint2.t - dataPoint1.t)));

    player.position.x = THREE.MathUtils.lerp(dataPoint1.x, dataPoint2.x, alpha);
    player.position.y = THREE.MathUtils.lerp(dataPoint1.y, dataPoint2.y, alpha);
}

export function updatePlayer(deltaTime, player, camera, renderer, mouseTargetWorldPosition) {
    if (!player || !player.visible) return;

    // --- Check Replay Mode ---
    if (state.replayMode) {
        updatePlayerPositionFromReplayData(deltaTime, player); // Update position only
        // Make player semi-transparent during replay
        if (player.material instanceof THREE.MeshBasicMaterial && !player.material.transparent) {
            player.material.transparent = true;
            player.material.opacity = 0.6;
            player.material.needsUpdate = true;
        }
        // Health is handled in gameLoop for replay mode
        return; // Skip regular input handling in replay mode
    } else {
        // Ensure player is opaque when not in replay mode
        if (player.material instanceof THREE.MeshBasicMaterial && player.material.transparent) {
            player.material.transparent = false;
            player.material.opacity = 1.0;
            player.material.needsUpdate = true;
        }
    }

    // --- Regular Input Handling ---
    const playerRadius = PLAYER_RADIUS;

    const aspect = renderer.domElement.width / renderer.domElement.height;
    // Ensure camera properties are valid before calculating bounds
    if (camera.left === camera.right || camera.bottom === camera.top) {
         console.warn("Camera bounds invalid during player update.");
         return; // Avoid NaN calculations
    }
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
        // Ensure target position is valid before lerping
        if (isFinite(mouseTargetWorldPosition.x) && isFinite(mouseTargetWorldPosition.y)) {
             player.position.lerp(mouseTargetWorldPosition, Math.min(1, deltaTime * MOUSE_FOLLOW_LERP_FACTOR));
        }
    }

    // Clamp position, ensuring bounds are valid numbers
    if (isFinite(minX) && isFinite(maxX) && isFinite(minY) && isFinite(maxY)) {
        player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
        player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
    } else {
         console.warn("Invalid bounds for player clamping.");
    }
}

export function handlePlayerHit() {
    // Visual hit flash, skip during replay
    if (state.replayMode || !state.player || state.playerHealth <= 0) return;

    // Ensure material exists and is basic material before changing color
    if (state.player.material instanceof THREE.MeshBasicMaterial) {
        state.player.material.color.set(PLAYER_COLOR_HIT);
        setTimeout(() => {
            // Check conditions *inside* the timeout
            if (state.gameRunning && state.player && state.player.material instanceof THREE.MeshBasicMaterial && state.playerHealth > 0 && !state.replayMode) {
                state.player.material.color.set(PLAYER_COLOR_NORMAL);
            }
        }, PLAYER_HIT_DURATION);
    }
}

export function handleRegeneration(currentTime) {
    // Only regenerate in normal game mode
    if (state.replayMode) return false;

    const actualRegenRate = PLAYER_REGEN_RATE * state.settings.regenMultiplier;

    // Stop if game not running, player dead, already full, or no regen applicable
    if (!state.gameRunning || state.playerHealth <= 0 || state.playerHealth >= state.maxHealth || actualRegenRate <= 0) {
        return false; // Return boolean indicating if regen occurred
    }

    const regenInterval = PLAYER_REGEN_INTERVAL;

    if (currentTime - state.lastRegenTime >= regenInterval) {
        state.playerHealth = Math.min(state.maxHealth, state.playerHealth + actualRegenRate);
        // Round health after regeneration
        state.playerHealth = Math.round(state.playerHealth);
        state.lastRegenTime = currentTime;
        // UI update is handled centrally in gameLoop now
        // updateGameStatsUI();
        // updateHealthVisuals();
        return true; // Indicate that regeneration happened
    }
    return false;
}

export function checkBossCollision(player, boss) {
    // Skip collision check in replay mode
    if (state.replayMode || !player || !player.visible || !boss || !boss.visible || !boss.geometry || !boss.geometry.boundingSphere) {
        return;
    }

    const playerRadius = PLAYER_RADIUS;
    const playerCenter = player.position;

    // Use boss's current scale for accurate radius
    const bossRadius = boss.geometry.boundingSphere.radius * Math.max(boss.scale.x, boss.scale.y, boss.scale.z); // Use max scale component
    const bossCenter = boss.position;
    // Effective collision radius might be slightly smaller than visual radius
    const bossCollisionRadius = bossRadius * 0.8;

    const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
    const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

    if (playerBossDistanceSq <= playerBossRadiiSumSq) {
        const bossDamageCooldown = 250; // Cooldown in milliseconds
        const now = performance.now();
        // Check cooldown using userData
        if (!player.userData.lastBossDamageTime || (now - player.userData.lastBossDamageTime > bossDamageCooldown)) {
            // Use smoothed bass for damage calculation if available
            const bass = state.audioData?.smoothedBass ?? 0;
            const bossDamage = 10 + Math.floor(bass * 15);
            // Apply damage via central function
            applyDamage(bossDamage, 'boss');
            // Record the time of damage for cooldown
            player.userData.lastBossDamageTime = now;
        }
    }
}