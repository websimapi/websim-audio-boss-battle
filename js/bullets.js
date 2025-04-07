import * as THREE from 'three';
import { settings, availablePatterns } from './config.js';
import { scene, camera, renderer, shakeCamera } from './scene.js'; 
import { player } from './player.js'; 

export let bullets = [];
let lastBulletSpawnTime = 0;
let lastPatternChangeTime = 0;
let currentBulletPattern = 'randomSpread'; 
let spiralAngle = 0; 
let wallDirection = 1; 

const vertexShader = `
    varying vec2 vUv;
    void main() {
        vUv = uv; 
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const fragmentShader = `
    uniform vec3 u_color;
    uniform float u_time;
    uniform float u_intensity; 
    uniform float u_bass;      
    uniform float u_treble;    

    varying vec2 vUv; 

    float random(vec2 st) {
        return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
    }

    float noise(vec2 st) {
        vec2 i = floor(st);
        vec2 f = fract(st);

        float a = random(i);
        float b = random(i + vec2(1.0, 0.0));
        float c = random(i + vec2(0.0, 1.0));
        float d = random(i + vec2(1.0, 1.0));

        vec2 u = f * f * (3.0 - 2.0 * f); 
        return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }


    void main() {
        float dist = distance(vUv, vec2(0.5));

        float edgeFactor = 1.0 - smoothstep(0.42, 0.5, dist);
        if (edgeFactor < 0.001) discard; 

        float pulseSpeed = 4.0 + u_bass * 12.0 + u_intensity * 4.0;
        float pulseMagnitude = 0.1 + u_bass * 0.3;
        float pulse = pow(max(0.0, 1.0 - dist * 2.0), 2.5) * pulseMagnitude * (0.6 + sin(u_time * pulseSpeed) * 0.4 + cos(u_time * pulseSpeed * 0.7) * 0.1);

        float noiseFreq = 5.0 + u_treble * 15.0;
        float noiseSpeed = 0.5 + u_intensity * 1.0;
        float noiseVal = noise(vUv * noiseFreq + vec2(u_time * noiseSpeed, -u_time * noiseSpeed * 0.5));
        float noiseIntensity = pow(max(0.0, 1.0 - dist * 1.5), 2.0) * (0.1 + u_intensity * 0.25) * (0.5 + u_bass * 0.5); 
        vec3 noiseColor = vec3(noiseVal * noiseIntensity); 

        vec3 finalColor = u_color;
        finalColor += vec3(pulse * 1.8);
        finalColor += noiseColor * vec3(1.1, 1.1, 1.2); 

        float opacity = edgeFactor * (0.65 + u_intensity * 0.35);

        gl_FragColor = vec4(finalColor, opacity);
    }
`;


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
    currentBulletPattern = settings.enabledPatternNames.length > 0
        ? settings.enabledPatternNames[0]
        : 'randomSpread'; 
    spiralAngle = 0;
    wallDirection = Math.random() > 0.5 ? 1 : -1; 
}

function spawnBullet(boss, audioData, spawnConfig, difficultyFactor, gameState) {
    const { overallIntensity: intensity, bass, lowMid, highMid, treble, average } = audioData;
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
    const lightness = 0.5 + average * 0.15 + intensity * 0.1; 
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
    bullet.userData.radius = bulletSize; 

    bullet.position.copy(boss.position);
    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();
    const scaledOffsetY = (spawnConfig.offsetY ?? (-boss.geometry.boundingSphere.radius * 0.9)) * boss.scale.y;
    const scaledOffsetX = (spawnConfig.offsetX || 0) * boss.scale.x;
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

    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        damage: 5 + Math.floor(intensity * 5 + bass * 5 + lowMid * 3) + Math.floor(difficultyFactor * 4)
    };

    bullets.push(bullet);
    scene.add(bullet);
}


export function updateBullets(boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState) {
    if (!gameState.gameRunning) return; 

    const { overallIntensity: intensity, bass, lowMid, highMid, treble } = audioData;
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
            if (currentBulletPattern === 'wave') { /* reset wave state if needed */ }
        } else {
            if (settings.enabledPatternNames.includes('randomSpread') && currentBulletPattern !== 'randomSpread') {
                 currentBulletPattern = 'randomSpread';
                 console.log(`Time: ${elapsedTime.toFixed(1)}s, Falling back to randomSpread`);
                 lastPatternChangeTime = elapsedTime;
            } else if (settings.enabledPatternNames.length === 1 && settings.enabledPatternNames[0] !== currentBulletPattern) {
                 currentBulletPattern = settings.enabledPatternNames[0]; 
                 console.log(`Time: ${elapsedTime.toFixed(1)}s, Switching to only enabled pattern: ${currentBulletPattern}`);
                 lastPatternChangeTime = elapsedTime;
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
             executeBulletPattern(currentBulletPattern, boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState);
             lastBulletSpawnTime = elapsedTime; 
        } else {
             currentBulletPattern = settings.enabledPatternNames[Math.floor(Math.random() * settings.enabledPatternNames.length)];
             console.warn("Current pattern was disabled, switching randomly to:", currentBulletPattern);
             lastPatternChangeTime = elapsedTime; 
             executeBulletPattern(currentBulletPattern, boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState);
             lastBulletSpawnTime = elapsedTime;
        }
    }

    const removalMargin = 2;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const removeX = camera.right + removalMargin; 
    const removeXneg = camera.left - removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet || !bullet.userData) continue; 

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
             bullets.splice(i, 1); 
        }
    }
}


function executeBulletPattern(patternName, boss, audioData, elapsedTime, deltaTime, difficultyFactor, gameState) {
    const { overallIntensity: intensity, bass, lowMid, highMid, treble } = audioData;
    const { setting_bulletDensity: densitySpawnMultiplier, setting_patternComplexity: complexityMultiplier } = settings;

    let bulletsToSpawn = 1;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    if (!boss || !boss.geometry || !boss.geometry.boundingSphere) {
        if (boss && boss.geometry && !boss.geometry.boundingSphere) {
            boss.geometry.computeBoundingSphere(); 
        } else {
            console.warn(`Cannot execute pattern "${patternName}": Boss or boss geometry invalid.`);
            return; 
        }
    }


    const difficultyMultiplier = 1.0 + difficultyFactor * 1.3; 
    const intensityMultiplier = 1.0 + intensity * 1.1; 


    switch (patternName) {
        case 'randomSpread':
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
             const spiralSpeed = (0.1 + intensity * 0.25 + highMid * 0.1 + treble * 0.1 + difficultyFactor * 0.15 * complexityMultiplier) * Math.PI * 2 / 60; 
            bulletsToSpawn = Math.floor((1 + Math.floor(intensity * 2.5))
                             * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y; 
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn)); 
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(boss, audioData, {
                    direction: direction,
                    speedBonus: -0.8 + difficultyFactor * 0.2, 
                    offsetY: spiralOffsetY,
                    offsetX: 0
                }, difficultyFactor, gameState);
            }
            spiralAngle += spiralSpeed * (deltaTime * 60); 
            if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2;
            break;

        case 'wallSweep':
            bulletsToSpawn = Math.floor((4 + Math.floor(intensity * 6 + lowMid * 4)) 
                            * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(3, bulletsToSpawn);
            const wallWidth = frustumWidth * (0.8 + intensity * 0.15); 
            const wallOffsetY = -0.5 * boss.scale.y; 
            const wallSpeedBonus = -1.0 + difficultyFactor * 0.5; 
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1); 
                const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                const driftFactor = wallDirection * (0.08 + difficultyFactor * 0.15 * complexityMultiplier); 
                const direction = new THREE.Vector3(driftFactor, -1, 0).normalize(); 
                spawnBullet(boss, audioData, {
                    offsetX: offsetX,
                    offsetY: wallOffsetY,
                    direction: direction,
                    speedBonus: wallSpeedBonus
                }, difficultyFactor, gameState);
            }
            if (Math.random() < (0.03 + difficultyFactor * 0.05 * complexityMultiplier)) { 
                wallDirection *= -1;
            }
            break;

        case 'bassPulse':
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

export function removeCollidedBullets(indicesToRemove) {
     indicesToRemove.sort((a, b) => b - a);

    indicesToRemove.forEach(index => {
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
    });
}