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
    const { boss, player, scene, difficultyFactor, settings } = state;
    const { overallIntensity: intensity, bass, lowMid, highMid, treble, average } = state.audioData; // Use state audio data

    if (!boss || !boss.geometry.boundingSphere) {
         console.warn("Cannot spawn bullet: Boss or its geometry not ready.");
        return;
    }

    const densitySpawnMultiplier = settings.bulletDensity;
    const difficultyMultiplier = 1.0 + difficultyFactor * 1.2; // General difficulty influence

    // --- Calculate Bullet Size ---
    const sizeDifficultyBonus = difficultyFactor * BULLET_SIZE_DIFFICULTY_BONUS;
    const minBulletSize = (BULLET_SIZE_MIN_BASE + sizeDifficultyBonus) * densitySpawnMultiplier;
    const maxBulletSize = (BULLET_SIZE_MAX_BASE + sizeDifficultyBonus * 1.5) * densitySpawnMultiplier;
    const bulletSize = THREE.MathUtils.lerp(minBulletSize, maxBulletSize,
        bass * 0.4 + lowMid * 0.4 + intensity * 0.2 // Weighted size based on audio
    );

    // --- Calculate Bullet Color ---
    const hueVariance = 0.18;
    const hue = 0.0 + (treble - bass) * hueVariance; // Shift hue based on treble/bass balance
    const saturation = 0.75 + (lowMid + highMid) * 0.25;
    const lightness = 0.5 + average * 0.15 + intensity * 0.1;
    const bulletColor = new THREE.Color().setHSL(
        (hue + 1.0) % 1.0, // Ensure hue wraps around
        Math.min(1.0, saturation),
        Math.min(1.0, lightness)
    );

    // --- Create Geometry and Material ---
    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 16); // Use calculated size
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 }, // Initial time
            u_intensity: { value: intensity },
            u_bass: { value: bass },
            u_treble: { value: treble }
        },
        vertexShader: bulletVertexShader,
        fragmentShader: bulletFragmentShader,
        transparent: true,
        side: THREE.DoubleSide // Render both sides if needed (e.g., for rotation)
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
    if (spawnConfig.targetPlayer && player) {
        direction = new THREE.Vector3().subVectors(player.position, bullet.position);
        if (direction.lengthSq() > 0.001) { // Avoid normalizing zero vector
            direction.normalize();
            // Apply inaccuracy based on audio, difficulty, and randomness
            const inaccuracyFactor = (intensity * 0.6 + treble * 0.4) * Math.pow(difficultyFactor, 1.3) * (Math.PI / 9);
            const inaccuracyAngle = (seededRandom() - 0.5) * inaccuracyFactor; // USE SEEDED RANDOM
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracyAngle);
        } else {
            direction = new THREE.Vector3(0, -1, 0); // Default downwards if player is exactly at spawn
        }
    } else {
        // Use provided direction or default downwards
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

    // Apply spread if specified
    if (spawnConfig.spread) {
        // Reduce spread slightly with difficulty
        const spreadFactor = Math.max(0.3, 1.0 - difficultyFactor * 0.3);
        // Modulate spread by audio and randomness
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
    // Adjust speed slightly based on density setting
    const densitySpeedFactor = 1.0 + (settings.bulletDensity - 1.0) * BULLET_SPEED_DENSITY_FACTOR;
    const finalSpeed = (BULLET_BASE_SPEED + speedVariation + difficultySpeedBonus + (spawnConfig.speedBonus || 0)) * densitySpeedFactor;

    // --- Store Data and Add to Scene ---
    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        damage: 5 + Math.floor(intensity * 5 + bass * 5 + lowMid * 3) + Math.floor(difficultyFactor * 4),
        radius: bulletSize // Store radius for collision
    };

    state.bullets.push(bullet); // Add to the global bullets array in state
    scene.add(bullet);
}

// --- Bullet Updating and Pattern Logic ---
export function updateBullets(deltaTime, elapsedTime) {
    const { renderer, camera, scene, bullets, settings, audioData, difficultyFactor } = state;
    if (!audioData) return;

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid;
    const highMid = audioData.highMid;
    const treble = audioData.treble;
    const currentTime = performance.now() / 1000; // Current time in seconds for shader

    // --- Pattern Switching Logic ---
    const complexityIntervalMultiplier = 1.0 / Math.max(0.5, settings.patternComplexity);
    const patternChangeInterval = Math.max(PATTERN_CHANGE_INTERVAL_BASE, PATTERN_CHANGE_INTERVAL_MIN - difficultyFactor * PATTERN_CHANGE_DIFFICULTY_FACTOR) * complexityIntervalMultiplier;
    const enabledPatternNames = getEnabledPatternNames(); // Get currently enabled patterns

    if (elapsedTime - state.lastPatternChangeTime > patternChangeInterval && enabledPatternNames.length > 1) {
        const effectiveDifficultyForPatterns = difficultyFactor * settings.patternComplexity;
        let possibleNextPatterns = availablePatterns.filter(p =>
            enabledPatternNames.includes(p.name) &&
            p.name !== state.currentBulletPattern &&
            effectiveDifficultyForPatterns >= (p.minDifficulty ?? 0) && // Check difficulty requirement
            intensity >= (p.minIntensity ?? 0) // Check intensity requirement
        );

        // Filter based on specific audio requirements (bass, mid)
        possibleNextPatterns = possibleNextPatterns.filter(p => {
            if (p.requires === 'bass') return bass > 0.65;
            if (p.requires === 'mid') return lowMid > 0.6 || highMid > 0.5;
            return true; // No specific audio requirement
        });

        if (possibleNextPatterns.length > 0) {
            const nextPatternMeta = possibleNextPatterns[Math.floor(seededRandom() * possibleNextPatterns.length)]; // USE SEEDED RANDOM
            state.currentBulletPattern = nextPatternMeta.name;
            console.log(`Time: ${elapsedTime.toFixed(1)}s, Diff: ${difficultyFactor.toFixed(2)}, EffPatternDiff: ${effectiveDifficultyForPatterns.toFixed(2)}, Int: ${intensity.toFixed(2)}, Pattern: ${state.currentBulletPattern}`);
            state.lastPatternChangeTime = elapsedTime;
            // Reset pattern-specific state if necessary
            if (state.currentBulletPattern === 'spiralOut') state.spiralAngle = 0;
            if (state.currentBulletPattern === 'wallSweep') state.wallDirection = seededRandom() > 0.5 ? 1 : -1; // USE SEEDED RANDOM
            // if (state.currentBulletPattern === 'wave') { /* reset wave state if needed */ }
        } else {
            // Fallback if no suitable pattern found
            const fallbackPattern = enabledPatternNames.includes('randomSpread') ? 'randomSpread' : enabledPatternNames[0];
            if (fallbackPattern && state.currentBulletPattern !== fallbackPattern) {
                 state.currentBulletPattern = fallbackPattern;
                 console.log(`Time: ${elapsedTime.toFixed(1)}s, Falling back to pattern: ${state.currentBulletPattern}`);
                 state.lastPatternChangeTime = elapsedTime;
            }
        }
    }

    // --- Bullet Spawning Logic ---
    const timeSinceLastSpawn = elapsedTime - state.lastBulletSpawnTime;
    const difficultySpawnMultiplier = 1.0 - difficultyFactor * BULLET_SPAWN_DIFFICULTY_FACTOR;
    const densityIntervalMultiplier = 1.0 / Math.max(0.5, settings.bulletDensity); // Faster spawn with higher density
    // Calculate dynamic spawn interval based on intensity and difficulty
    const maxSpawnInterval = BULLET_SPAWN_INTERVAL_MAX_BASE * difficultySpawnMultiplier * densityIntervalMultiplier;
    const minSpawnInterval = BULLET_SPAWN_INTERVAL_MIN_BASE * Math.max(0.45, difficultySpawnMultiplier) * densityIntervalMultiplier;
    const dynamicSpawnInterval = Math.max(minSpawnInterval, maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, BULLET_SPAWN_INTENSITY_POWER));

    let shouldSpawn = false;
    if (timeSinceLastSpawn >= dynamicSpawnInterval) {
        shouldSpawn = true;
    }

    // Allow specific patterns to trigger spawns based on audio peaks, even if interval isn't met yet
    const activePatternMeta = availablePatterns.find(p => p.name === state.currentBulletPattern);
    if (activePatternMeta) {
        const audioTriggerThreshold = 0.08; // Minimum time between audio-triggered spawns
        const randomTriggerFactor = (0.5 - difficultyFactor * 0.3); // Probability factor
        if (activePatternMeta.requires === 'bass' && bass > 0.7 && timeSinceLastSpawn > audioTriggerThreshold && seededRandom() > randomTriggerFactor) { // USE SEEDED RANDOM
             shouldSpawn = true;
        } else if (activePatternMeta.requires === 'mid' && (lowMid > 0.6 || highMid > 0.5) && timeSinceLastSpawn > audioTriggerThreshold && seededRandom() > (randomTriggerFactor + 0.1)) { // Slightly less likely than bass // USE SEEDED RANDOM
             shouldSpawn = true;
        } else if (state.currentBulletPattern === 'shotgun' && intensity > 0.6 && timeSinceLastSpawn > 0.25 && seededRandom() > 0.3) { // Shotgun needs a small cooldown // USE SEEDED RANDOM
             shouldSpawn = true;
        }
    }

    // Calculate max bullets based on difficulty and density
    const MAX_BULLETS = Math.floor((MAX_BULLETS_BASE + difficultyFactor * MAX_BULLETS_DIFFICULTY_FACTOR) * settings.bulletDensity);

    // Execute spawn if conditions met
    if (shouldSpawn && bullets.length < MAX_BULLETS && enabledPatternNames.length > 0) {
         // Ensure the current pattern is actually enabled before executing
        if (enabledPatternNames.includes(state.currentBulletPattern)) {
             executeBulletPattern(state.currentBulletPattern, elapsedTime); // Pass elapsedTime for pattern logic
             state.lastBulletSpawnTime = elapsedTime;
        } else if (enabledPatternNames.length > 0) {
             // Switch to a random enabled pattern if the current one got disabled
             state.currentBulletPattern = enabledPatternNames[Math.floor(seededRandom() * enabledPatternNames.length)]; // USE SEEDED RANDOM
             console.warn("Current pattern was disabled, switching randomly to:", state.currentBulletPattern);
             state.lastPatternChangeTime = elapsedTime; // Treat as a pattern change
             executeBulletPattern(state.currentBulletPattern, elapsedTime);
             state.lastBulletSpawnTime = elapsedTime;
        }
    }

    // --- Update Existing Bullets ---
    const removalMargin = 2; // Extra margin outside the screen to remove bullets
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const removeX = camera.right + removalMargin;
    const removeXneg = camera.left - removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet || !bullet.userData || !bullet.material) { // Check material existence
            bullets.splice(i, 1); // Remove invalid bullet entries
            continue;
        }

        // Update position
        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        // Update shader uniforms if it's a ShaderMaterial
        if (bullet.material instanceof THREE.ShaderMaterial && bullet.material.uniforms) {
             bullet.material.uniforms.u_time.value = currentTime;
             bullet.material.uniforms.u_intensity.value = intensity;
             bullet.material.uniforms.u_bass.value = bass;
             bullet.material.uniforms.u_treble.value = treble;
        }

        // Remove bullet if it's off-screen
        if (bullet.position.x > removeX || bullet.position.x < removeXneg ||
            bullet.position.y > removeY || bullet.position.y < removeYneg)
        {
            // Dispose of resources
             if (bullet.material.uniforms) {
                 Object.values(bullet.material.uniforms).forEach(uniform => {
                     // Check if uniform value has a dispose method (like textures)
                     if (uniform.value && typeof uniform.value.dispose === 'function') {
                         uniform.value.dispose();
                     }
                 });
             }
            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            bullets.splice(i, 1); // Remove from array
        }
    }
}

// --- Pattern Execution Logic ---
function executeBulletPattern(patternName, elapsedTime) {
    const { boss, renderer, camera, settings, difficultyFactor, audioData } = state;
    if (!boss || !audioData) return;

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid;
    const highMid = audioData.highMid;
    const treble = audioData.treble;
    let bulletsToSpawn = 1;

    // Get screen dimensions
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    // Modifiers based on settings and game state
    const difficultyMultiplier = 1.0 + difficultyFactor * 1.3;
    const densitySpawnMultiplier = settings.bulletDensity;
    const complexityMultiplier = settings.patternComplexity; // Use complexity setting

    switch (patternName) {
        case 'randomSpread':
            // Spawn more bullets based on intensity, treble, difficulty, density, complexity
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn); // Ensure at least one
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet({
                    targetPlayer: false, // Not targeted
                    direction: new THREE.Vector3(seededRandom() - 0.5, -1, 0), // Random direction downwards // USE SEEDED RANDOM
                    spread: Math.PI / 1.4 // Wide spread angle
                });
            }
            break;

        case 'targetedStream':
             bulletsToSpawn = Math.floor((1 + intensity * 1.5) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(1, bulletsToSpawn);
             // Narrower spread influenced by intensity, difficulty, complexity
             const streamSpread = Math.PI / (6 + intensity * 7 + difficultyFactor * 4 * complexityMultiplier);
             const streamSpeedBonus = (0.4 + intensity * 0.6 + highMid * 0.5) * (1.0 + difficultyFactor * 0.4);
             for (let i = 0; i < bulletsToSpawn; i++) {
                 spawnBullet({
                     targetPlayer: true, // Aim towards player
                     spread: streamSpread, // Apply narrow spread
                     speedBonus: streamSpeedBonus // Faster bullets
                 });
             }
            break;

        case 'spiralOut':
            // Spiral speed influenced by audio, difficulty, complexity
            const spiralSpeed = (0.1 + intensity * 0.25 + highMid * 0.1 + treble * 0.1 + difficultyFactor * 0.15 * complexityMultiplier) * Math.PI * 2 / 60; // Radians per frame (assuming 60fps target for speed)
            bulletsToSpawn = Math.floor((1 + Math.floor(intensity * 2.5)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y; // Spawn slightly lower
            const spiralSpeedBonus = -0.8 + difficultyFactor * 0.2; // Slightly slower bullets
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = state.spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn)); // Distribute bullets around the current angle
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet({
                    direction: direction,
                    speedBonus: spiralSpeedBonus,
                    offsetY: spiralOffsetY,
                    offsetX: 0 // Spawn from center X
                });
            }
            // Update spiral angle for next frame, considering deltaTime
             const deltaTime = (performance.now() - state.lastFrameTime) / 1000; // Get delta time from state
             state.spiralAngle += spiralSpeed * (deltaTime * 60); // Update angle based on frame time
             state.spiralAngle %= (Math.PI * 2); // Keep angle within 0-2PI
            break;

        case 'wallSweep':
             bulletsToSpawn = Math.floor((4 + Math.floor(intensity * 6 + lowMid * 4)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(3, bulletsToSpawn);
             const wallWidth = frustumWidth * (0.8 + intensity * 0.15); // Wall width based on screen
             const wallOffsetY = -0.5 * boss.scale.y; // Spawn lower
             const wallSpeedBonus = -1.0 + difficultyFactor * 0.5; // Slower bullets
             for (let i = 0; i < bulletsToSpawn; i++) {
                 const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1); // Position across the wall
                 const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                 // Slight horizontal drift influenced by direction, difficulty, complexity
                 const driftFactor = state.wallDirection * (0.08 + difficultyFactor * 0.15 * complexityMultiplier);
                 const direction = new THREE.Vector3(driftFactor, -1, 0).normalize();
                 spawnBullet({
                     offsetX: offsetX,
                     offsetY: wallOffsetY,
                     direction: direction,
                     speedBonus: wallSpeedBonus
                 });
             }
             // Chance to reverse direction increases with difficulty/complexity
             if (seededRandom() < (0.03 + difficultyFactor * 0.05 * complexityMultiplier)) { // USE SEEDED RANDOM
                 state.wallDirection *= -1;
             }
            break;

        case 'bassPulse':
            if (bass < 0.68) break; // Only trigger on strong bass
            bulletsToSpawn = Math.floor((4 + Math.floor(bass * 9)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(4, bulletsToSpawn);
            const pulseSpeedBonus = (0.6 + bass * 2.0) * (1.0 + difficultyFactor * 0.5); // Fast bullets
            const pulseOffsetY = 0; // Spawn from boss center Y
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = (i / bulletsToSpawn) * Math.PI * 2; // Equally spaced angles
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet({
                    direction: direction,
                    speedBonus: pulseSpeedBonus,
                    offsetY: pulseOffsetY,
                    offsetX: 0 // Spawn from boss center X
                });
            }
            shakeCamera((bass * 0.15 + difficultyFactor * 0.06), 130); // Camera shake effect
            break;

        case 'midBurst':
             if (lowMid < 0.5 && highMid < 0.4) break; // Trigger on mid frequencies
             bulletsToSpawn = Math.floor((2 + Math.floor(lowMid * 4 + highMid * 3)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
             bulletsToSpawn = Math.max(2, bulletsToSpawn);
             const burstSpread = Math.PI / (2.5 + difficultyFactor * 2 * complexityMultiplier); // Moderate spread
             const burstSpeedBonus = 0.2 + lowMid * 0.5 + highMid * 0.3; // Moderate speed bonus
             const burstOffsetY = -boss.geometry.boundingSphere.radius * 0.5 * boss.scale.y; // Spawn slightly lower
             for(let i = 0; i < bulletsToSpawn; i++) {
                 // Angle offset based on bullet index and spread
                 const angleOffset = (bulletsToSpawn > 1 ? (i / (bulletsToSpawn - 1)) - 0.5 : 0) * burstSpread;
                 spawnBullet({
                     targetPlayer: false, // Not targeted
                     direction: new THREE.Vector3(0, -1, 0), // Base direction downwards
                     angleOffset: angleOffset, // Apply calculated angle offset
                     offsetY: burstOffsetY,
                     speedBonus: burstSpeedBonus
                 });
             }
             shakeCamera((lowMid * 0.03 + highMid * 0.02), 80); // Smaller camera shake
             break;

         case 'crossfire':
            bulletsToSpawn = Math.floor((2 + Math.floor(intensity * 3 + highMid * 3)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(2, Math.min(10, bulletsToSpawn)); // Cap number of bullets
            const crossOffsetY = -0.2 * boss.scale.y; // Spawn slightly below center
            const crossSpeedBonus = 0.3 + difficultyFactor * 0.5; // Moderate speed
            const crossWidth = frustumWidth * (0.4 + lowMid * 0.3); // Spawn width based on screen/mids
            for (let i = 0; i < bulletsToSpawn; i++) {
                const side = (i % 2 === 0) ? 1 : -1; // Alternate sides
                const offsetX = side * crossWidth * (0.8 + seededRandom() * 0.4); // Randomize horizontal position slightly // USE SEEDED RANDOM
                // Aim slightly towards player's X, randomized
                const targetX = state.player ? state.player.position.x * (0.5 + seededRandom() * 0.4) : 0; // USE SEEDED RANDOM
                const targetY = state.player ? state.player.position.y : camera.bottom; // Aim towards player Y or bottom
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
            bulletsToSpawn = Math.max(4, Math.min(15, bulletsToSpawn)); // Cap bullets
            const waveWidth = frustumWidth * (0.6 + bass * 0.3); // Width based on screen/bass
            // Wave amplitude based on audio, difficulty, complexity
            const waveAmplitude = 0.15 + highMid * 0.3 + difficultyFactor * 0.15 * complexityMultiplier;
            // Wave frequency based on audio, difficulty, complexity
            const waveFrequency = 2.5 + lowMid * 3 + difficultyFactor * 1 * complexityMultiplier;
            const waveSpeedBonus = -0.5 + intensity * 0.5; // Slightly slower bullets
            const waveOffsetY = -0.6 * boss.scale.y; // Spawn lower
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1); // Position across the wave
                const baseX = -waveWidth / 2 + fraction * waveWidth;
                // Calculate angle based on time and position in the wave
                const waveAngle = Math.sin(elapsedTime * waveFrequency + fraction * Math.PI * 1.5) * waveAmplitude;
                // Direction perpendicular to the wave angle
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
            bulletsToSpawn = Math.max(3, Math.min(8, bulletsToSpawn)); // Cap bullets
            // Tighter spread influenced by difficulty/complexity
            const shotgunSpread = Math.PI / (8 + difficultyFactor * 4 * complexityMultiplier);
            const shotgunSpeedBonus = 1.0 + intensity * 1.0 + difficultyFactor * 0.6; // Faster bullets
            const shotgunOffsetY = -boss.geometry.boundingSphere.radius * 0.3 * boss.scale.y; // Spawn slightly lower
             for (let i = 0; i < bulletsToSpawn; i++) {
                 spawnBullet({
                     targetPlayer: true, // Aim towards player
                     // Randomize spread slightly per bullet
                     spread: shotgunSpread * (0.8 + seededRandom() * 0.4), // USE SEEDED RANDOM
                     offsetY: shotgunOffsetY,
                     // Randomize speed slightly per bullet
                     speedBonus: shotgunSpeedBonus * (0.9 + seededRandom() * 0.2) // USE SEEDED RANDOM
                 });
             }
             shakeCamera((bass * 0.05 + lowMid * 0.03), 90); // Medium camera shake
             break;


        default:
            console.warn("Unknown pattern name:", patternName, "- defaulting to randomSpread");
            executeBulletPattern('randomSpread', elapsedTime); // Fallback to random spread
            break;
    }
}

// New function to update bullets during replay mode
export function updateReplayBullets(deltaTime, elapsedTime) {
    // Clean up any existing bullets that should be removed
    cleanupOutdatedReplayBullets();
    
    // Find the relevant bullet snapshot for the current time
    if (!state.bulletReplayData || state.bulletReplayData.length === 0) return;
    
    // Advance the index to the right time frame
    while (state.currentBulletReplayIndex < state.bulletReplayData.length - 1 && 
           elapsedTime >= state.bulletReplayData[state.currentBulletReplayIndex + 1].t) {
        state.currentBulletReplayIndex++;
    }
    
    // Get current snapshot
    const currentSnapshot = state.bulletReplayData[state.currentBulletReplayIndex];
    if (!currentSnapshot) return;
    
    // If we have a next snapshot, interpolate bullet positions
    if (state.currentBulletReplayIndex < state.bulletReplayData.length - 1) {
        const nextSnapshot = state.bulletReplayData[state.currentBulletReplayIndex + 1];
        const alpha = (elapsedTime - currentSnapshot.t) / (nextSnapshot.t - currentSnapshot.t);
        
        // Update existing bullets or create new ones as needed
        updateOrCreateReplayBullets(currentSnapshot, nextSnapshot, alpha);
    } else {
        // For the last snapshot, just use the exact positions
        updateOrCreateReplayBullets(currentSnapshot, null, 0);
    }
    
    // Update shader uniforms for all active replay bullets
    const currentTime = performance.now() / 1000;
    state.replayActiveBullets.forEach(bullet => {
        if (bullet.material instanceof THREE.ShaderMaterial && bullet.material.uniforms) {
            bullet.material.uniforms.u_time.value = currentTime;
            // Use recorded audio data or reasonable values
            bullet.material.uniforms.u_intensity.value = state.audioData.smoothedIntensity || 0.5;
            bullet.material.uniforms.u_bass.value = state.audioData.smoothedBass || 0.5;
            bullet.material.uniforms.u_treble.value = state.audioData.smoothedTreble || 0.5;
        }
    });
}

// Helper function to update or create bullets based on replay data
function updateOrCreateReplayBullets(currentSnapshot, nextSnapshot, alpha) {
    // Get existing active bullets and their IDs
    const activeBulletIds = state.replayActiveBullets.map(b => b.userData.replayId);
    
    // Process each bullet in the current snapshot
    currentSnapshot.bullets.forEach((bulletData, index) => {
        // Generate a unique ID for this bullet based on snapshot and index
        const bulletId = `${state.currentBulletReplayIndex}-${index}`;
        
        // Check if this bullet already exists in our active bullets
        const existingIndex = activeBulletIds.indexOf(bulletId);
        let bullet;
        
        if (existingIndex >= 0) {
            // Update existing bullet
            bullet = state.replayActiveBullets[existingIndex];
        } else {
            // Create new bullet
            bullet = createReplayBullet(bulletData);
            bullet.userData.replayId = bulletId;
            state.replayActiveBullets.push(bullet);
            state.scene.add(bullet);
        }
        
        // Update position (interpolate if we have a next snapshot)
        if (nextSnapshot && alpha > 0) {
            const nextBulletData = nextSnapshot.bullets[index];
            if (nextBulletData) {
                bullet.position.x = THREE.MathUtils.lerp(bulletData.position.x, nextBulletData.position.x, alpha);
                bullet.position.y = THREE.MathUtils.lerp(bulletData.position.y, nextBulletData.position.y, alpha);
                bullet.position.z = THREE.MathUtils.lerp(bulletData.position.z, nextBulletData.position.z, alpha);
            } else {
                // If bullet doesn't exist in next snapshot, use current position
                bullet.position.set(bulletData.position.x, bulletData.position.y, bulletData.position.z);
            }
        } else {
            // Use exact position from current snapshot
            bullet.position.set(bulletData.position.x, bulletData.position.y, bulletData.position.z);
        }
    });
}

// Create a new bullet for replay based on recorded data
function createReplayBullet(bulletData) {
    const bulletGeometry = new THREE.CircleGeometry(bulletData.radius, 16);
    const bulletColor = new THREE.Color(bulletData.color.r, bulletData.color.g, bulletData.color.b);
    
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 },
            u_intensity: { value: 0.5 }, // Default values
            u_bass: { value: 0.5 },
            u_treble: { value: 0.5 }
        },
        vertexShader: bulletVertexShader,
        fragmentShader: bulletFragmentShader,
        transparent: true,
        side: THREE.DoubleSide
    });
    
    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);
    bullet.position.set(bulletData.position.x, bulletData.position.y, bulletData.position.z);
    
    // Store original data for collision detection
    bullet.userData = {
        velocity: new THREE.Vector3(bulletData.velocity.x, bulletData.velocity.y, bulletData.velocity.z),
        damage: bulletData.damage,
        radius: bulletData.radius
    };
    
    return bullet;
}

// Remove bullets that should no longer be visible
function cleanupOutdatedReplayBullets() {
    if (!state.scene) return;
    
    // Calculate screen boundaries
    const renderer = state.renderer;
    const camera = state.camera;
    if (!renderer || !camera) return;
    
    const removalMargin = 2;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const removeX = camera.right + removalMargin;
    const removeXneg = camera.left - removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;
    
    // Remove bullets that are off-screen
    for (let i = state.replayActiveBullets.length - 1; i >= 0; i--) {
        const bullet = state.replayActiveBullets[i];
        if (!bullet) {
            state.replayActiveBullets.splice(i, 1);
            continue;
        }
        
        // Check if bullet is off-screen
        if (bullet.position.x > removeX || bullet.position.x < removeXneg ||
            bullet.position.y > removeY || bullet.position.y < removeYneg) {
            if (bullet.parent) state.scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            state.replayActiveBullets.splice(i, 1);
        }
    }
}

// Modified collision check function to work with both normal and replay bullets
export function checkBulletCollisions() {
    const { player, playerHealth, bullets, replayActiveBullets, scene, replayMode } = state;
    // Skip collision checks if player is not valid or is dead
    if (!player || !player.visible || playerHealth <= 0) return 0;

    const playerRadius = state.settings.PLAYER_RADIUS ?? 0.15; // Use configured radius
    const playerCenter = player.position;
    
    // Determine which bullet array to use based on game mode
    const activeBullets = replayMode ? replayActiveBullets : bullets;
    
    for (let i = activeBullets.length - 1; i >= 0; i--) {
        const bullet = activeBullets[i];
        // Use stored radius or default
        const bulletRadius = (bullet.userData && typeof bullet.userData.radius === 'number') ? bullet.userData.radius : 0.1;
        const bulletCenter = bullet.position;

        const distanceSq = playerCenter.distanceToSquared(bulletCenter);
        const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);

        if (distanceSq <= radiiSumSq) {
            // In replay mode, just remove the bullet visually without affecting health
            if (replayMode) {
                // Clean up the collided bullet visually
                if (bullet.material.uniforms) {
                    Object.values(bullet.material.uniforms).forEach(uniform => {
                        if (uniform.value && typeof uniform.value.dispose === 'function') {
                            uniform.value.dispose();
                        }
                    });
                }
                if (bullet.parent) scene.remove(bullet);
                if (bullet.geometry) bullet.geometry.dispose();
                if (bullet.material) bullet.material.dispose();
                activeBullets.splice(i, 1); // Remove from state array
                return 0; // No damage in replay mode
            }

            // Normal game mode collision handling
            const damage = (bullet.userData && typeof bullet.userData.damage === 'number') ? bullet.userData.damage : 5;
            
            // Clean up the collided bullet
            if (bullet.material.uniforms) {
                Object.values(bullet.material.uniforms).forEach(uniform => {
                    if (uniform.value && typeof uniform.value.dispose === 'function') {
                        uniform.value.dispose();
                    }
                });
            }
            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            activeBullets.splice(i, 1); // Remove from state array

            return damage; // Return damage amount for the first hit detected
        }
    }
    return 0; // No collision detected this frame
}

// Modified cleanup to handle both normal and replay bullets
export function cleanupBullets() {
    // Clean up regular bullets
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
    state.bullets = []; // Clear the array
    
    // Clean up replay bullets
    state.replayActiveBullets.forEach(bullet => {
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
    state.replayActiveBullets = []; // Clear the array
}