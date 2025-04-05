import * as THREE from 'three';
import * as State from './state.js';
import * as Constants from './constants.js';
import * as Graphics from './graphicsManager.js'; 
import * as UI from './uiManager.js'; 

export function startGame(scene, player, bullets) {
    State.resetPlayerState();
    State.resetGameStartTime();
    State.setGameState('playing');
    Graphics.clearAllBullets(); 
    if (player) {
        player.position.set(0, Constants.PLAYER_BASE_Y, 0);
        playerTargetPosition.copy(player.position); 
        if (player.shadowMesh) player.shadowMesh.visible = false; 
    }
    UI.updateHealth(State.getPlayerHealth());
    UI.updateTimeSurvived(0);
    UI.updateJumpStatus(false, 0); 
}

export function gameOver() {
    State.setGameState('gameover');
}

export function updateGameLogic(currentTime, player, boss, bullets, scene, intensity) {
    if (State.getGameState() !== 'playing') return;
    maybeSpawnBullet(currentTime, player, boss, intensity);
    checkCollisions(currentTime, player, boss, bullets, scene);
}

export function attemptJump(currentTime, player) {
    if (State.getGameState() !== 'playing') return;
    const timeSinceLastJumpEnd = currentTime - State.getLastJumpEndTime();
    if (!State.isJumping() && timeSinceLastJumpEnd >= Constants.JUMP_COOLDOWN) {
        State.setJumping(true);
        State.setJumpStartTime(currentTime);
        if (player && player.shadowMesh) {
            player.shadowMesh.visible = true;
            player.shadowMesh.scale.set(Constants.PLAYER_SHADOW_SIZE, Constants.PLAYER_SHADOW_SIZE, 1);
            player.shadowMesh.material.opacity = Constants.PLAYER_SHADOW_OPACITY;
            player.shadowMesh.position.x = player.position.x;
            player.shadowMesh.position.z = player.position.z;
            player.shadowMesh.position.y = Constants.PLAYER_SHADOW_BASE_Y;
        }
    }
}

function maybeSpawnBullet(currentTime, player, boss, intensity) {
    const spawnChance = intensity / Constants.BULLET_SPAWN_RATE_FACTOR;
    const bullets = Graphics.getBullets(); 

    if (Math.random() * 255 < spawnChance && bullets.length < Constants.BULLET_MAX_COUNT) {
        const startPosition = boss.position.clone();
        const targetPosition = player.position.clone().add(
            new THREE.Vector3(
                (Math.random() - 0.5) * 5, 
                (Math.random() - 0.5) * 3, 
                0 
            )
        );
        const direction = targetPosition.sub(startPosition).normalize();
        const speed = Constants.BULLET_BASE_SPEED + (intensity / 1500); 

        const bulletData = {
            position: startPosition,
            velocity: direction.multiplyScalar(speed), 
            spawnTime: currentTime,
            intensity: intensity 
        };

        Graphics.addBullet(bulletData); 
    }
}

function checkCollisions(currentTime, player, boss, bullets, scene) {
    if (!player || !boss) return; 

    const isInvulnerable = (currentTime - State.getLastHitTime()) < Constants.COLLISION_COOLDOWN;

    if (player.material) { 
        const playerColor = isInvulnerable ? 0xffff00 : 0x00cc00; 
        if (player.material.color.getHex() !== playerColor) {
            player.material.color.setHex(playerColor);
        }
    }

    if (isInvulnerable) {
        return; 
    }

    if (!State.isJumping()) {
        const playerCollider = new THREE.Sphere(player.position, Constants.PLAYER_SIZE);
        const currentBullets = Graphics.getBullets(); 

        for (let i = currentBullets.length - 1; i >= 0; i--) {
            const bullet = currentBullets[i];
            if (!bullet || !bullet.mesh) continue; 

            const bulletCollider = new THREE.Sphere(bullet.mesh.position, bullet.size * 0.5); 

            if (playerCollider.intersectsSphere(bulletCollider)) {
                console.log("Hit by bullet!");
                handlePlayerHit(currentTime, Constants.DAMAGE_PER_BULLET, player);
                Graphics.removeBullet(bullet); 
                break; 
            }
        }
    }

    if (!State.isJumping()) {
        const playerCollider = new THREE.Sphere(player.position, Constants.PLAYER_SIZE);
        const bossCollider = new THREE.Sphere(boss.position, Constants.BOSS_SIZE);
        if (playerCollider.intersectsSphere(bossCollider)) {
            console.log("Hit by boss!");
            handlePlayerHit(currentTime, Constants.DAMAGE_PER_BOSS_COLLISION, player);
            const pushDirection = player.position.clone().sub(boss.position).normalize();
            player.position.add(pushDirection.multiplyScalar(0.8)); 
        }
    }
}

function handlePlayerHit(currentTime, damage, player) {
    State.decreasePlayerHealth(damage);
    State.setLastHitTime(currentTime); 
    if (player.material) {
        player.material.color.setHex(0xff0000);
    }
}