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

export function updatePlayer(deltaTime, player, camera, renderer, mouseTargetWorldPosition) {
    if (!player || !player.visible) return;

    const playerRadius = PLAYER_RADIUS;

    // Calculate movement boundaries based on camera view
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const minX = camera.left + playerRadius; // Use camera.left/right directly
    const maxX = camera.right - playerRadius;
    const minY = camera.bottom + playerRadius;
    const maxY = camera.top - playerRadius;


    if (state.controlScheme === 'wasd') {
        let dx = 0;
        let dy = 0;
        if (state.keys['arrowleft'] || state.keys['a']) dx -= 1;
        if (state.keys['arrowright'] || state.keys['d']) dx += 1;
        if (state.keys['arrowup'] || state.keys['w']) dy += 1;
        if (state.keys['arrowdown'] || state.keys['s']) dy -= 1;

        const moveVector = new THREE.Vector2(dx, dy);
        if (moveVector.lengthSq() > 0) { // Use lengthSq for efficiency
            moveVector.normalize();
        }

        player.position.x += moveVector.x * PLAYER_BASE_SPEED * deltaTime;
        player.position.y += moveVector.y * PLAYER_BASE_SPEED * deltaTime;

    } else if (state.controlScheme === 'mouse') {
        // Smoothly interpolate player position towards the mouse target
        player.position.lerp(mouseTargetWorldPosition, Math.min(1, deltaTime * MOUSE_FOLLOW_LERP_FACTOR));
    }

    // Clamp player position to boundaries
    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
}

export function handlePlayerHit() {
     if (!state.player || state.playerHealth <= 0) return;

    state.player.material.color.set(PLAYER_COLOR_HIT);
    setTimeout(() => {
        // Check if game is still running and player exists before resetting color
        if (state.gameRunning && state.player && state.player.material && state.playerHealth > 0) {
            state.player.material.color.set(PLAYER_COLOR_NORMAL);
        }
    }, PLAYER_HIT_DURATION);
}

export function handleRegeneration(currentTime) {
    const actualRegenRate = PLAYER_REGEN_RATE * state.settings.regenMultiplier;

    if (!state.gameRunning || state.playerHealth <= 0 || state.playerHealth >= state.maxHealth || actualRegenRate <= 0) {
        return; // No regeneration needed or possible
    }

    const regenInterval = PLAYER_REGEN_INTERVAL; // ms

    if (currentTime - state.lastRegenTime >= regenInterval) {
        state.playerHealth = Math.min(state.maxHealth, state.playerHealth + actualRegenRate);
        state.playerHealth = Math.round(state.playerHealth); // Keep health as integer
        state.lastRegenTime = currentTime; // Update last regen time
        console.log(`Regenerated ${actualRegenRate.toFixed(1)} HP. Current: ${state.playerHealth}`);
        // Update UI (handled in game.js or ui.js)
        return true; // Indicate that regeneration happened
    }
    return false; // Indicate no regeneration happened this frame
}

export function checkBossCollision(player, boss) {
     if (!player || !player.visible || !boss || !boss.visible || !boss.geometry || !boss.geometry.boundingSphere) {
         return; // Can't check collision if objects are missing or invisible
     }

    const playerRadius = PLAYER_RADIUS;
    const playerCenter = player.position;

    const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x; // Use current scale
    const bossCenter = boss.position;
    const bossCollisionRadius = bossRadius * 0.8; // Use a slightly smaller radius for feel

    const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
    const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

    if (playerBossDistanceSq <= playerBossRadiiSumSq) {
        const bossDamageCooldown = 250; // ms
        const now = performance.now();
        if (!player.userData.lastBossDamageTime || (now - player.userData.lastBossDamageTime > bossDamageCooldown)) {
             // Access bass intensity from game state
            const bass = state.audioData?.smoothedBass ?? 0; // Use smoothed bass if available
            const bossDamage = 10 + Math.floor(bass * 15);
            applyDamage(bossDamage, 'boss'); // Call the damage function from game.js
            player.userData.lastBossDamageTime = now; // Record damage time
        }
    }
}