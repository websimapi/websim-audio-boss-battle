import * as THREE from 'three';
import { settings, availablePatterns } from './config.js';
import { scene, camera, renderer, shakeCamera } from './scene.js';
import { player } from './player.js';
import { vertexShader, fragmentShader } from './bulletShaders.js'; 
import { executeBulletPattern } from './bulletPatterns.js'; 

export let bullets = [];
let lastBulletSpawnTime = 0;
let lastPatternChangeTime = 0;
let currentBulletPattern = 'randomSpread';
let spiralAngle = 0;
let wallDirection = 1;

export function resetBulletState() {
    bullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material instanceof THREE.ShaderMaterial && bullet.material.uniforms) {
            Object.values(bullet.material.uniforms).forEach(uniform => {
                if (uniform.value && typeof uniform.value.dispose === 'function') {
                    uniform.value.dispose();
                }
            });
        }
        if (bullet.material) bullet.material.dispose();
    });
    bullets = []; 

    lastBulletSpawnTime = 0;
    lastPatternChangeTime = 0;
    currentBulletPattern = settings.enabledPatternNames.includes('randomSpread')
        ? 'randomSpread' 
        : (settings.enabledPatternNames[0] || 'randomSpread'); 

    spiralAngle = 0; 
    wallDirection = Math.random() > 0.5 ? 1 : -1; 
}

export function spawnBullet(boss, audioData, spawnConfig, difficultyFactor, gameState) {
    const {
        smoothedIntensity: intensity,
        smoothedBass: bass,
        smoothedLowMid: lowMid,
        smoothedHighMid: highMid,
        smoothedTreble: treble,
        average 
    } = audioData;
    const { setting_bulletDensity, setting_patternComplexity } = settings;

    const minBulletSizeBase = 0.06;
    const maxBulletSizeBase = 0.32;
    const sizeDifficultyBonus = difficultyFactor * 0.03;
    const minBulletSize = (minBulletSizeBase + sizeDifficultyBonus) * setting_bulletDensity;
    const maxBulletSize = (maxBulletSizeBase + sizeDifficultyBonus * 1.5) * setting_bulletDensity;
    const bulletSize = THREE.MathUtils.lerp(minBulletSize, maxBulletSize,
        bass * 0.4 + lowMid * 0.4 + intensity * 0.2 
    );

    const hueVariance = 0.18; 
    const hue = 0.0 + (treble - bass) * hueVariance; 
    const saturation = 0.75 + (lowMid + highMid) * 0.25; 
    const lightness = 0.5 + gameState.audioData.smoothedIntensity * 0.15 + bass * 0.1; 
    const bulletColor = new THREE.Color().setHSL(
        (hue + 1.0) % 1.0, 
        Math.min(1.0, saturation), 
        Math.min(1.0, lightness)   
    );

    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 16); 
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 }, 
            u_intensity: { value: intensity },
            u_bass: { value: bass },
            u_treble: { value: treble }
        },
        vertexShader: vertexShader,
        fragmentShader: fragmentShader,
        transparent: true, 
        side: THREE.DoubleSide 
    });

    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);
    bullet.userData = bullet.userData || {}; 
    bullet.userData.radius = bulletSize; 

    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();
    const bossRadius = boss.geometry.boundingSphere ? boss.geometry.boundingSphere.radius : 0.8; 
    const scaledOffsetY = (spawnConfig.offsetY ?? (-bossRadius * 0.9)) * boss.scale.y;
    const scaledOffsetX = (spawnConfig.offsetX || 0) * boss.scale.x;

    bullet.position.copy(boss.position);
    bullet.position.x += scaledOffsetX;
    bullet.position.y += scaledOffsetY;

    let direction;
    if (spawnConfig.targetPlayer && player) {
        direction = new THREE.Vector3().subVectors(player.position, bullet.position);
        if (direction.lengthSq() > 0) {
            direction.normalize();
            const inaccuracyFactor = (intensity * 0.6 + treble * 0.4) 
                                   * Math.pow(difficultyFactor, 1.3) 
                                   * (Math.PI / 9); 
            const inaccuracy = inaccuracyFactor * (Math.random() - 0.5); 
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracy);
        } else {
            direction = new THREE.Vector3(0, -1, 0); 
        }
    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

    if (spawnConfig.spread) {
        const spreadFactor = Math.max(0.3, 1.0 - difficultyFactor * 0.3);
        const spreadAmount = spawnConfig.spread * spreadFactor * (1 + intensity * 0.3 + highMid * 0.3);
        const spreadAngle = (Math.random() - 0.5) * spreadAmount; 
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
    }
    if (spawnConfig.angleOffset) {
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
    }

    const baseSpeed = 2.8; 
    const speedVariation = intensity * 2.5 + highMid * 1.0; 
    const difficultySpeedBonus = difficultyFactor * 2.8;   
    const densitySpeedFactor = 1.0 + (setting_bulletDensity - 1.0) * 0.1;
    const finalSpeed = (baseSpeed + speedVariation + difficultySpeedBonus + (spawnConfig.speedBonus || 0))
                       * densitySpeedFactor;

    bullet.userData.velocity = direction.multiplyScalar(finalSpeed);
    bullet.userData.spawnTime = performance.now();
    bullet.userData.damage = 5 + Math.floor(intensity * 5 + bass * 5 + lowMid * 3) + Math.floor(difficultyFactor * 4);

    bullets.push(bullet);
    scene.add(bullet);
}

export function updateBullets(boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState) {
    if (!gameState.gameRunning) return; 

    const {
        smoothedIntensity: intensity,
        smoothedBass: bass,
        smoothedLowMid: lowMid,
        smoothedHighMid: highMid,
        smoothedTreble: treble
    } = audioData;
    const currentTime = performance.now() / 1000; 

    const complexityIntervalMultiplier = 1.0 / Math.max(0.5, settings.setting_patternComplexity);
    const patternChangeIntervalBase = Math.max(5, 12 - difficultyFactor * 5); 
    const patternChangeInterval = patternChangeIntervalBase * complexityIntervalMultiplier; 

    if (elapsedTime - lastPatternChangeTime > patternChangeInterval && settings.enabledPatternNames.length > 1) {
        const effectiveDifficultyForPatterns = difficultyFactor * settings.setting_patternComplexity;

        let possibleNextPatterns = availablePatterns.filter(p =>
            settings.enabledPatternNames.includes(p.name) && 
            p.name !== currentBulletPattern && 
            effectiveDifficultyForPatterns >= (p.minDifficulty ?? 0) && 
            intensity >= (p.minIntensity ?? 0)
        );

        possibleNextPatterns = possibleNextPatterns.filter(p => {
            if (p.requires === 'bass') return bass > 0.65;
            if (p.requires === 'mid') return lowMid > 0.6 || highMid > 0.5;
            return true;
        });

        if (possibleNextPatterns.length > 0) {
            const nextPatternMeta = possibleNextPatterns[Math.floor(Math.random() * possibleNextPatterns.length)];
            currentBulletPattern = nextPatternMeta.name;
            console.log(`Time: ${elapsedTime.toFixed(1)}s, Diff: ${difficultyFactor.toFixed(2)}, EffPatternDiff: ${effectiveDifficultyForPatterns.toFixed(2)}, Int: ${intensity.toFixed(2)}, Pattern: ${currentBulletPattern}`);
            lastPatternChangeTime = elapsedTime;
            if (currentBulletPattern === 'spiralOut') spiralAngle = 0;
            if (currentBulletPattern === 'wallSweep') wallDirection = Math.random() > 0.5 ? 1 : -1; 
        } else {
            if (settings.enabledPatternNames.includes('randomSpread') && currentBulletPattern !== 'randomSpread') {
                 currentBulletPattern = 'randomSpread';
                 console.log(`Time: ${elapsedTime.toFixed(1)}s, Falling back to randomSpread`);
                 lastPatternChangeTime = elapsedTime;
            } else if (settings.enabledPatternNames.length === 1 && settings.enabledPatternNames[0] !== currentBulletPattern) {
                 currentBulletPattern = settings.enabledPatternNames[0]; 
                 console.log(`Time: ${elapsedTime.toFixed(1)}s, Switching to only enabled pattern: ${currentBulletPattern}`);
                 lastPatternChangeTime = elapsedTime;
                 if (currentBulletPattern === 'spiralOut') spiralAngle = 0;
                 if (currentBulletPattern === 'wallSweep') wallDirection = Math.random() > 0.5 ? 1 : -1;
            }
        }
    }

    const timeSinceLastSpawn = elapsedTime - lastBulletSpawnTime;

    const maxSpawnIntervalBase = 0.65; 
    const minSpawnIntervalBase = 0.06; 
    const difficultySpawnMultiplier = 1.0 - difficultyFactor * 0.7;
    const densityIntervalMultiplier = 1.0 / Math.max(0.5, settings.setting_bulletDensity);
    const maxSpawnInterval = maxSpawnIntervalBase * difficultySpawnMultiplier * densityIntervalMultiplier;
    const minSpawnInterval = minSpawnIntervalBase * Math.max(0.45, difficultySpawnMultiplier) * densityIntervalMultiplier; 

    const dynamicSpawnInterval = Math.max(minSpawnInterval, maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, 1.6)); 

    let shouldSpawn = timeSinceLastSpawn >= dynamicSpawnInterval;

    const activePatternMeta = availablePatterns.find(p => p.name === currentBulletPattern);
    if (activePatternMeta) {
        const triggerChance = 0.5 - difficultyFactor * 0.3; 
        if (activePatternMeta.requires === 'bass' && bass > 0.7 && timeSinceLastSpawn > 0.08 && Math.random() > triggerChance) {
             shouldSpawn = true;
        } else if (activePatternMeta.requires === 'mid' && (lowMid > 0.6 || highMid > 0.5) && timeSinceLastSpawn > 0.08 && Math.random() > (triggerChance + 0.1)) { 
             shouldSpawn = true;
        } else if (currentBulletPattern === 'shotgun' && intensity > 0.6 && timeSinceLastSpawn > 0.25 && Math.random() > 0.3) {
             shouldSpawn = true;
        }
    }

    const baseMaxBullets = 380; 
    const difficultyMaxBulletBonus = 200; 
    const MAX_BULLETS = Math.floor((baseMaxBullets + difficultyFactor * difficultyMaxBulletBonus) * settings.setting_bulletDensity);

    if (shouldSpawn && bullets.length < MAX_BULLETS && settings.enabledPatternNames.length > 0 && boss) { 
        if (settings.enabledPatternNames.includes(currentBulletPattern)) {
             if (currentBulletPattern === 'spiralOut') {
                  const spiralSpeed = (0.1 + intensity * 0.25 + highMid * 0.1 + treble * 0.1 + difficultyFactor * 0.15 * settings.setting_patternComplexity) * Math.PI * 2 / 60;
                  spiralAngle += spiralSpeed * (deltaTime * 60);
                  if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2;
             }
             if (currentBulletPattern === 'wallSweep') {
                  if (Math.random() < (0.03 + difficultyFactor * 0.05 * settings.setting_patternComplexity) * (deltaTime * 60)) { 
                     if (Math.random() < (0.03 + difficultyFactor * 0.05 * settings.setting_patternComplexity)) {
                         wallDirection *= -1;
                     }
                 }
             }
             executeBulletPattern(currentBulletPattern, boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState);
             lastBulletSpawnTime = elapsedTime; 
        } else {
             currentBulletPattern = settings.enabledPatternNames[Math.floor(Math.random() * settings.enabledPatternNames.length)];
             console.warn("Current pattern was disabled, switching randomly to:", currentBulletPattern);
             lastPatternChangeTime = elapsedTime; 
             if (currentBulletPattern === 'spiralOut') spiralAngle = 0;
             if (currentBulletPattern === 'wallSweep') wallDirection = Math.random() > 0.5 ? 1 : -1;
             executeBulletPattern(currentBulletPattern, boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState);
             lastBulletSpawnTime = elapsedTime;
        }
    }

    const removalMargin = 2;
    const removeX = camera.right + removalMargin; 
    const removeXneg = camera.left - removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet || !bullet.userData || !bullet.userData.velocity) {
            if (bullet && bullet.parent) scene.remove(bullet);
            if (bullet && bullet.geometry) bullet.geometry.dispose();
            if (bullet && bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);
            console.warn("Removed invalid bullet entry at index", i);
            continue;
        }

        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        if (bullet.material instanceof THREE.ShaderMaterial) {
             bullet.material.uniforms.u_time.value = currentTime;
             bullet.material.uniforms.u_intensity.value = intensity; 
             bullet.material.uniforms.u_bass.value = bass;
             bullet.material.uniforms.u_treble.value = treble;
        }

        if (bullet.position.x > removeX || bullet.position.x < removeXneg ||
            bullet.position.y > removeY || bullet.position.y < removeYneg) {
             removeBulletByIndex(i);
        }
    }
}

function removeBulletByIndex(index) {
     if (index < 0 || index >= bullets.length) return;

     const bullet = bullets[index];
     if (bullet) {
         if (bullet.parent) scene.remove(bullet);
         if (bullet.geometry) bullet.geometry.dispose();
         if (bullet.material instanceof THREE.ShaderMaterial && bullet.material.uniforms) {
             Object.values(bullet.material.uniforms).forEach(uniform => {
                 if (uniform.value && typeof uniform.value.dispose === 'function') {
                     uniform.value.dispose();
                 }
             });
         }
         if (bullet.material) bullet.material.dispose();
         bullets.splice(index, 1);
     }
}

export function removeCollidedBullets(indicesToRemove) {
     indicesToRemove.sort((a, b) => b - a);

    indicesToRemove.forEach(index => {
        removeBulletByIndex(index); 
    });
}