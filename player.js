// --- Player Logic ---
import * as THREE from 'three';
import { PLAYER_RADIUS, PLAYER_COLOR_NORMAL, PLAYER_COLOR_HIT, PLAYER_HIT_DURATION, PLAYER_BASE_SPEED, MOUSE_FOLLOW_LERP_FACTOR, PLAYER_REGEN_RATE, PLAYER_REGEN_INTERVAL } from './config.js';
import { state } from './state.js'; // Access game state like keys, controlScheme, health, etc.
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
    player.position.z = 0; // Ensure player is at z=0
    scene.add(player);
    return player;
}

// --- Multiplayer: Create visual representation for other players ---
// Simple visual for now
export function createOtherPlayerMesh(scene) {
     const otherPlayerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS * 0.8, 12); // Slightly smaller circle
     const otherPlayerMaterial = new THREE.MeshBasicMaterial({
         color: 0x00aaff, // Different color
         transparent: true,
         opacity: 0.7,
         side: THREE.DoubleSide
     });
     const otherPlayerMesh = new THREE.Mesh(otherPlayerGeometry, otherPlayerMaterial);
     otherPlayerMesh.position.z = -0.1; // Slightly behind local player
     otherPlayerMesh.visible = false; // Start hidden
     scene.add(otherPlayerMesh);
     return otherPlayerMesh;
}

// Update visual appearance of other players based on their presence data
export function updateOtherPlayerVisuals(mesh, playerData) {
     if (!mesh || !playerData) return;

     // Update color/opacity based on health/status
     if (playerData.isDead) {
         mesh.material.color.setHex(0x888888); // Grey out if dead
         mesh.material.opacity = 0.4;
     } else {
         // Maybe lerp color based on health? For now, fixed color.
         mesh.material.color.setHex(0x00aaff); // Back to default color
          // Lerp opacity based on health?
         const maxHealth = state.settings?.startHealth || 100;
         const healthRatio = (playerData.health !== undefined && maxHealth > 0)
            ? Math.max(0, Math.min(1, playerData.health / maxHealth))
            : 1;
         mesh.material.opacity = 0.4 + healthRatio * 0.4; // Opacity from 0.4 to 0.8 based on health
     }
     mesh.visible = true; // Make sure it's visible if we are updating it
}


// Updates player position from replay data
function updatePlayerPositionFromReplayData(deltaTime, player) {
    // ... existing replay position logic ...
    const { replayData, elapsedTime, replayIndex } = state;
    if (!replayData || replayData.length === 0 || !player) return;

    if (replayIndex < 0 || replayIndex >= replayData.length - 1) {
        const pos = replayData[replayIndex] ?? replayData[0] ?? { x: 0, y: -5 };
        player.position.x = pos.x;
        player.position.y = pos.y;
        return;
    }

    const dataPoint1 = replayData[replayIndex];
    const dataPoint2 = replayData[replayIndex + 1];

    if (!dataPoint1 || !dataPoint2 || dataPoint1.t === dataPoint2.t) {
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

    // --- Check Replay/Spectator Mode ---
    if (state.replayMode) { // replayMode is used for SP replay AND MP spectating
        // If actually replaying SP data, use it
        if (state.replayData && state.replayData.length > 0 && !state.isMultiplayer) {
             updatePlayerPositionFromReplayData(deltaTime, player);
        } else {
             // If spectating MP or no replay data, hide the local player mesh
             player.visible = false;
        }

        // Visual style for replay/spectate (handled in game.js now?)
        // Make player semi-transparent during replay (if visible)
        if (player.visible && player.material instanceof THREE.MeshBasicMaterial && !player.material.transparent) {
            player.material.transparent = true;
            player.material.opacity = 0.6;
            player.material.needsUpdate = true;
        }
        // Health is handled in gameLoop for replay mode
        return; // Skip regular input handling in replay/spectate mode
    } else {
        // Ensure player is opaque when not in replay mode
        player.visible = true; // Make sure visible if active game
        if (player.material instanceof THREE.MeshBasicMaterial && player.material.transparent) {
            player.material.transparent = false;
            player.material.opacity = 1.0;
            player.material.needsUpdate = true;
        }
    }

    // --- Regular Input Handling (SP or Active MP Player) ---
    const playerRadius = PLAYER_RADIUS; // Use constant from config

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
        // Use state.keys which is updated in game.js event handlers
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
    player.position.z = 0; // Ensure player stays at z=0
}


export function handlePlayerHit() {
    // Visual hit flash, skip during replay/spectate
    if (state.replayMode || !state.player || state.playerHealth <= 0) return;

    // Ensure material exists and is basic material before changing color
    if (state.player.material instanceof THREE.MeshBasicMaterial) {
        state.player.material.color.set(PLAYER_COLOR_HIT);
        // Use requestAnimationFrame or simple check in game loop for reverting color? Timeout is less reliable.
        state.player.userData.hitEndTime = performance.now() + PLAYER_HIT_DURATION;

        // Color revert logic:
        // Check in updatePlayer or gameLoop if hitEndTime is reached
         // if (state.player.userData.hitEndTime && performance.now() > state.player.userData.hitEndTime) {
         //     if (state.gameRunning && state.player.material instanceof THREE.MeshBasicMaterial && !state.replayMode) {
         //         state.player.material.color.set(PLAYER_COLOR_NORMAL);
         //         state.player.userData.hitEndTime = 0; // Reset timer
         //     }
         // }
         // --- OR use timeout ---
         setTimeout(() => {
             // Check conditions *inside* the timeout
             if (state.gameRunning && state.player && state.player.material instanceof THREE.MeshBasicMaterial && state.playerHealth > 0 && !state.replayMode) {
                 state.player.material.color.set(PLAYER_COLOR_NORMAL);
             }
         }, PLAYER_HIT_DURATION);
    }
}

// Handle regeneration for the local player
export function handleRegeneration(currentTime) {
    // Only regenerate in normal game mode (SP or active MP)
    if (state.replayMode) return false;

    const actualRegenRate = PLAYER_REGEN_RATE * state.settings.regenMultiplier;

    // Stop if game not running, player dead, already full, or no regen applicable
    if (!state.gameRunning || state.playerHealth <= 0 || state.playerHealth >= state.maxHealth || actualRegenRate <= 0) {
        return false; // Return boolean indicating if regen occurred
    }

    const regenInterval = PLAYER_REGEN_INTERVAL;

    if (currentTime - state.lastRegenTime >= regenInterval) {
         const previousHealth = state.playerHealth;
        state.playerHealth = Math.min(state.maxHealth, state.playerHealth + actualRegenRate);
        // Round health after regeneration
        state.playerHealth = Math.round(state.playerHealth);
        state.lastRegenTime = currentTime;
        // UI update handled centrally
        console.log(`Regen: ${previousHealth} -> ${state.playerHealth}`);
        return true; // Indicate that regeneration happened
    }
    return false;
}


export function checkBossCollision(player, boss) {
    // Skip collision check in replay/spectate mode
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
            // Apply damage via central function (will update presence if MP)
            applyDamage(bossDamage, 'boss');
            // Record the time of damage for cooldown
            player.userData.lastBossDamageTime = now;
        }
    }
}