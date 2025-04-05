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
let startTime, lastFrameTime;
let animationFrameId;
let playerHealth = 100;
const MAX_HEALTH = 100;
let mousePosition = new THREE.Vector2(); // To store normalized mouse coordinates
let originalCameraPos = new THREE.Vector3(); // Declare camera position storage

// Define Constants
const PLAYER_RADIUS = 0.25;
const PLAYER_COLOR_NORMAL = new THREE.Color(0x00ff00); // Green
const PLAYER_COLOR_HIT = new THREE.Color(0xff0000);   // Red
const PLAYER_HIT_DURATION = 100; // ms

const BOSS_COLOR_BASE = new THREE.Color(0xff8800); // Orange-ish
const BOSS_PULSATE_SPEED = 5; // Radians per second

const BULLET_COLOR_LOW = new THREE.Color(0xffff00); // Yellow
const BULLET_COLOR_HIGH = new THREE.Color(0xff00ff); // Magenta

function init() {
    scene = new THREE.Scene();

    // Camera setup
    const aspect = gameContainer.clientWidth / gameContainer.clientHeight;
    const frustumSize = 12;
    camera = new THREE.OrthographicCamera(frustumSize * aspect / -2, frustumSize * aspect / 2, frustumSize / 2, frustumSize / -2, 0.1, 1000);
    camera.position.z = 10; // Position the camera along the Z-axis
    originalCameraPos.copy(camera.position); // Store initial position

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); // Ensure alpha for potential transparency
    renderer.setClearColor(0x000000, 0); // Set clear color to black, fully transparent
    renderer.setSize(gameContainer.clientWidth, gameContainer.clientHeight);

    // Player setup
    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16); // Simple circle for player
    const playerMaterial = new THREE.MeshBasicMaterial({
        color: PLAYER_COLOR_NORMAL,
        side: THREE.DoubleSide // Ensure player circle is visible from both sides
    });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.userData = {}; // Initialize userData for custom properties like lastBossDamageTime
    scene.add(player);

    // Boss setup
    const bossGeometry = new THREE.IcosahedronGeometry(1, 0); // Example: Icosahedron
    const bossMaterial = new THREE.MeshStandardMaterial({
        color: BOSS_COLOR_BASE,
        emissive: BOSS_COLOR_BASE, // Make it glow a bit
        emissiveIntensity: 0.3,
        metalness: 0.2,
        roughness: 0.6
     });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.geometry.computeBoundingSphere(); // Needed for size calculations
    scene.add(boss);

    // Add basic ambient light
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    // Add a directional light
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(0, 1, 1);
    scene.add(directionalLight);

    window.addEventListener('resize', onWindowResize, false);
    onWindowResize(); // Initial setup

    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
    gameContainer.addEventListener('mousemove', onMouseMove, false);
    gameContainer.addEventListener('mouseleave', () => {
        // Optionally keep player at edge, or let mouse handler do its job
        // updatePlayerPositionBasedOnMouse(); // May cause player to jump if mouse leaves quickly
    });

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    if (overlayMessage) overlayMessage.textContent = "Upload an audio file and press Start!";
}

function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;
        startButton.disabled = false;
        if (overlayMessage) overlayMessage.textContent = "Audio loaded! Press Start.";
        // No need to revoke object URL here, keep it for the player
    } else {
        startButton.disabled = true;
        if (overlayMessage) overlayMessage.textContent = "Upload an audio file and press Start!";
    }
}

function setupAudioContext() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (!source || source.mediaElement !== audioPlayer) {
        if (source) {
            source.disconnect(); // Disconnect previous source if exists
        }
        source = audioContext.createMediaElementSource(audioPlayer);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 256; // Smaller FFT size for faster analysis
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        source.connect(analyser);
        analyser.connect(audioContext.destination); // Connect analyser to output
    }
}

function startGame() {
    if (!audioPlayer.src) return;

    overlay.style.display = 'none';
    gameContainer.style.display = 'block';

    // Ensure AudioContext is resumed (required by browsers)
    if (audioContext && audioContext.state === 'suspended') {
        audioContext.resume();
    }

    setupAudioContext(); // Ensure context and analyser are ready

    playerHealth = MAX_HEALTH;
    if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth;
    if (player && player.material) player.material.color.set(PLAYER_COLOR_NORMAL);
    player.position.y = camera.bottom + 1; // Reset player position
    if (boss) boss.position.y = camera.top - 1.5; // Reset boss position
    bullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) bullet.material.dispose();
    });
    bullets = [];
    let lastBulletSpawnTime = 0;
    let lastPatternChangeTime = 0;
    let currentBulletPattern = 'randomSpread'; // Reset pattern
    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = "0.00";
    if (intensityDisplay) intensityDisplay.textContent = "0.00";

    audioPlayer.play()
        .then(() => {
            startTime = performance.now();
            lastFrameTime = startTime; // Initialize lastFrameTime
            gameRunning = true;
            gameLoop();
            onWindowResize(); // Call resize again to ensure everything is placed correctly after display change
        })
        .catch(error => {
            console.error("Error playing audio:", error);
            overlay.style.display = 'flex';
            gameContainer.style.display = 'none';
            if (overlayMessage) overlayMessage.textContent = `Error: ${error.message}. Try uploading again.`;
        });
}

function stopGame(reason = "Game Over") {
    gameRunning = false;
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
    audioPlayer.pause();
    audioPlayer.currentTime = 0; // Reset audio playback

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    const finalTime = timeSurvivedDisplay ? timeSurvivedDisplay.textContent : 'N/A';
    if (overlayMessage) {
        overlayMessage.innerHTML = `${reason}<br>You survived for ${finalTime} seconds. <br>Upload another file or press Start to play again.`;
    }
    startButton.disabled = !audioPlayer.src; // Re-enable start if audio is loaded

    // Reset camera shake effect
    let cameraShakeDuration = 0;
    if (originalCameraPos) camera.position.copy(originalCameraPos);
}

function getAudioIntensity() {
    let overallIntensity = 0;
    let bass = 0;
    let mids = 0;
    let treble = 0;
    let average = 0;

    if (analyser && dataArray) {
        analyser.getByteFrequencyData(dataArray);
        const bufferLength = analyser.frequencyBinCount;

        let sum = 0;
        const bassEndIndex = Math.floor(bufferLength * 0.15); // ~0-15% for bass
        const midEndIndex = Math.floor(bufferLength * 0.6); // ~15-60% for mids
        // ~60-100% for treble

        let bassSum = 0;
        for (let i = 0; i < bassEndIndex; i++) {
            bassSum += dataArray[i];
        }
        bass = (bassSum / (bassEndIndex || 1)) / 255; // Normalize

        let midSum = 0;
        for (let i = bassEndIndex; i < midEndIndex; i++) {
            midSum += dataArray[i];
        }
        mids = (midSum / (midEndIndex - bassEndIndex || 1)) / 255; // Normalize

        let trebleSum = 0;
        for (let i = midEndIndex; i < bufferLength; i++) {
            trebleSum += dataArray[i];
        }
        treble = (trebleSum / (bufferLength - midEndIndex || 1)) / 255; // Normalize

        for (let i = 0; i < bufferLength; i++) {
            sum += dataArray[i];
        }
        average = (sum / bufferLength) / 255; // Normalize average volume

        // Intensity can be a mix, maybe weighted average or max
        overallIntensity = Math.max(bass * 1.2, mids * 0.9, treble * 1.0, average); // Example weighting
        overallIntensity = Math.min(1.0, overallIntensity * 1.3); // Clamp and boost slightly
    }

    return {
        overallIntensity: overallIntensity || 0,
        bass: bass || 0,
        mids: mids || 0,
        treble: treble || 0,
        average: average || 0,
    };
}

function gameLoop(timestamp) {
    if (!gameRunning) return;

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = performance.now();
    const elapsedTime = startTime ? (currentTime - startTime) / 1000 : 0;
    const deltaTime = startTime ? (currentTime - (lastFrameTime || startTime)) / 1000 : 0;
    lastFrameTime = currentTime;

    // Prevent huge deltaTime after pause or tab switch
    const cappedDeltaTime = Math.min(deltaTime, 0.1); // Cap delta time to 100ms (10fps equivalent)

    const audioData = getAudioIntensity();
    const intensity = audioData.overallIntensity;

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = intensity.toFixed(2);

    updatePlayer(cappedDeltaTime); // Use capped delta time
    updateBoss(audioData, elapsedTime, cappedDeltaTime); // Use capped delta time
    updateBullets(audioData, elapsedTime, cappedDeltaTime); // Use capped delta time
    checkCollisions();
    updateEnvironment(audioData, elapsedTime, cappedDeltaTime); // Use capped delta time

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

function onWindowResize() {
    const containerWidth = gameContainer.clientWidth;
    const containerHeight = gameContainer.clientHeight;

    if (!containerWidth || !containerHeight || !renderer || !camera) return; // Added renderer/camera check

    renderer.setSize(containerWidth, containerHeight);

    const aspect = containerWidth / containerHeight;
    const frustumSize = 12;
    camera.left = frustumSize * aspect / -2;
    camera.right = frustumSize * aspect / 2;
    camera.top = frustumSize / 2;
    camera.bottom = frustumSize / -2;
    camera.updateProjectionMatrix();
    originalCameraPos.copy(camera.position); // Update original position on resize too

    if (player) {
        // updatePlayerPositionBasedOnMouse should handle initial placement relative to camera view
        updatePlayerPositionBasedOnMouse();
    }
    if (boss && !gameRunning) {
         // Keep boss at top if game hasn't started yet
         boss.position.y = camera.top - 1.5 * (boss.scale.y || 1); // Adjust for boss scale
    }
}

function onMouseMove(event) {
    if (!gameRunning || !player || !gameContainer || !camera) return;

    const rect = gameContainer.getBoundingClientRect();
    // Calculate mouse position in normalized device coordinates (-1 to +1)
    mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    updatePlayerPositionBasedOnMouse();
}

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
    const playerRadius = PLAYER_RADIUS;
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

function updatePlayer(deltaTime) {
    if (!player) return;

    // Hit effect logic is handled in applyDamage
    // Movement logic is handled by onMouseMove and updatePlayerPositionBasedOnMouse
    // Clamping is also handled in updatePlayerPositionBasedOnMouse
    // This function might become redundant or used for other player-specific updates later
}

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
    const bulletMaterial = new THREE.MeshBasicMaterial({
        color: bulletColor,
        side: THREE.DoubleSide // Ensure bullet circle is visible from both sides
    });
    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

    // Store radius directly in userData for easier access in collision detection
    bullet.userData.radius = bulletSize;

    bullet.position.copy(boss.position);
    // Use bounding sphere for offset calculation, ensure it exists
    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();
    const bossScaledRadius = boss.geometry.boundingSphere ? boss.geometry.boundingSphere.radius * boss.scale.y : 0.5 * boss.scale.y; // Default offset if sphere fails

    const scaledOffsetY = (spawnConfig.offsetY !== undefined ? spawnConfig.offsetY : (-bossScaledRadius * 0.9));
    const scaledOffsetX = (spawnConfig.offsetX || 0); // Offset X is usually absolute or relative to width
    bullet.position.x += scaledOffsetX;
    bullet.position.y += scaledOffsetY;


    let direction;
    if (spawnConfig.targetPlayer && player) {
        direction = new THREE.Vector3().subVectors(player.position, bullet.position);
        if (direction.lengthSq() > 0) {
            direction.normalize();
            // Apply inaccuracy *after* normalization
            const inaccuracy = intensity * (Math.PI / 8) * (Math.random() - 0.5);
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracy);
        } else {
            direction = new THREE.Vector3(0, -1, 0); // Default if player is exactly at spawn point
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

    // Ensure direction is normalized before scaling for velocity
    direction.normalize();

    const baseSpeed = 3.0;
    const speedVariation = intensity * 4.0;
    const finalSpeed = baseSpeed + speedVariation + (spawnConfig.speedBonus || 0);

    // Store velocity, spawn time, and damage in userData
    bullet.userData.velocity = direction.multiplyScalar(finalSpeed);
    bullet.userData.spawnTime = performance.now();
    bullet.userData.damage = 5 + Math.floor(intensity * 10);
    // Add radius again for safety, though already set above
    bullet.userData.radius = bulletSize;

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

    // Player radius defined globally
    const playerRadius = PLAYER_RADIUS;
    const playerCenter = player.position;

    // Bullet Collisions
    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet || !bullet.geometry) continue; // Check if bullet and geometry exist

        // Use pre-calculated or default radius
        const bulletRadius = bullet.userData.radius || 0.1; // Access radius from userData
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
                return; // Exit early if player is defeated
            }
        }
    }

    // Boss Collision
    if (!boss.geometry.boundingSphere) {
        boss.geometry.computeBoundingSphere();
    }
    if (!boss.geometry.boundingSphere) return; // Guard against missing sphere

    const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x; // Use scaled radius
    const bossCenter = boss.position;

    const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
    const bossCollisionRadius = bossRadius * 0.8; // Use 80% of boss radius for collision
    const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

    if (playerBossDistanceSq <= playerBossRadiiSumSq) {
        const bossDamageCooldown = 250; // ms between boss contact damage
        const now = performance.now();
        if (!player.userData.lastBossDamageTime || (now - player.userData.lastBossDamageTime > bossDamageCooldown)) {
            const bass = getAudioIntensity().bass; // Get current bass level
            const bossDamage = 10 + Math.floor(bass * 15); // Damage based on bass
            applyDamage(bossDamage, 'boss');
            player.userData.lastBossDamageTime = now; // Record time of damage

            if (playerHealth <= 0) {
                console.log("Player health reached zero from boss collision.");
                return; // Exit early if player is defeated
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

function shakeCamera(intensity, duration) {
    // Check if camera exists before accessing position
    if (!camera) return;
    // Update logic only if the new shake is stronger or the old one finished
    if (duration > 0 && (intensity >= cameraShakeIntensity || performance.now() > cameraShakeStartTime + cameraShakeDuration)) {
        cameraShakeIntensity = intensity;
        cameraShakeDuration = duration;
        cameraShakeStartTime = performance.now();
        // Store the camera's *current* position before applying shake
        originalCameraPos.copy(camera.position);
    }
}

function updateEnvironment(audioData, elapsedTime, deltaTime) {
    if (!gameContainer || !camera) return; // Add checks

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const time = performance.now();

    // Background color update
    const baseHue = 0.6; // Blue/purple range
    const hueShift = intensity * 0.3; // Shift hue based on overall intensity
    const baseLightness = 0.03; // Very dark base
    const pulseLightness = bass * 0.15; // Amount of lightness pulse from bass
    const pulseCycle = Math.sin(time * 0.005 * (1 + bass * 2)); // Speed up pulse with bass
    const targetLightness = baseLightness + pulseLightness * (0.5 + pulseCycle * 0.5); // Apply pulse

    const currentColor = new THREE.Color(gameContainer.style.backgroundColor || '#000000');
    const targetColor = new THREE.Color().setHSL(baseHue + hueShift, 0.7, targetLightness); // Target color based on HSL
    currentColor.lerp(targetColor, 5 * deltaTime); // Smoothly transition color
    gameContainer.style.backgroundColor = currentColor.getStyle(); // Apply color to container

    // Camera shake update
    if (cameraShakeDuration > 0) {
        const elapsedShakeTime = time - cameraShakeStartTime;
        if (elapsedShakeTime < cameraShakeDuration) {
            const remainingRatio = 1 - (elapsedShakeTime / cameraShakeDuration); // How much shake is left
            const currentShakeIntensity = cameraShakeIntensity * remainingRatio; // Intensity decreases over time
            const shakeOffsetX = (Math.random() - 0.5) * currentShakeIntensity * 2;
            const shakeOffsetY = (Math.random() - 0.5) * currentShakeIntensity * 2;
            // Apply shake relative to the stored original position for this shake instance
            camera.position.x = originalCameraPos.x + shakeOffsetX;
            camera.position.y = originalCameraPos.y + shakeOffsetY;
            camera.position.z = originalCameraPos.z; // Keep z the same
        } else {
            cameraShakeDuration = 0; // Shake ended
            cameraShakeIntensity = 0;
            camera.position.copy(originalCameraPos); // Reset to position before shake started
        }
    } else if (cameraShakeIntensity === 0) { // If no shake is active
         // This ensures the camera doesn't drift if mouse isn't moving and shake just ended
         // However, mouse movement constantly updates position anyway via updatePlayerPositionBasedOnMouse -> unproject
         // We might not need to explicitly reset here if shakeCamera correctly stores pre-shake pos.
         // Let's keep originalCameraPos updated unless shake is active
         // originalCameraPos.copy(camera.position); // Maybe remove this line
    }
     // Ensure the 'original' position is kept up-to-date *unless* a shake is active.
     // This means shakeCamera should store the position *at the start* of the shake.
     // And when the shake finishes, it should reset *to that stored position*.
     // No need to constantly update originalCameraPos here.
}

init();