import * as THREE from 'three';

// --- Game Setup ---
const canvas = document.getElementById('game-canvas');
const audioUpload = document.getElementById('audio-upload');
const startButton = document.getElementById('start-button');
const audioPlayer = document.getElementById('audio-player');
const timeSurvivedDisplay = document.getElementById('time-survived');
const intensityDisplay = document.getElementById('intensity');
const playerHealthDisplay = document.getElementById('player-health');
const gameContainer = document.getElementById('game-container');
const overlay = document.getElementById('overlay');
const loadingMessage = document.getElementById('loading-message');
const overlayMessage = overlay.querySelector('p');

let scene, camera, renderer;
let player, boss;
let bullets = [];
let audioContext, analyser, source, dataArray;
let gameRunning = false;
let startTime;
let animationFrameId;
let playerHealth = 100;
const MAX_HEALTH = 100;
let mousePosition = new THREE.Vector2(); // To store normalized mouse coordinates

// ... (rest of variables remain the same)

const PLAYER_COLOR_NORMAL = 0x00ff00;
// ... (rest of constants remain the same)

function init() {
    scene = new THREE.Scene();

    // ... (camera setup remains the same)

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    // ... (renderer setup remains the same)

    // ... (player geometry and material remains the same)
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    scene.add(player);

    // ... (boss setup remains the same)
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    scene.add(boss);

    window.addEventListener('resize', onWindowResize, false);
    onWindowResize();

    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
    gameContainer.addEventListener('mousemove', onMouseMove, false);
    // Prevent player from sticking to edge if mouse leaves the container
    gameContainer.addEventListener('mouseleave', () => {
        // Optional: Decide if you want the player to stay at the edge or reset/stop moving
        // For now, it will just stop getting updates, effectively staying at the last edge position.
    });

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    if (overlayMessage) overlayMessage.textContent = "Upload an audio file and press Start!";
}

function onWindowResize() {
    const containerWidth = gameContainer.clientWidth;
    const containerHeight = gameContainer.clientHeight;

    if (!containerWidth || !containerHeight) return;

    renderer.setSize(containerWidth, containerHeight);

    const aspect = containerWidth / containerHeight;
    const frustumSize = 12;
    camera.left = frustumSize * aspect / -2;
    camera.right = frustumSize * aspect / 2;
    camera.top = frustumSize / 2;
    camera.bottom = frustumSize / -2;
    camera.updateProjectionMatrix();

    if (player) {
        if (!gameRunning) {
            player.position.y = camera.bottom + 1; // Initial position before game starts
        }
        // Update player position based on mouse if game is running (or potentially always)
        updatePlayerPositionBasedOnMouse();
    }
    if (boss && !gameRunning) boss.position.y = camera.top - 1.5;
}

// New function to handle mouse movement
function onMouseMove(event) {
    if (!gameRunning || !player || !gameContainer || !camera) return;

    const rect = gameContainer.getBoundingClientRect();
    // Calculate mouse position in normalized device coordinates (-1 to +1)
    mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    updatePlayerPositionBasedOnMouse();
}

// New function to update player position based on mouse, also called on resize
function updatePlayerPositionBasedOnMouse() {
    if (!player || !camera) return;

    // Convert normalized device coordinates to world coordinates
    const vector = new THREE.Vector3(mousePosition.x, mousePosition.y, 0.5); // z=0.5 is arbitrary, in front of camera near plane
    vector.unproject(camera);

    // Project onto the xy plane (z=0)
    const dir = vector.sub(camera.position).normalize();
    const distance = -camera.position.z / dir.z;
    const worldPos = camera.position.clone().add(dir.multiplyScalar(distance));

    // Clamp player position to screen boundaries
    const playerRadius = 0.25; // Use the same radius as before
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const minX = -frustumWidth / 2 + playerRadius;
    const maxX = frustumWidth / 2 - playerRadius;
    const minY = camera.bottom + playerRadius;
    const maxY = camera.top - playerRadius;

    player.position.x = Math.max(minX, Math.min(maxX, worldPos.x));
    player.position.y = Math.max(minY, Math.min(maxY, worldPos.y));
}

function handleAudioUpload(event) {
    // ... (no changes in this function)
}

// ... (rest of functions handleAudioUpload, setupAudioContext, startGame, stopGame, getAudioIntensity remain the same)

function gameLoop(timestamp) {
    if (!gameRunning) return;

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = performance.now();
    const elapsedTime = startTime ? (currentTime - startTime) / 1000 : 0;
    const deltaTime = startTime ? (currentTime - (lastFrameTime || startTime)) / 1000 : 0;
    lastFrameTime = currentTime;

    const audioData = getAudioIntensity();
    const intensity = audioData.overallIntensity;

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = intensity.toFixed(2);

    updatePlayer(deltaTime); // Player update now mainly handles hit effects, clamping if needed
    updateBoss(audioData, elapsedTime, deltaTime);
    updateBullets(audioData, elapsedTime, deltaTime);
    checkCollisions();
    updateEnvironment(audioData, elapsedTime, deltaTime);

    renderer.render(scene, camera);

    if (playerHealth <= 0 && gameRunning) {
        stopGame("Player defeated");
        return;
    }

    if (audioPlayer.ended && gameRunning) {
        stopGame("Song Finished");
        return;
    }
}

function updatePlayer(deltaTime) {
    if (!player) return;

    const playerRadius = 0.25;

    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const minX = -frustumWidth / 2 + playerRadius;
    const maxX = frustumWidth / 2 - playerRadius;
    const minY = camera.bottom + playerRadius;
    const maxY = camera.top - playerRadius;

    // Movement logic is now handled by onMouseMove and updatePlayerPositionBasedOnMouse
    // We still keep the clamping here as a safeguard, although updatePlayerPositionBasedOnMouse also clamps.
    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));

    // Player hit effect logic remains the same (or other non-movement updates)
    // Example: player flashing on hit is handled in applyDamage
}

// ... (rest of functions updateBoss, spawnBullet, updateBullets, executeBulletPattern, checkCollisions, applyDamage, shakeCamera, updateEnvironment remain the same)

function updateBoss(audioData, elapsedTime, deltaTime) {
    if (!boss) return;

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const average = audioData.average;
    const treble = audioData.treble;

    const swaySpeed = 0.4 + intensity * 1.0;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const maxSway = (frustumWidth / 2) * (0.4 + average * 0.4);
    boss.position.x = Math.sin(elapsedTime * swaySpeed) * maxSway;

    const baseScale = 0.9;
    const pulseAmount = bass * 0.6;
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + bass)) * 0.5);
    const currentScale = boss.scale.x;
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, 10 * deltaTime);
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();

    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(treble * 0.1, 0, intensity * 0.2);
    boss.material.color.lerp(targetColor, 5 * deltaTime);

    const rotSpeedFactor = 0.5 + intensity * 1.5;
    boss.rotation.x = (boss.rotation.x + (0.005 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
    boss.rotation.y = (boss.rotation.y + (0.008 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
}

let lastBulletSpawnTime = 0;
let lastPatternChangeTime = 0;
let currentBulletPattern = 'randomSpread';
const patternDuration = 8;
let spiralAngle = 0;
let wallDirection = 1;

function spawnBullet(audioData, spawnConfig) {
    if (!boss) return;

    const intensity = audioData.overallIntensity;
    const averageVolume = audioData.average;

    const minBulletSize = 0.06;
    const maxBulletSize = 0.35;
    const bulletSize = THREE.MathUtils.lerp(minBulletSize, maxBulletSize, averageVolume * 0.8 + intensity * 0.2);

    const bulletColor = BULLET_COLOR_LOW.clone().lerp(BULLET_COLOR_HIGH, intensity);

    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 8);
    const bulletMaterial = new THREE.MeshBasicMaterial({ color: bulletColor, side: THREE.DoubleSide });
    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);
    bullet.userData.radius = bulletSize;

    bullet.position.copy(boss.position);
    const scaledOffsetY = (spawnConfig.offsetY !== undefined ? spawnConfig.offsetY : (-boss.geometry.boundingSphere.radius * 0.9)) * boss.scale.y;
    const scaledOffsetX = (spawnConfig.offsetX || 0) * boss.scale.x;
    bullet.position.x += scaledOffsetX;
    bullet.position.y += scaledOffsetY;

    let direction;
    if (spawnConfig.targetPlayer && player) {
        direction = new THREE.Vector3().subVectors(player.position, bullet.position);
        if (direction.lengthSq() > 0) {
            direction.normalize();
            const inaccuracy = intensity * (Math.PI / 8) * (Math.random() - 0.5);
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracy);
        } else {
            direction = new THREE.Vector3(0, -1, 0);
        }
    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

    if (spawnConfig.spread) {
        const spreadAngle = (Math.random() - 0.5) * spawnConfig.spread * (1 + intensity * 0.5);
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
    }
    if (spawnConfig.angleOffset) {
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
    }

    const baseSpeed = 3.0;
    const speedVariation = intensity * 4.0;
    const finalSpeed = baseSpeed + speedVariation + (spawnConfig.speedBonus || 0);

    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        damage: 5 + Math.floor(intensity * 10)
    };

    bullets.push(bullet);
    scene.add(bullet);
}

function updateBullets(audioData, elapsedTime, deltaTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const timeSinceLastSpawn = elapsedTime - (lastBulletSpawnTime || 0);

    if (elapsedTime - (lastPatternChangeTime || 0) > patternDuration) {
        const patterns = ['randomSpread', 'targetedStream', 'spiralOut', 'wallSweep', 'bassPulse'];
        let nextPattern;
        const randomChoice = Math.random();

        if (intensity > 0.75 && randomChoice > 0.3) {
            const hardPatterns = ['spiralOut', 'wallSweep', 'targetedStream'];
            nextPattern = hardPatterns[Math.floor(Math.random() * hardPatterns.length)];
        } else if (bass > 0.8 && randomChoice > 0.5) {
            nextPattern = 'bassPulse';
        } else {
            const easyPatterns = ['randomSpread', 'targetedStream'];
            nextPattern = easyPatterns[Math.floor(Math.random() * easyPatterns.length)];
        }

        if (nextPattern !== currentBulletPattern) {
            currentBulletPattern = nextPattern;
            console.log("Switching pattern to:", currentBulletPattern);
            lastPatternChangeTime = elapsedTime;
            if (currentBulletPattern === 'spiralOut') spiralAngle = 0;
            if (currentBulletPattern === 'wallSweep') wallDirection = Math.random() > 0.5 ? 1 : -1;
        }
    }

    const maxSpawnInterval = 0.5;
    const minSpawnInterval = 0.05;
    const dynamicSpawnInterval = maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, 2);

    let shouldSpawn = false;
    if (timeSinceLastSpawn >= dynamicSpawnInterval) {
        shouldSpawn = true;
    }
    if (currentBulletPattern === 'bassPulse' && bass > 0.8 && Math.random() > 0.4) {
        shouldSpawn = true;
    }

    const MAX_BULLETS = 400;
    if (shouldSpawn && bullets.length < MAX_BULLETS) {
        executeBulletPattern(currentBulletPattern, audioData, elapsedTime);
        lastBulletSpawnTime = elapsedTime;
    }

    const removalMargin = 2;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const removeX = frustumWidth / 2 + removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet) continue;

        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        if (bullet.position.x > removeX || bullet.position.x < -removeX ||
            bullet.position.y > removeY || bullet.position.y < removeYneg) {
            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);
        }
    }
}

function executeBulletPattern(patternName, audioData, elapsedTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    let bulletsToSpawn = 1;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    if (!boss || !boss.geometry.boundingSphere) return;

    switch (patternName) {
        case 'randomSpread':
            bulletsToSpawn = Math.floor(1 + intensity * 6);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 2
                });
            }
            break;

        case 'targetedStream':
            bulletsToSpawn = Math.floor(1 + intensity * 3);
            const streamSpread = Math.PI / (10 + (1 - intensity) * 15);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: true,
                    spread: streamSpread,
                    speedBonus: 0.5 + intensity * 1.0
                });
            }
            break;

        case 'spiralOut':
            const spiralSpeed = (0.15 + intensity * 0.3) * Math.PI * 2 / 60;
            bulletsToSpawn = 2 + Math.floor(intensity * 3);
            const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: -0.5,
                    offsetY: spiralOffsetY,
                    offsetX: 0
                });
            }
            spiralAngle += spiralSpeed;
            if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2;
            break;

        case 'wallSweep':
            bulletsToSpawn = 6 + Math.floor(intensity * 12);
            const wallWidth = frustumWidth * 0.9;
            const wallOffsetY = -0.5 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn === 1) ? 0.5 : i / (bulletsToSpawn - 1);
                const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                const direction = new THREE.Vector3(wallDirection * 0.1, -1, 0).normalize();
                spawnBullet(audioData, {
                    offsetX: offsetX,
                    offsetY: wallOffsetY,
                    direction: direction,
                    speedBonus: -1.0
                });
            }
            if (Math.random() < 0.03) {
                wallDirection *= -1;
            }
            break;

        case 'bassPulse':
            if (bass < 0.6) break;
            bulletsToSpawn = 5 + Math.floor(bass * 10);
            const pulseSpeedBonus = 1.0 + bass * 2.0;
            const pulseOffsetY = 0;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = (i / bulletsToSpawn) * Math.PI * 2;
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: pulseSpeedBonus,
                    offsetY: pulseOffsetY,
                    offsetX: 0
                });
            }
            shakeCamera(bass * 0.15, 150);
            break;

        default:
            bulletsToSpawn = Math.floor(1 + intensity * 6);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 2
                });
            }
            break;
    }
}

function checkCollisions() {
    if (!player || !player.visible || playerHealth <= 0 || !boss || !boss.visible) return;

    const playerRadius = 0.25;
    const playerCenter = player.position;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        const bulletRadius = bullet.userData.radius || 0.1;
        const bulletCenter = bullet.position;

        const distanceSq = playerCenter.distanceToSquared(bulletCenter);
        const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);

        if (distanceSq <= radiiSumSq) {
            const damage = bullet.userData.damage || 5;
            applyDamage(damage, 'bullet');

            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);

            if (playerHealth <= 0) {
                console.log("Player health reached zero from bullet.");
                return;
            }
        }
    }

    if (!boss.geometry.boundingSphere) {
        boss.geometry.computeBoundingSphere();
    }
    const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x;
    const bossCenter = boss.position;

    const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
    const bossCollisionRadius = bossRadius * 0.8;
    const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

    if (playerBossDistanceSq <= playerBossRadiiSumSq) {
        const bossDamageCooldown = 250;
        const now = performance.now();
        if (!player.userData.lastBossDamageTime || (now - player.userData.lastBossDamageTime > bossDamageCooldown)) {
            const bass = getAudioIntensity().bass;
            const bossDamage = 10 + Math.floor(bass * 15);
            applyDamage(bossDamage, 'boss');
            player.userData.lastBossDamageTime = now;

            if (playerHealth <= 0) {
                console.log("Player health reached zero from boss collision.");
                return;
            }
        }
    }
}

function applyDamage(amount, source) {
    if (!player || playerHealth <= 0) return;

    playerHealth -= amount;
    playerHealth = Math.max(0, playerHealth);
    if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth;

    console.log(`Hit! Source: ${source}, Damage: ${amount}, Health Left: ${playerHealth}`);

    player.material.color.set(PLAYER_COLOR_HIT);
    setTimeout(() => {
        if (gameRunning && player && player.material && playerHealth > 0) {
            player.material.color.set(PLAYER_COLOR_NORMAL);
        }
    }, PLAYER_HIT_DURATION);

    const shakeIntensity = (source === 'boss') ? 0.15 : 0.1;
    const shakeDuration = (source === 'boss') ? 150 : 120;
    shakeCamera(shakeIntensity, shakeDuration);

    if (playerHealth <= 0 && gameRunning) {
        setTimeout(() => stopGame("Player defeated"), 50);
    }
}

let cameraShakeIntensity = 0;
let cameraShakeDuration = 0;
let cameraShakeStartTime = 0;
const originalCameraPos = new THREE.Vector3();

function shakeCamera(intensity, duration) {
    if (duration > 0 && (intensity >= cameraShakeIntensity || performance.now() > cameraShakeStartTime + cameraShakeDuration)) {
        cameraShakeIntensity = intensity;
        cameraShakeDuration = duration;
        cameraShakeStartTime = performance.now();
        originalCameraPos.copy(camera.position);
    }
}

function updateEnvironment(audioData, elapsedTime, deltaTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const time = performance.now();

    const baseHue = 0.6;
    const hueShift = intensity * 0.3;
    const baseLightness = 0.03;
    const pulseLightness = bass * 0.15;
    const pulseCycle = Math.sin(time * 0.005 * (1 + bass * 2));
    const targetLightness = baseLightness + pulseLightness * (0.5 + pulseCycle * 0.5);

    const currentColor = new THREE.Color(gameContainer.style.backgroundColor || '#000000');
    const targetColor = new THREE.Color().setHSL(baseHue + hueShift, 0.7, targetLightness);
    currentColor.lerp(targetColor, 5 * deltaTime);
    gameContainer.style.backgroundColor = currentColor.getStyle();

    if (cameraShakeDuration > 0) {
        const elapsedShakeTime = time - cameraShakeStartTime;
        if (elapsedShakeTime < cameraShakeDuration) {
            const remainingRatio = 1 - (elapsedShakeTime / cameraShakeDuration);
            const currentShakeIntensity = cameraShakeIntensity * remainingRatio;
            const shakeOffsetX = (Math.random() - 0.5) * currentShakeIntensity * 2;
            const shakeOffsetY = (Math.random() - 0.5) * currentShakeIntensity * 2;
            camera.position.x = originalCameraPos.x + shakeOffsetX;
            camera.position.y = originalCameraPos.y + shakeOffsetY;
        } else {
            cameraShakeDuration = 0;
            camera.position.copy(originalCameraPos);
        }
    } else {
        if (!camera.position.equals(originalCameraPos) && cameraShakeIntensity === 0) {
            camera.position.copy(originalCameraPos);
        }
    }
    if (cameraShakeDuration <= 0) {
        originalCameraPos.copy(camera.position);
    }
}

init();