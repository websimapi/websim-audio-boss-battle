// --- Bullet Logic, Patterns, Shaders ---
import * as THREE from 'three';
import {
    BULLET_BASE_SPEED, BULLET_SPEED_INTENSITY_FACTOR, BULLET_SPEED_HIGHMID_FACTOR,
    BULLET_SPEED_DIFFICULTY_FACTOR, BULLET_SPEED_DENSITY_FACTOR,
    BULLET_SIZE_MIN_BASE, BULLET_SIZE_MAX_BASE, BULLET_SIZE_DIFFICULTY_BONUS,
    PATTERN_CHANGE_INTERVAL_BASE, PATTERN_CHANGE_INTERVAL_MIN, PATTERN_CHANGE_DIFFICULTY_FACTOR,
    BULLET_SPAWN_INTERVAL_MAX_BASE, BULLET_SPAWN_INTERVAL_MIN_BASE, BULLET_SPAWN_DIFFICULTY_FACTOR,
    BULLET_SPAWN_INTENSITY_POWER, MAX_BULLETS_BASE, MAX_BULLETS_DIFFICULTY_FACTOR,
    BULLET_SHADER_PULSE_SPEED_BASE, BULLET_SHADER_PULSE_SPEED_BASS, BULLET_SHADER_PULSE_SPEED_INTENSITY,
    BULLET_SHADER_PULSE_MAG_BASE, BULLET_SHADER_PULSE_MAG_BASS,
    BULLET_SHADER_NOISE_FREQ_BASE, BULLET_SHADER_NOISE_FREQ_TREBLE,
    BULLET_SHADER_NOISE_SPEED_BASE, BULLET_SHADER_NOISE_SPEED_INTENSITY,
    BULLET_SHADER_NOISE_INTENSITY_BASE, BULLET_SHADER_NOISE_INTENSITY_FACTOR, BULLET_SHADER_NOISE_INTENSITY_BASS,
    BULLET_SHADER_OPACITY_BASE, BULLET_SHADER_OPACITY_INTENSITY
} from './config.js';
import { availablePatterns, getEnabledPatternNames } from './config.js';
import { state } from './game.js'; // Access game state
import { shakeCamera, seededRandom } from './utils.js'; // For pattern effects and seeded random

// --- Shader Definitions ---
const bulletVertexShader = `
    varying vec2 vUv;
    void main() {
        vUv = uv; // Pass UV coordinates to fragment shader
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const bulletFragmentShader = `
    uniform vec3 u_color;       // Base color of the bullet
    uniform float u_time;       // Current time for animations
    uniform float u_intensity;  // Overall audio intensity (0-1)
    uniform float u_bass;       // Bass intensity (0-1)
    uniform float u_treble;     // Treble intensity (0-1)

    varying vec2 vUv;           // UV coordinates from vertex shader

    // Simple pseudo-random number generator
    float random(vec2 st) {
        return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
    }

    // 2D Noise function (can be replaced with simplex/perlin if needed)
    float noise(vec2 st) {
        vec2 i = floor(st);
        vec2 f = fract(st);

        // Four corners in 2D of a tile
        float a = random(i);
        float b = random(i + vec2(1.0, 0.0));
        float c = random(i + vec2(0.0, 1.0));
        float d = random(i + vec2(1.0, 1.0));

        // Smooth interpolation (smoothstep)
        vec2 u = f * f * (3.0 - 2.0 * f);
        // Mix four corners results
        return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }


    void main() {
        // Calculate distance from the center (0.5, 0.5) in UV space
        float dist = distance(vUv, vec2(0.5));

        // Smoothly fade out the edge of the circle
        float edgeFactor = 1.0 - smoothstep(0.42, 0.5, dist);
        if (edgeFactor < 0.001) discard; // Discard fragments outside the circle

        // --- Effects ---
        // Pulse effect based on bass/intensity
        float pulseSpeed = ${BULLET_SHADER_PULSE_SPEED_BASE.toFixed(1)} + u_bass * ${BULLET_SHADER_PULSE_SPEED_BASS.toFixed(1)} + u_intensity * ${BULLET_SHADER_PULSE_SPEED_INTENSITY.toFixed(1)};
        float pulseMagnitude = ${BULLET_SHADER_PULSE_MAG_BASE.toFixed(1)} + u_bass * ${BULLET_SHADER_PULSE_MAG_BASS.toFixed(1)};
        // Make pulse stronger towards the center
        float pulse = pow(max(0.0, 1.0 - dist * 2.0), 2.5) * pulseMagnitude * (0.6 + sin(u_time * pulseSpeed) * 0.4 + cos(u_time * pulseSpeed * 0.7) * 0.1);

        // Noise effect based on treble/intensity
        float noiseFreq = ${BULLET_SHADER_NOISE_FREQ_BASE.toFixed(1)} + u_treble * ${BULLET_SHADER_NOISE_FREQ_TREBLE.toFixed(1)};
        float noiseSpeed = ${BULLET_SHADER_NOISE_SPEED_BASE.toFixed(1)} + u_intensity * ${BULLET_SHADER_NOISE_SPEED_INTENSITY.toFixed(1)};
        float noiseVal = noise(vUv * noiseFreq + vec2(u_time * noiseSpeed, -u_time * noiseSpeed * 0.5));
        // Noise intensity stronger towards the center and affected by intensity/bass
        float noiseIntensityFactor = pow(max(0.0, 1.0 - dist * 1.5), 2.0) * (${BULLET_SHADER_NOISE_INTENSITY_BASE.toFixed(1)} + u_intensity * ${BULLET_SHADER_NOISE_INTENSITY_FACTOR.toFixed(1)}) * (0.5 + u_bass * ${BULLET_SHADER_NOISE_INTENSITY_BASS.toFixed(1)});
        vec3 noiseColor = vec3(noiseVal * noiseIntensityFactor);

        // Combine base color with effects
        vec3 finalColor = u_color;
        finalColor += vec3(pulse * 1.8); // Additive pulse brightness
        finalColor += noiseColor * vec3(1.1, 1.1, 1.2); // Modulate noise color slightly

        // Calculate final opacity based on edge fade and intensity
        float opacity = edgeFactor * (${BULLET_SHADER_OPACITY_BASE.toFixed(2)} + u_intensity * ${BULLET_SHADER_OPACITY_INTENSITY.toFixed(2)});

        gl_FragColor = vec4(finalColor, opacity);
    }
`;


// --- Bullet Spawning ---
export function spawnBullet(spawnConfig) {
    // Use state directly now
    const { boss, scene, difficultyFactor, settings, player: localPlayer, otherPlayers, clientId } = state;
    const { overallIntensity: intensity, bass, lowMid, highMid, treble, average } = state.audioData; // Use state audio data

    if (!boss || !boss.geometry?.boundingSphere || !boss.visible) {
         // Don't warn excessively, just don't spawn if boss isn't ready/visible
        return;
    }

    const densitySpawnMultiplier = settings.bulletDensity;

    // --- Calculate Bullet Size ---
    const sizeDifficultyBonus = difficultyFactor * BULLET_SIZE_DIFFICULTY_BONUS;
    const minBulletSize = (BULLET_SIZE_MIN_BASE + sizeDifficultyBonus) * densitySpawnMultiplier;
    const maxBulletSize = (BULLET_SIZE_MAX_BASE + sizeDifficultyBonus * 1.5) * densitySpawnMultiplier;
    const bulletSize = THREE.MathUtils.lerp(minBulletSize, maxBulletSize,
        bass * 0.4 + lowMid * 0.4 + intensity * 0.2
    );

    // --- Calculate Bullet Color ---
    // ... (color logic remains the same)
    const hueVariance = 0.18;
    const hue = 0.0 + (treble - bass) * hueVariance;
    const saturation = 0.75 + (lowMid + highMid) * 0.25;
    const lightness = 0.5 + average * 0.15 + intensity * 0.1;
    const bulletColor = new THREE.Color().setHSL(
        (hue + 1.0) % 1.0,
        Math.min(1.0, saturation),
        Math.min(1.0, lightness)
    );

    // --- Create Geometry and Material ---
    // Consider instancing for performance in multiplayer
    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 16);
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 },
            u_intensity: { value: intensity },
            u_bass: { value: bass },
            u_treble: { value: treble }
        },
        vertexShader: bulletVertexShader,
        fragmentShader: bulletFragmentShader,
        transparent: true,
        side: THREE.DoubleSide
    });

    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

    // --- Calculate Position ---
    bullet.position.copy(boss.position);
    const scaledOffsetY = (spawnConfig.offsetY !== undefined ? spawnConfig.offsetY : (-boss.geometry.boundingSphere.radius * 0.9)) * boss.scale.y;
    const scaledOffsetX = (spawnConfig.offsetX || 0) * boss.scale.x;
    bullet.position.x += scaledOffsetX;
    bullet.position.y += scaledOffsetY;

    // --- Calculate Direction ---
    let direction;
    if (spawnConfig.targetPlayer) {
        // Target a random *living* player
        const livingPlayerIds = Object.entries(state.room.presence)
            .filter(([id, p]) => !p.isDead && !p.isSpectating && (state.otherPlayers[id]?.mesh || id === clientId)) // Ensure mesh exists or is local player
            .map(([id]) => id);

        let targetPlayerPos = null;
        if (livingPlayerIds.length > 0) {
            const targetId = livingPlayerIds[Math.floor(seededRandom() * livingPlayerIds.length)]; // USE SEEDED RANDOM based on game seed
             if (targetId === clientId) {
                 targetPlayerPos = localPlayer?.position;
             } else {
                 targetPlayerPos = state.otherPlayers[targetId]?.mesh?.position;
             }
        }

        if (targetPlayerPos) {
            direction = new THREE.Vector3().subVectors(targetPlayerPos, bullet.position);
            if (direction.lengthSq() > 0.001) {
                direction.normalize();
                const inaccuracyFactor = (intensity * 0.6 + treble * 0.4) * Math.pow(difficultyFactor, 1.3) * (Math.PI / 9);
                const inaccuracyAngle = (seededRandom() - 0.5) * inaccuracyFactor; // USE SEEDED RANDOM
                direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracyAngle);
            } else {
                direction = new THREE.Vector3(0, -1, 0); // Default downwards
            }
        } else {
             // No living players found? Default downwards or random.
             direction = new THREE.Vector3(0, -1, 0);
        }

    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

     // Apply spread if specified (using seeded random)
     if (spawnConfig.spread) {
         const spreadFactor = Math.max(0.3, 1.0 - difficultyFactor * 0.3);
         const spreadAngle = (seededRandom() - 0.5) * spawnConfig.spread * spreadFactor * (1 + intensity * 0.3 + highMid * 0.3); // USE SEEDED RANDOM
         direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
     }
     // Apply fixed angle offset if specified
     if (spawnConfig.angleOffset) {
         direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
     }

    // --- Calculate Speed ---
    const speedVariation = intensity * BULLET_SPEED_INTENSITY_FACTOR + highMid * BULLET_SPEED_HIGHMID_FACTOR;
    const difficultySpeedBonus = difficultyFactor * BULLET_SPEED_DIFFICULTY_FACTOR;
    const densitySpeedFactor = 1.0 + (settings.bulletDensity - 1.0) * BULLET_SPEED_DENSITY_FACTOR;
    const finalSpeed = (BULLET_BASE_SPEED + speedVariation + difficultySpeedBonus + (spawnConfig.speedBonus || 0)) * densitySpeedFactor;

    // --- Store Data and Add to Scene ---
    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        // Damage calculation needs to be consistent across clients
        damage: 5 + Math.floor(intensity * 5 + bass * 5 + lowMid * 3) + Math.floor(difficultyFactor * 4),
        radius: bulletSize
    };

    state.bullets.push(bullet);
    scene.add(bullet);
}


// --- Bullet Updating and Pattern Logic ---
export function updateBullets(deltaTime, elapsedTime) {
    // Use state directly
    const { renderer, camera, scene, bullets, settings, audioData, difficultyFactor, lastFrameTime } = state;
    if (!audioData || !camera) return; // Added camera check

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid;
    const highMid = audioData.highMid;
    const treble = audioData.treble;
    const currentTime = performance.now() / 1000;

    // --- Pattern Switching Logic (Deterministic based on elapsedTime and Seed) ---
    const complexityIntervalMultiplier = 1.0 / Math.max(0.5, settings.patternComplexity);
    // Use base interval from config, adjusted by difficulty/complexity
    const patternChangeInterval = Math.max(
        PATTERN_CHANGE_INTERVAL_MIN,
        PATTERN_CHANGE_INTERVAL_BASE - difficultyFactor * PATTERN_CHANGE_DIFFICULTY_FACTOR
    ) * complexityIntervalMultiplier;
    const enabledPatternNames = getEnabledPatternNames(); // Get currently enabled patterns (from host settings)

    if (elapsedTime - state.lastPatternChangeTime > patternChangeInterval && enabledPatternNames.length > 0) {
        // Logic is deterministic if seededRandom() is used correctly
        const effectiveDifficultyForPatterns = difficultyFactor * settings.patternComplexity;
        let possibleNextPatterns = availablePatterns.filter(p =>
            enabledPatternNames.includes(p.name) &&
            p.name !== state.currentBulletPattern &&
            effectiveDifficultyForPatterns >= (p.minDifficulty ?? 0) &&
            intensity >= (p.minIntensity ?? 0) // Use local intensity for triggering *check*
        );

        // Filter based on audio requirements (using local audio analysis)
        possibleNextPatterns = possibleNextPatterns.filter(p => {
            if (p.requires === 'bass') return bass > 0.65;
            if (p.requires === 'mid') return lowMid > 0.6 || highMid > 0.5;
            return true;
        });

        if (possibleNextPatterns.length > 0) {
            // USE SEEDED RANDOM for deterministic choice
            const nextPatternMeta = possibleNextPatterns[Math.floor(seededRandom() * possibleNextPatterns.length)];
            state.currentBulletPattern = nextPatternMeta.name;
             // Only log pattern changes on host to avoid spam? Or add check?
            // if (state.isHost) console.log(`Pattern Change Triggered: Time: ${elapsedTime.toFixed(1)}s, New Pattern: ${state.currentBulletPattern}`);
            state.lastPatternChangeTime = elapsedTime;
            if (state.currentBulletPattern === 'spiralOut') state.spiralAngle = 0;
             // USE SEEDED RANDOM for wall direction reset
            if (state.currentBulletPattern === 'wallSweep') state.wallDirection = seededRandom() > 0.5 ? 1 : -1;
        } else {
            // Fallback logic (also deterministic if seededRandom used)
            const fallbackPattern = enabledPatternNames.includes('randomSpread') ? 'randomSpread' : enabledPatternNames[0];
             if (fallbackPattern && state.currentBulletPattern !== fallbackPattern) {
                 state.currentBulletPattern = fallbackPattern;
                 // if (state.isHost) console.log(`Falling back to pattern: ${state.currentBulletPattern}`);
                 state.lastPatternChangeTime = elapsedTime;
             }
        }
    }


    // --- Bullet Spawning Logic (Deterministic) ---
    const timeSinceLastSpawn = elapsedTime - state.lastBulletSpawnTime;
    const difficultySpawnMultiplier = 1.0 - difficultyFactor * BULLET_SPAWN_DIFFICULTY_FACTOR;
    const densityIntervalMultiplier = 1.0 / Math.max(0.5, settings.bulletDensity);
    const maxSpawnInterval = BULLET_SPAWN_INTERVAL_MAX_BASE * difficultySpawnMultiplier * densityIntervalMultiplier;
    const minSpawnInterval = BULLET_SPAWN_INTERVAL_MIN_BASE * Math.max(0.45, difficultySpawnMultiplier) * densityIntervalMultiplier;
    // Use local intensity to determine if spawn *check* should occur
    const dynamicSpawnInterval = Math.max(minSpawnInterval, maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, BULLET_SPAWN_INTENSITY_POWER));

    let shouldSpawn = false;
    if (timeSinceLastSpawn >= dynamicSpawnInterval) {
        shouldSpawn = true;
    }

    // Check audio triggers (using local audio)
    const activePatternMeta = availablePatterns.find(p => p.name === state.currentBulletPattern);
    if (activePatternMeta) {
        const audioTriggerThreshold = 0.08;
        const randomTriggerFactor = (0.5 - difficultyFactor * 0.3);
        // USE SEEDED RANDOM for probability checks
        if (activePatternMeta.requires === 'bass' && bass > 0.7 && timeSinceLastSpawn > audioTriggerThreshold && seededRandom() > randomTriggerFactor) {
             shouldSpawn = true;
        } else if (activePatternMeta.requires === 'mid' && (lowMid > 0.6 || highMid > 0.5) && timeSinceLastSpawn > audioTriggerThreshold && seededRandom() > (randomTriggerFactor + 0.1)) {
             shouldSpawn = true;
        } else if (state.currentBulletPattern === 'shotgun' && intensity > 0.6 && timeSinceLastSpawn > 0.25 && seededRandom() > 0.3) {
             shouldSpawn = true;
        }
    }

    const MAX_BULLETS = Math.floor((MAX_BULLETS_BASE + difficultyFactor * MAX_BULLETS_DIFFICULTY_FACTOR) * settings.bulletDensity);

    if (shouldSpawn && bullets.length < MAX_BULLETS && enabledPatternNames.length > 0) {
        // Ensure current pattern is enabled (might change via settings update)
        if (enabledPatternNames.includes(state.currentBulletPattern)) {
            executeBulletPattern(state.currentBulletPattern, elapsedTime); // Execute using synced time
            state.lastBulletSpawnTime = elapsedTime;
        } else if (enabledPatternNames.length > 0) {
            // USE SEEDED RANDOM to pick new enabled pattern deterministically
             state.currentBulletPattern = enabledPatternNames[Math.floor(seededRandom() * enabledPatternNames.length)];
             console.warn("Current pattern was disabled, switching deterministically to:", state.currentBulletPattern);
             state.lastPatternChangeTime = elapsedTime;
             executeBulletPattern(state.currentBulletPattern, elapsedTime);
             state.lastBulletSpawnTime = elapsedTime;
        }
    }

    // --- Update Existing Bullets ---
    const removalMargin = 2;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    // Ensure camera has properties before using them
    if (!camera || typeof camera.top !== 'number' || typeof camera.bottom !== 'number' || typeof camera.right !== 'number' || typeof camera.left !== 'number') {
        console.warn("Camera properties invalid during bullet update.");
        return; // Skip update if camera isn't ready
    }
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const removeX = camera.right + removalMargin;
    const removeXneg = camera.left - removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet?.userData?.velocity || !bullet.material) {
            bullets.splice(i, 1);
            continue;
        }

        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        // Update shader uniforms (local visual effect)
        if (bullet.material instanceof THREE.ShaderMaterial && bullet.material.uniforms) {
             bullet.material.uniforms.u_time.value = currentTime;
             bullet.material.uniforms.u_intensity.value = intensity;
             bullet.material.uniforms.u_bass.value = bass;
             bullet.material.uniforms.u_treble.value = treble;
        }

        // Remove bullet if off-screen
        if (bullet.position.x > removeX || bullet.position.x < removeXneg ||
            bullet.position.y > removeY || bullet.position.y < removeYneg)
        {
            // Dispose resources
             if (bullet.material.uniforms) {
                 Object.values(bullet.material.uniforms).forEach(uniform => {
                     if (uniform.value && typeof uniform.value.dispose === 'function') {
                         uniform.value.dispose();
                     }
                 });
             }
            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose(); // Dispose geometry if not instanced
            if (bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);
        }
    }
}

// --- Pattern Execution Logic (Needs deterministic targeting) ---
function executeBulletPattern(patternName, elapsedTime) {
    // Use state directly
    const { boss, renderer, camera, settings, difficultyFactor, audioData, clientId, otherPlayers } = state;
    if (!boss || !audioData || !camera || !renderer.domElement) return;

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid;
    const highMid = audioData.highMid;
    const treble = audioData.treble;
    let bulletsToSpawn = 1;

    const aspect = renderer.domElement.width / renderer.domElement.height;
    if (!aspect || !camera.top || !camera.bottom) return; // Guard against invalid dimensions/camera
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    const difficultyMultiplier = 1.0 + difficultyFactor * 1.3;
    const densitySpawnMultiplier = settings.bulletDensity;
    const complexityMultiplier = settings.patternComplexity;

    // Get current delta time for frame-based calculations (like spiral)
    const currentDeltaTime = (performance.now() - state.lastFrameTime) / 1000;

    // --- Targeting Logic Helper ---
    const getTargetPlayerPosition = () => {
         const livingPlayerIds = Object.entries(state.room.presence)
             .filter(([id, p]) => !p.isDead && !p.isSpectating && (state.otherPlayers[id]?.mesh || id === clientId))
             .map(([id]) => id);

         if (livingPlayerIds.length === 0) return null;

         // USE SEEDED RANDOM for deterministic target selection
         const targetId = livingPlayerIds[Math.floor(seededRandom() * livingPlayerIds.length)];

         if (targetId === clientId) {
             return state.player?.position;
         } else {
             return state.otherPlayers[targetId]?.mesh?.position;
         }
     };


    switch (patternName) {
        case 'randomSpread':
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet({
                    targetPlayer: false,
                    // USE SEEDED RANDOM for deterministic direction
                    direction: new THREE.Vector3(seededRandom() - 0.5, -1, 0),
                    spread: Math.PI / 1.4
                });
            }
            break;

        case 'targetedStream':
             bulletsToSpawn = Math.floor((1 + intensity * 1.5) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(1, bulletsToSpawn);
             const streamSpread = Math.PI / (6 + intensity * 7 + difficultyFactor * 4 * complexityMultiplier);
             const streamSpeedBonus = (0.4 + intensity * 0.6 + highMid * 0.5) * (1.0 + difficultyFactor * 0.4);
             for (let i = 0; i < bulletsToSpawn; i++) {
                 spawnBullet({
                     targetPlayer: true, // Targeting logic inside spawnBullet uses seeded random
                     spread: streamSpread,
                     speedBonus: streamSpeedBonus
                 });
             }
            break;

        case 'spiralOut':
             const spiralSpeed = (0.1 + intensity * 0.25 + highMid * 0.1 + treble * 0.1 + difficultyFactor * 0.15 * complexityMultiplier) * Math.PI * 2 / 60; // Radians per frame target
             bulletsToSpawn = Math.floor((1 + Math.floor(intensity * 2.5)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(1, bulletsToSpawn);
             const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y;
             const spiralSpeedBonus = -0.8 + difficultyFactor * 0.2;
             for (let i = 0; i < bulletsToSpawn; i++) {
                 const angle = state.spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn));
                 const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                 spawnBullet({
                     direction: direction,
                     speedBonus: spiralSpeedBonus,
                     offsetY: spiralOffsetY,
                     offsetX: 0
                 });
             }
             // Update spiral angle using delta time for frame rate independence
             state.spiralAngle += spiralSpeed * (currentDeltaTime * 60); // Adjust speed based on actual frame time
             state.spiralAngle %= (Math.PI * 2);
            break;

         case 'wallSweep':
             bulletsToSpawn = Math.floor((4 + Math.floor(intensity * 6 + lowMid * 4)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(3, bulletsToSpawn);
             const wallWidth = frustumWidth * (0.8 + intensity * 0.15);
             const wallOffsetY = -0.5 * boss.scale.y;
             const wallSpeedBonus = -1.0 + difficultyFactor * 0.5;
             for (let i = 0; i < bulletsToSpawn; i++) {
                 const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1);
                 const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                 const driftFactor = state.wallDirection * (0.08 + difficultyFactor * 0.15 * complexityMultiplier);
                 const direction = new THREE.Vector3(driftFactor, -1, 0).normalize();
                 spawnBullet({
                     offsetX: offsetX,
                     offsetY: wallOffsetY,
                     direction: direction,
                     speedBonus: wallSpeedBonus
                 });
             }
             // USE SEEDED RANDOM for deterministic direction change check
             if (seededRandom() < (0.03 + difficultyFactor * 0.05 * complexityMultiplier)) {
                 state.wallDirection *= -1;
             }
             break;

        case 'bassPulse':
            if (bass < 0.68) break;
            bulletsToSpawn = Math.floor((4 + Math.floor(bass * 9)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(4, bulletsToSpawn);
            const pulseSpeedBonus = (0.6 + bass * 2.0) * (1.0 + difficultyFactor * 0.5);
            const pulseOffsetY = 0;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = (i / bulletsToSpawn) * Math.PI * 2;
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet({
                    direction: direction,
                    speedBonus: pulseSpeedBonus,
                    offsetY: pulseOffsetY,
                    offsetX: 0
                });
            }
            // Camera shake is local effect, fine to trigger here based on local audio
             shakeCamera((bass * 0.15 + difficultyFactor * 0.06), 130);
            break;

         case 'midBurst':
             if (lowMid < 0.5 && highMid < 0.4) break;
             bulletsToSpawn = Math.floor((2 + Math.floor(lowMid * 4 + highMid * 3)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(2, bulletsToSpawn);
             const burstSpread = Math.PI / (2.5 + difficultyFactor * 2 * complexityMultiplier);
             const burstSpeedBonus = 0.2 + lowMid * 0.5 + highMid * 0.3;
             const burstOffsetY = -boss.geometry.boundingSphere.radius * 0.5 * boss.scale.y;
             for(let i = 0; i < bulletsToSpawn; i++) {
                 const angleOffset = (bulletsToSpawn > 1 ? (i / (bulletsToSpawn - 1)) - 0.5 : 0) * burstSpread;
                 spawnBullet({
                     targetPlayer: false,
                     direction: new THREE.Vector3(0, -1, 0),
                     angleOffset: angleOffset,
                     offsetY: burstOffsetY,
                     speedBonus: burstSpeedBonus
                 });
             }
              shakeCamera((lowMid * 0.03 + highMid * 0.02), 80); // Local effect
             break;

        case 'crossfire':
            bulletsToSpawn = Math.floor((2 + Math.floor(intensity * 3 + highMid * 3)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(2, Math.min(10, bulletsToSpawn));
            const crossOffsetY = -0.2 * boss.scale.y;
            const crossSpeedBonus = 0.3 + difficultyFactor * 0.5;
            const crossWidth = frustumWidth * (0.4 + lowMid * 0.3);
            for (let i = 0; i < bulletsToSpawn; i++) {
                const side = (i % 2 === 0) ? 1 : -1;
                 // USE SEEDED RANDOM for deterministic offset
                const offsetX = side * crossWidth * (0.8 + seededRandom() * 0.4);
                // Use helper for deterministic target
                const targetPos = getTargetPlayerPosition();
                const targetX = targetPos ? targetPos.x * (0.5 + seededRandom() * 0.4) : 0; // USE SEEDED RANDOM
                const targetY = targetPos ? targetPos.y : camera.bottom; // Aim towards target Y or bottom

                const direction = new THREE.Vector3(targetX - offsetX, targetY - (boss.position.y + crossOffsetY), 0).normalize();
                spawnBullet({
                    offsetX: offsetX,
                    offsetY: crossOffsetY,
                    direction: direction,
                    speedBonus: crossSpeedBonus
                });
            }
            break;

         case 'wave':
             bulletsToSpawn = Math.floor((5 + Math.floor(intensity * 5 + treble * 5)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(4, Math.min(15, bulletsToSpawn));
             const waveWidth = frustumWidth * (0.6 + bass * 0.3);
             const waveAmplitude = 0.15 + highMid * 0.3 + difficultyFactor * 0.15 * complexityMultiplier;
             const waveFrequency = 2.5 + lowMid * 3 + difficultyFactor * 1 * complexityMultiplier;
             const waveSpeedBonus = -0.5 + intensity * 0.5;
             const waveOffsetY = -0.6 * boss.scale.y;
             for (let i = 0; i < bulletsToSpawn; i++) {
                 const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1);
                 const baseX = -waveWidth / 2 + fraction * waveWidth;
                 // Use synced elapsedTime
                 const waveAngle = Math.sin(elapsedTime * waveFrequency + fraction * Math.PI * 1.5) * waveAmplitude;
                 const direction = new THREE.Vector3(Math.sin(waveAngle), -Math.cos(waveAngle), 0).normalize();
                 spawnBullet({
                     offsetX: baseX,
                     offsetY: waveOffsetY,
                     direction: direction,
                     speedBonus: waveSpeedBonus
                 });
             }
             break;

        case 'shotgun':
             bulletsToSpawn = Math.floor((3 + Math.floor(bass * 4 + lowMid * 4)) * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(3, Math.min(8, bulletsToSpawn));
             const shotgunSpread = Math.PI / (8 + difficultyFactor * 4 * complexityMultiplier);
             const shotgunSpeedBonus = 1.0 + intensity * 1.0 + difficultyFactor * 0.6;
             const shotgunOffsetY = -boss.geometry.boundingSphere.radius * 0.3 * boss.scale.y;
             for (let i = 0; i < bulletsToSpawn; i++) {
                 spawnBullet({
                     targetPlayer: true, // Uses seeded random target selection
                     // USE SEEDED RANDOM for deterministic spread variation
                     spread: shotgunSpread * (0.8 + seededRandom() * 0.4),
                     offsetY: shotgunOffsetY,
                      // USE SEEDED RANDOM for deterministic speed variation
                     speedBonus: shotgunSpeedBonus * (0.9 + seededRandom() * 0.2)
                 });
             }
              shakeCamera((bass * 0.05 + lowMid * 0.03), 90); // Local effect
             break;

        default:
            console.warn("Unknown pattern name:", patternName, "- defaulting to randomSpread");
            executeBulletPattern('randomSpread', elapsedTime); // Fallback
            break;
    }
}


// --- Bullet Collision Check ---
// Now checks against all relevant players and returns array of collisions
export function checkBulletCollisions(playerPresences, localClientId) {
    const { bullets, otherPlayers, player: localPlayer } = state;
    const collisions = []; // Array to store { victimId, damage }

    // Filter to only check against players who are actually playing
    const activePlayers = Object.entries(playerPresences)
        .filter(([id, pres]) => !pres.isDead && !pres.isSpectating);

    if (activePlayers.length === 0) return collisions; // No one to hit

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet || !bullet.position || !bullet.userData) continue;

        const bulletRadius = bullet.userData.radius ?? 0.1;
        const bulletCenter = bullet.position;

        let hitDetectedThisBullet = false; // Prevent one bullet hitting multiple players

        for (const [clientId, presence] of activePlayers) {
             if (hitDetectedThisBullet) break; // Move to next bullet if this one hit someone

             let playerCenter = null;
             const playerRadius = 0.15; // Assuming constant radius

             // Get the correct position source
             if (clientId === localClientId) {
                 if (localPlayer) playerCenter = localPlayer.position;
             } else {
                 if (otherPlayers[clientId]?.mesh) playerCenter = otherPlayers[clientId].mesh.position;
             }

             if (!playerCenter) continue; // Skip if player representation not found

            const distanceSq = playerCenter.distanceToSquared(bulletCenter);
            const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);

            if (distanceSq <= radiiSumSq) {
                // Collision detected!
                const damage = bullet.userData.damage ?? 5;
                collisions.push({ victimId: clientId, damage: damage });
                hitDetectedThisBullet = true; // Mark bullet as 'used'

                // Clean up the collided bullet immediately
                 if (bullet.material?.uniforms) {
                     Object.values(bullet.material.uniforms).forEach(uniform => {
                         if (uniform.value && typeof uniform.value.dispose === 'function') uniform.value.dispose();
                     });
                 }
                 if (bullet.parent) state.scene.remove(bullet);
                 if (bullet.geometry) bullet.geometry.dispose();
                 if (bullet.material) bullet.material.dispose();
                 bullets.splice(i, 1); // Remove from state array
                 break; // Exit inner loop (player check) since bullet is gone
            }
        }
    }
    return collisions; // Return array of detected collisions
}


export function cleanupBullets() {
    state.bullets.forEach(bullet => {
        if (bullet.material?.uniforms) {
            Object.values(bullet.material.uniforms).forEach(uniform => {
                if (uniform.value && typeof uniform.value.dispose === 'function') {
                    uniform.value.dispose();
                }
            });
        }
        if (bullet.parent) state.scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) bullet.material.dispose();
    });
    state.bullets = [];
}