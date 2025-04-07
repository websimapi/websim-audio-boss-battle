// --- Player Logic ---
import * as THREE from 'three';
import { PLAYER_RADIUS, PLAYER_COLOR_NORMAL, PLAYER_COLOR_HIT, PLAYER_HIT_DURATION, PLAYER_BASE_SPEED, MOUSE_FOLLOW_LERP_FACTOR, PLAYER_REGEN_RATE, PLAYER_REGEN_INTERVAL } from './config.js';
import { state } from './game.js'; // Access game state like keys, controlScheme, health, etc.

// --- Geometry and Materials (potentially shared) ---
const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16);
const playerMaterial = new THREE.MeshBasicMaterial({
     color: PLAYER_COLOR_NORMAL,
     side: THREE.DoubleSide,
     transparent: true, // Allow opacity changes
     opacity: 1.0
});

const otherPlayerMaterial = new THREE.MeshBasicMaterial({
    color: 0x00aaff, // Different color for others
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.7
});

const deadPlayerMaterial = new THREE.MeshBasicMaterial({
     color: 0x555555,
     side: THREE.DoubleSide,
     transparent: true,
     opacity: 0.4
});

// Creates the *local* player's representation
export function createPlayer(scene) {
    const player = new THREE.Mesh(playerGeometry, playerMaterial.clone()); // Clone material
    player.userData.lastBossDamageTime = 0;
    player.position.z = 0.1; // Slightly in front
    scene.add(player);
    return player;
}

// Creates a representation for *another* player
export function createOtherPlayer(scene, peerData) {
    const mesh = new THREE.Mesh(playerGeometry, otherPlayerMaterial.clone()); // Use different material
    mesh.position.z = 0.0; // Slightly behind local player
    mesh.visible = false; // Initially hidden
    scene.add(mesh);
    // Store peer info for potential display (e.g., name tag)
    return { mesh: mesh, peerData: peerData };
}

// Removes another player's representation
export function removeOtherPlayer(scene, playerRep) {
     if (playerRep && playerRep.mesh) {
         scene.remove(playerRep.mesh);
         playerRep.mesh.geometry.dispose(); // Dispose geometry if not shared
         playerRep.mesh.material.dispose();
     }
}

// Updates visuals for other players based on their presence data
export function updateOtherPlayerVisuals(playerRep, playerData) {
    if (!playerRep || !playerRep.mesh) return;

    const isDead = playerData.isDead ?? false;
    const isSpectating = playerData.isSpectating ?? false;

    playerRep.mesh.visible = !isDead && !isSpectating && state.gameStatus === 'playing'; // Visible only if alive, not spectating, and game is playing

    // Example: Change material based on status
    if (isDead || isSpectating) {
         if (playerRep.mesh.material !== deadPlayerMaterial) {
            playerRep.mesh.material = deadPlayerMaterial; // Could use a shared dead material instance
         }
    } else {
        // Could potentially change color based on health here too
         if (playerRep.mesh.material !== otherPlayerMaterial) {
             playerRep.mesh.material = otherPlayerMaterial.clone(); // Use a clone if needs unique props later
         }
         // Lerp color based on health?
         const healthRatio = Math.max(0, Math.min(1, (playerData.health ?? 100) / (state.settings.startHealth || 100)));
         playerRep.mesh.material.color.setHex(0x00aaff).lerp(new THREE.Color(0xffaaaa), 1 - healthRatio);
         playerRep.mesh.material.opacity = 0.5 + healthRatio * 0.4; // Fade out slightly at low health
    }
     playerRep.mesh.material.needsUpdate = true;
}

// Updates the *local* player's position based on input
export function updatePlayer(deltaTime, player, camera, renderer, mouseTargetWorldPosition) {
    // This function now ONLY handles the local player's input and movement updates.
    // Visibility and status (dead/spectating) are handled by game.js logic.
    if (!player || !player.visible || state.isSpectating || state.isDead) return;

    // Regular Input Handling (from original function)
    const playerRadius = PLAYER_RADIUS;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    if (camera.left === camera.right || camera.bottom === camera.top) {
         console.warn("Camera bounds invalid during player update.");
         return;
    }
    // Corrected bounds calculation
    const minX = camera.left + playerRadius;
    const maxX = camera.right - playerRadius; // Corrected: subtract radius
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
        if (isFinite(mouseTargetWorldPosition.x) && isFinite(mouseTargetWorldPosition.y)) {
             player.position.lerp(mouseTargetWorldPosition, Math.min(1, deltaTime * MOUSE_FOLLOW_LERP_FACTOR));
        }
    }

    // Clamp position
    if (isFinite(minX) && isFinite(maxX) && isFinite(minY) && isFinite(maxY)) {
        player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
        player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
    } else {
         console.warn("Invalid bounds for player clamping.");
    }

    // NOTE: Sending presence updates is now handled in game.js gameLoop
}

// Visual effect for local player taking damage
export function handlePlayerHit() {
    // Skip if spectating, dead, or no player mesh
    if (state.isSpectating || state.isDead || !state.player || !state.player.material) return;

    // Ensure material exists and has color property
    if (state.player.material.color) {
        const originalColor = state.player.material.color.clone(); // Store original color? Or assume PLAYER_COLOR_NORMAL
        state.player.material.color.set(PLAYER_COLOR_HIT);
        setTimeout(() => {
            // Check conditions *inside* the timeout
            if (state.gameRunning && state.player && state.player.material.color && !state.isDead && !state.isSpectating) {
                state.player.material.color.set(PLAYER_COLOR_NORMAL); // Reset to normal
            }
        }, PLAYER_HIT_DURATION);
    }
}

// Handles local player regeneration calculation
export function handleRegeneration(currentTime) {
    if (state.isSpectating || state.isDead) return false; // No regen if spectating/dead

    const actualRegenRate = PLAYER_REGEN_RATE * state.settings.regenMultiplier;
    const currentHealth = state.playerHealth; // Use local state
    const maxHealth = state.maxHealth;

    if (!state.gameRunning || currentHealth <= 0 || currentHealth >= maxHealth || actualRegenRate <= 0) {
        return false;
    }

    const regenInterval = PLAYER_REGEN_INTERVAL;

    if (currentTime - state.lastRegenTime >= regenInterval) {
        const newHealth = Math.min(maxHealth, currentHealth + actualRegenRate);
        const roundedNewHealth = Math.round(newHealth);

        // Only update if health actually changed
        if (roundedNewHealth > currentHealth) {
             state.playerHealth = roundedNewHealth; // Update local state
             state.lastRegenTime = currentTime;

             // Update presence with the new health
             state.room.updatePresence({ health: roundedNewHealth });
             console.log(`Regenerated health to ${roundedNewHealth}`);

             // UI update handled centrally
             return true;
        }
    }
    return false;
}

// Check collision between the *local* player and the boss
export function checkBossCollision(player, boss) {
    if (state.isSpectating || state.isDead || !player || !player.visible || !boss || !boss.visible || !boss.geometry?.boundingSphere) {
        return; // Skip check
    }

    const playerRadius = PLAYER_RADIUS;
    const playerCenter = player.position;
    const bossRadius = boss.geometry.boundingSphere.radius * Math.max(boss.scale.x, boss.scale.y, boss.scale.z);
    const bossCenter = boss.position;
    const bossCollisionRadius = bossRadius * 0.8; // Effective radius

    const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
    const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

    if (playerBossDistanceSq <= playerBossRadiiSumSq) {
        const bossDamageCooldown = 250;
        const now = performance.now();
        if (!player.userData.lastBossDamageTime || (now - player.userData.lastBossDamageTime > bossDamageCooldown)) {
            const bass = state.audioData?.smoothedBass ?? 0;
            const bossDamage = 10 + Math.floor(bass * 15);

            console.log(`Local boss collision, requesting damage (Amount: ${bossDamage})`);
            // Send presence update request to self for damage
            state.room.requestPresenceUpdate(state.clientId, { type: 'damage', amount: bossDamage });

            player.userData.lastBossDamageTime = now; // Record time locally for cooldown visual/feel
        }
    }
}