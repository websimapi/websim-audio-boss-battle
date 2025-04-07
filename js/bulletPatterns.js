import * as THREE from 'three';
import { settings, availablePatterns } from './config.js';
import { scene, camera, renderer, shakeCamera } from './scene.js';
import { player } from './player.js';
import { spawnBullet } from './bullets.js'; 

export function executeBulletPattern(patternName, boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState) {
    const {
        smoothedIntensity: intensity,
        smoothedBass: bass,
        smoothedLowMid: lowMid,
        smoothedHighMid: highMid,
        smoothedTreble: treble,
        average 
    } = audioData;
    const { setting_bulletDensity: densitySpawnMultiplier, setting_patternComplexity: complexityMultiplier } = settings;

    let bulletsToSpawn = 1;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    const ensureBossGeometry = (bossToCheck) => {
        if (!bossToCheck || !bossToCheck.geometry) return false;
        if (!bossToCheck.geometry.boundingSphere) {
             bossToCheck.geometry.computeBoundingSphere();
             if (!bossToCheck.geometry.boundingSphere) return false; 
        }
        return true;
    };


    const difficultyMultiplier = 1.0 + difficultyFactor * 1.3;
    const intensityMultiplier = 1.0 + intensity * 1.1;


    switch (patternName) {
        case 'randomSpread':
            if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2)
                             * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(boss, audioData, { 
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.4
                }, difficultyFactor, gameState);
            }
            break;

        case 'targetedStream':
             if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
            bulletsToSpawn = Math.floor((1 + intensity * 1.5)
                             * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const streamSpread = Math.PI / (6 + intensity * 7 + difficultyFactor * 4 * complexityMultiplier);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(boss, audioData, { 
                    targetPlayer: true,
                    spread: streamSpread,
                    speedBonus: (0.4 + intensity * 0.6 + highMid * 0.5) * (1.0 + difficultyFactor * 0.4)
                }, difficultyFactor, gameState);
            }
            break;

        case 'spiralOut':
             if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
             const spiralSpeed = (0.1 + intensity * 0.25 + highMid * 0.1 + treble * 0.1 + difficultyFactor * 0.15 * complexityMultiplier) * Math.PI * 2 / 60;
            bulletsToSpawn = Math.floor((1 + Math.floor(intensity * 2.5))
                             * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = (elapsedTime * spiralSpeed * 5) + (i * (Math.PI * 2 / bulletsToSpawn));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(boss, audioData, { 
                    direction: direction,
                    speedBonus: -0.8 + difficultyFactor * 0.2,
                    offsetY: spiralOffsetY,
                    offsetX: 0
                }, difficultyFactor, gameState);
            }
            break;

        case 'wallSweep':
             if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
            bulletsToSpawn = Math.floor((4 + Math.floor(intensity * 6 + lowMid * 4))
                            * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(3, bulletsToSpawn);
            const wallWidth = frustumWidth * (0.8 + intensity * 0.15);
            const wallOffsetY = -0.5 * boss.scale.y;
            const wallSpeedBonus = -1.0 + difficultyFactor * 0.5;
             const currentWallDirection = (Math.random() < 0.5 ? 1 : -1);
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1);
                const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                const driftFactor = currentWallDirection * (0.08 + difficultyFactor * 0.15 * complexityMultiplier);
                const direction = new THREE.Vector3(driftFactor, -1, 0).normalize();
                spawnBullet(boss, audioData, { 
                    offsetX: offsetX,
                    offsetY: wallOffsetY,
                    direction: direction,
                    speedBonus: wallSpeedBonus
                }, difficultyFactor, gameState);
            }
            break;

        case 'bassPulse':
            if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
            if (bass < 0.68) break;
            bulletsToSpawn = Math.floor((4 + Math.floor(bass * 9))
                            * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(4, bulletsToSpawn);
            const pulseSpeedBonus = (0.6 + bass * 2.0) * (1.0 + difficultyFactor * 0.5);
            const pulseOffsetY = 0;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = (i / bulletsToSpawn) * Math.PI * 2;
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(boss, audioData, { 
                    direction: direction,
                    speedBonus: pulseSpeedBonus,
                    offsetY: pulseOffsetY,
                    offsetX: 0
                }, difficultyFactor, gameState);
            }
            shakeCamera((bass * 0.15 + difficultyFactor * 0.06), 130);
            break;

        case 'midBurst':
             if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
             if (lowMid < 0.5 && highMid < 0.4) break;
             bulletsToSpawn = Math.floor((2 + Math.floor(lowMid * 4 + highMid * 3))
                              * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(2, bulletsToSpawn);
             const burstSpread = Math.PI / (2.5 + difficultyFactor * 2 * complexityMultiplier);
             const burstSpeedBonus = 0.2 + lowMid * 0.5 + highMid * 0.3;
             const burstOffsetY = -boss.geometry.boundingSphere.radius * 0.5 * boss.scale.y;

             for(let i = 0; i < bulletsToSpawn; i++) {
                 const angleOffset = (i / Math.max(1, bulletsToSpawn - 1) - 0.5) * burstSpread;
                 spawnBullet(boss, audioData, { 
                     targetPlayer: false,
                     direction: new THREE.Vector3(0, -1, 0),
                     angleOffset: angleOffset,
                     offsetY: burstOffsetY,
                     speedBonus: burstSpeedBonus
                 }, difficultyFactor, gameState);
             }
             shakeCamera((lowMid * 0.03 + highMid * 0.02), 80);
             break;

        case 'crossfire':
            if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
            bulletsToSpawn = Math.floor((2 + Math.floor(intensity * 3 + highMid * 3))
                            * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(2, Math.min(10, bulletsToSpawn));
            const crossOffsetY = -0.2 * boss.scale.y;
            const crossSpeedBonus = 0.3 + difficultyFactor * 0.5;
            const crossWidth = frustumWidth * (0.4 + lowMid * 0.3);
            for (let i = 0; i < bulletsToSpawn; i++) {
                const side = (i % 2 === 0) ? 1 : -1;
                const offsetX = side * crossWidth * (0.8 + Math.random() * 0.4);
                const targetX = player ? player.position.x * (0.5 + Math.random() * 0.4) : 0;
                const direction = new THREE.Vector3(targetX - offsetX, player.position.y - (boss.position.y + crossOffsetY), 0).normalize();
                spawnBullet(boss, audioData, { 
                    offsetX: offsetX,
                    offsetY: crossOffsetY,
                    direction: direction,
                    speedBonus: crossSpeedBonus
                }, difficultyFactor, gameState);
            }
            break;

        case 'wave':
            if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
            bulletsToSpawn = Math.floor((5 + Math.floor(intensity * 5 + treble * 5))
                            * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(4, Math.min(15, bulletsToSpawn));
            const waveWidth = frustumWidth * (0.6 + bass * 0.3);
            const waveAmplitude = 0.15 + highMid * 0.3 + difficultyFactor * 0.15 * complexityMultiplier;
            const waveFrequency = 2.5 + lowMid * 3 + difficultyFactor * 1 * complexityMultiplier;
            const waveSpeedBonus = -0.5 + intensity * 0.5;
            const waveOffsetY = -0.6 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1);
                const baseX = -waveWidth / 2 + fraction * waveWidth;
                const waveAngle = Math.sin(elapsedTime * waveFrequency + fraction * Math.PI * 1.5) * waveAmplitude;
                const direction = new THREE.Vector3(Math.sin(waveAngle), -Math.cos(waveAngle), 0).normalize();
                spawnBullet(boss, audioData, { 
                    offsetX: baseX,
                    offsetY: waveOffsetY,
                    direction: direction,
                    speedBonus: waveSpeedBonus
                }, difficultyFactor, gameState);
            }
            break;

        case 'shotgun':
            if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "${patternName}": Boss invalid.`); return; }
            bulletsToSpawn = Math.floor((3 + Math.floor(bass * 4 + lowMid * 4))
                            * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(3, Math.min(8, bulletsToSpawn));
            const shotgunSpread = Math.PI / (8 + difficultyFactor * 4 * complexityMultiplier);
            const shotgunSpeedBonus = 1.0 + intensity * 1.0 + difficultyFactor * 0.6;
            const shotgunOffsetY = -boss.geometry.boundingSphere.radius * 0.3 * boss.scale.y;
             for (let i = 0; i < bulletsToSpawn; i++) {
                 spawnBullet(boss, audioData, { 
                     targetPlayer: true,
                     spread: shotgunSpread * (0.8 + Math.random() * 0.4),
                     offsetY: shotgunOffsetY,
                     speedBonus: shotgunSpeedBonus * (0.9 + Math.random() * 0.2)
                 }, difficultyFactor, gameState);
             }
             shakeCamera((bass * 0.05 + lowMid * 0.03), 90);
             break;

        default:
            console.warn("Unknown pattern name:", patternName, "defaulting to randomSpread");
             if (!ensureBossGeometry(boss)) { console.warn(`Cannot execute pattern "default": Boss invalid.`); return; }
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2)
                             * difficultyMultiplier * densitySpawnMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(boss, audioData, { 
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.4
                }, difficultyFactor, gameState);
            }
            break;
    }
}