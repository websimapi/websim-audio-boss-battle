import * as THREE from 'three';
import {
    PLAYER_RADIUS, PLAYER_COLOR_NORMAL, PLAYER_COLOR_HIT, PLAYER_HIT_DURATION,
    PLAYER_REGEN_RATE_BASE, PLAYER_REGEN_INTERVAL, settings,
    playerHealthDisplay, gameContainer 
} from './config.js';
import { camera, renderer, shakeCamera } from './scene.js'; 
import { updateHealthVisuals } from './ui.js'; 

export let player;
export let playerHealth = 100; 
export let MAX_HEALTH = 100; 
let lastRegenTime = 0;
let keys = {}; 
let mousePosition = new THREE.Vector2(); 
let mouseTargetWorldPosition = new THREE.Vector3(); 

export function createPlayer() {
    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16); 
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.userData = {}; 
    console.log("Player created");
    return player;
}

export function resetPlayerState() {
    MAX_HEALTH = settings.startHealth; 
    playerHealth = MAX_HEALTH;
    lastRegenTime = performance.now(); 

    if (player) {
        player.position.set(0, camera.bottom + PLAYER_RADIUS + 0.5, 0); 
        player.rotation.set(0, 0, 0);
        player.material.color.set(PLAYER_COLOR_NORMAL);
        player.visible = true;
        player.userData = {}; 
        mouseTargetWorldPosition.copy(player.position); 
    }
    keys = {};
    mousePosition.set(0, 0);

    if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth.toString();
    updateHealthVisuals(playerHealth, MAX_HEALTH); 
}

export function handleKeyDown(event) {
    if (settings.controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = true;
    }
}

export function handleKeyUp(event) {
     if (settings.controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = false;
    }
}

export function handleMouseMove(event) {
    if (settings.controlScheme === 'mouse' && player) { 
        const rect = gameContainer.getBoundingClientRect();
        mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        const targetPosNDC = new THREE.Vector3(mousePosition.x, mousePosition.y, 0.5); 
        targetPosNDC.unproject(camera);

        const aspect = renderer.domElement.width / renderer.domElement.height;
        const frustumHeight = camera.top - camera.bottom;
        const frustumWidth = frustumHeight * aspect;
        const minX = camera.left + PLAYER_RADIUS;   
        const maxX = camera.right - PLAYER_RADIUS;
        const minY = camera.bottom + PLAYER_RADIUS;
        const maxY = camera.top - PLAYER_RADIUS;

        mouseTargetWorldPosition.x = Math.max(minX, Math.min(maxX, targetPosNDC.x));
        mouseTargetWorldPosition.y = Math.max(minY, Math.min(maxY, targetPosNDC.y));
        mouseTargetWorldPosition.z = player.position.z; 
    }
}

export function handleMouseLeave() {
     mouseTargetWorldPosition.copy(player.position);
}

export function updatePlayer(deltaTime, gameState) {
    if (!player || !gameState.gameRunning) return; 

    const baseSpeed = 7.5; 

    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const minX = camera.left + PLAYER_RADIUS;
    const maxX = camera.right - PLAYER_RADIUS;
    const minY = camera.bottom + PLAYER_RADIUS;
    const maxY = camera.top - PLAYER_RADIUS;

    if (settings.controlScheme === 'wasd') {
        let dx = 0;
        let dy = 0;
        if (keys['arrowleft'] || keys['a']) dx -= 1;
        if (keys['arrowright'] || keys['d']) dx += 1;
        if (keys['arrowup'] || keys['w']) dy += 1;
        if (keys['arrowdown'] || keys['s']) dy -= 1;

        const moveVector = new THREE.Vector2(dx, dy);
        if (moveVector.lengthSq() > 0) { 
            moveVector.normalize();
        }

        player.position.x += moveVector.x * baseSpeed * deltaTime;
        player.position.y += moveVector.y * baseSpeed * deltaTime;

    } else if (settings.controlScheme === 'mouse') {
        player.position.lerp(mouseTargetWorldPosition, Math.min(1, deltaTime * 15)); 
    }

    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
}

export function applyDamage(amount, source, gameState) {
    if (!player || playerHealth <= 0 || !gameState.gameRunning) return;

    playerHealth -= amount;
    playerHealth = Math.max(0, playerHealth); 
    if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth.toString(); 

    console.log(`Hit! Source: ${source}, Damage: ${amount}, Health Left: ${playerHealth}`);
    updateHealthVisuals(playerHealth, MAX_HEALTH); 

    player.material.color.set(PLAYER_COLOR_HIT);
    setTimeout(() => {
        if (player && player.material && playerHealth > 0) {
            player.material.color.set(PLAYER_COLOR_NORMAL);
        }
    }, PLAYER_HIT_DURATION);

    const shakeAmount = (source === 'boss') ? 0.15 : 0.1;
    const shakeDur = (source === 'boss') ? 150 : 120;
    shakeCamera(shakeAmount, shakeDur); 

    if (playerHealth <= 0) {
        console.log("Player health reached zero. Triggering stopGame.");
        gameState.playerDefeated = true; 
    }
}

export function handleRegeneration(currentTime, gameState) {
    const actualRegenRate = PLAYER_REGEN_RATE_BASE * settings.regenMultiplier;

    if (!gameState.gameRunning || playerHealth <= 0 || playerHealth >= MAX_HEALTH || actualRegenRate <= 0) {
        return; 
    }

    if (currentTime - lastRegenTime >= PLAYER_REGEN_INTERVAL) {
        playerHealth = Math.min(MAX_HEALTH, playerHealth + actualRegenRate);
        playerHealth = Math.round(playerHealth); 

        if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth.toString();
        lastRegenTime = currentTime; 

        updateHealthVisuals(playerHealth, MAX_HEALTH); 

        if (actualRegenRate > 0) {
           console.log(`Regenerated ${actualRegenRate.toFixed(1)} HP. Current: ${playerHealth}`);
        }
    }
}

export function checkPlayerCollisions(bullets, boss, gameState) {
    if (!player || !player.visible || playerHealth <= 0 || !gameState.gameRunning) return []; 

    const playerCenter = player.position;
    const collidedBulletIndices = []; 

    for (let i = bullets.length - 1; i >= 0; i--) { 
        const bullet = bullets[i];
        if (!bullet || !bullet.userData || !bullet.geometry) continue;

        const bulletRadius = bullet.userData.radius ?? (bullet.geometry.parameters?.radius || 0.1);
        const bulletCenter = bullet.position;

        const distanceSq = playerCenter.distanceToSquared(bulletCenter);
        const radiiSumSq = Math.pow(PLAYER_RADIUS + bulletRadius, 2);

        if (distanceSq <= radiiSumSq) {
            const damage = bullet.userData.damage ?? 5; 
            applyDamage(damage, 'bullet', gameState);
            collidedBulletIndices.push(i); 

            if (gameState.playerDefeated) break;
        }
    }

    if (!gameState.playerDefeated && boss && boss.visible && boss.geometry) {
        if (!boss.geometry.boundingSphere) {
            boss.geometry.computeBoundingSphere();
        }
        if (boss.geometry.boundingSphere) {
            const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x; 
            const bossCenter = boss.position;
            const bossCollisionRadiusFactor = 0.8; 
            const effectiveBossRadius = bossRadius * bossCollisionRadiusFactor;

            const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
            const playerBossRadiiSumSq = Math.pow(PLAYER_RADIUS + effectiveBossRadius, 2);

            if (playerBossDistanceSq <= playerBossRadiiSumSq) {
                const bossDamageCooldown = 250; 
                const now = performance.now();
                if (!player.userData.lastBossDamageTime) {
                    player.userData.lastBossDamageTime = 0;
                }

                if (now - player.userData.lastBossDamageTime > bossDamageCooldown) {
                    const bossDamage = 10 + Math.floor(gameState.difficultyFactor * 5); 
                    applyDamage(bossDamage, 'boss', gameState);
                    player.userData.lastBossDamageTime = now;

                    if (gameState.playerDefeated) break;
                }
            }
        } else {
            console.warn("Boss geometry or bounding sphere not available for collision check.");
        }
    }

    return collidedBulletIndices; 
}