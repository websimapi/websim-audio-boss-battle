// --- Imports ---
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
const controlSchemeRadios = document.querySelectorAll('input[name="control-scheme"]');

let scene, camera, renderer;
let player, boss;
let bullets = [];
let audioContext, analyser, source, dataArray;
let gameRunning = false;
let startTime;
let animationFrameId;
let playerHealth = 100;
const MAX_HEALTH = 100;
let controlScheme = 'wasd'; // Default control scheme
let mousePosition = new THREE.Vector2(); // Store mouse position relative to canvas

const keys = {};

// --- Constants ---
const PLAYER_RADIUS = 0.15; // NEW: Define player radius constant
const PLAYER_COLOR_NORMAL = 0x00ff00;
const PLAYER_COLOR_HIT = 0xffffff;
const PLAYER_HIT_DURATION = 150;

const BOSS_COLOR_BASE = new THREE.Color(0xff0000);
const BOSS_PULSATE_SPEED = 2;

const BULLET_COLOR_LOW = new THREE.Color(0xffa500);
const BULLET_COLOR_HIGH = new THREE.Color(0xff4500);

function init() {
    scene = new THREE.Scene();

    const aspect = gameContainer.clientWidth / gameContainer.clientHeight || 1;
    const frustumSize = 12;
    camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2,
        frustumSize * aspect / 2,
        frustumSize / 2,
        frustumSize / -2,
        0.1,
        1000
    );
    camera.position.z = 10;

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setSize(gameContainer.clientWidth, gameContainer.clientHeight);

    // --- Player Setup ---
    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16); // Use constant
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    scene.add(player);

    // --- Boss Setup ---
    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1);
    const bossMaterial = new THREE.MeshBasicMaterial({ color: BOSS_COLOR_BASE, wireframe: true });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    scene.add(boss);

    window.addEventListener('resize', onWindowResize, false);
    onWindowResize();

    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    gameContainer.addEventListener('mousemove', handleMouseMove, false); // Listen on container
    gameContainer.addEventListener('mouseleave', handleMouseLeave, false); // Handle mouse leaving

    // Listen for changes in control scheme selection
    controlSchemeRadios.forEach(radio => {
        radio.addEventListener('change', (event) => {
            controlScheme = event.target.value;
            console.log("Control Scheme changed to:", controlScheme);
            // Reset keys if switching away from WASD
            if (controlScheme !== 'wasd') {
                 Object.keys(keys).forEach(key => keys[key] = false);
            }
        });
    });

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    if (overlayMessage) overlayMessage.textContent = "Upload an audio file and press Start!";
}

function handleKeyDown(event) {
    if (controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
     if (controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
    if (controlScheme === 'mouse' && gameRunning) {
        const rect = gameContainer.getBoundingClientRect();
        // Calculate mouse position in normalized device coordinates (-1 to +1)
        mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    }
}

function handleMouseLeave() {
    // Optional: Decide what happens when mouse leaves the game area
    // For now, the player will just stop at the last known mouse position inside
    // We could also make it stop moving, or continue towards the edge etc.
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

    // Adjust starting positions slightly if needed due to new size/shape
    if (player && !gameRunning) player.position.y = camera.bottom + PLAYER_RADIUS + 0.5; // Use radius
    if (boss && !gameRunning) boss.position.y = camera.top - 1.5;
}

function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        if (loadingMessage) loadingMessage.style.display = 'block';
        startButton.disabled = true;

        if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioPlayer.src);
        }

        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;

        if (audioContext) {
            audioContext.close().catch(e => console.error("Error closing previous AudioContext:", e));
            audioContext = null;
            source = null;
            analyser = null;
        }

        audioPlayer.onloadedmetadata = () => {
            setupAudioContext();
            if (audioContext) {
                startButton.disabled = false;
                if (overlayMessage) overlayMessage.textContent = `Ready to play: ${file.name}`;
                console.log("Audio loaded and context ready:", file.name);
            } else {
                if (overlayMessage) overlayMessage.textContent = "Error initializing audio. Please try another file.";
                startButton.disabled = true;
            }
            if (loadingMessage) loadingMessage.style.display = 'none';
        };
        audioPlayer.onerror = (e) => {
            console.error("Audio loading error:", e);
            alert("Error loading audio file. It might be corrupted or an unsupported format.");
            if (loadingMessage) loadingMessage.style.display = 'none';
            if (overlayMessage) overlayMessage.textContent = "Error loading audio. Please try another file.";
            startButton.disabled = true;
            audioUpload.value = null;
            if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                URL.revokeObjectURL(audioPlayer.src);
                audioPlayer.src = '';
            }
        }
    } else {
        startButton.disabled = true;
        if (overlayMessage) overlayMessage.textContent = "Upload an audio file and press Start!";
    }
}

function setupAudioContext() {
    if (audioContext) {
        if (audioContext.state === 'closed') {
            audioContext = null;
        } else {
            console.log("Attempting to reuse existing AudioContext.");
            try {
                if (!source) source = audioContext.createMediaElementSource(audioPlayer);
                if (!analyser) analyser = audioContext.createAnalyser();

                analyser.fftSize = 512;
                analyser.smoothingTimeConstant = 0.7;
                const bufferLength = analyser.frequencyBinCount;
                dataArray = new Uint8Array(bufferLength);

                source.disconnect();
                analyser.disconnect();
                source.connect(analyser);
                analyser.connect(audioContext.destination);
                console.log("AudioContext reconnected/reused.");
                return;
            } catch (e) {
                console.error("Error reusing/reconnecting existing AudioContext:", e, "Will attempt to recreate.");
                audioContext.close().catch(err => console.error("Error closing faulty context:", err));
                audioContext = null;
                source = null;
                analyser = null;
            }
        }
    }

    try {
        console.log("Creating new AudioContext.");
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        source = audioContext.createMediaElementSource(audioPlayer);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.7;
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        source.connect(analyser);
        analyser.connect(audioContext.destination);
        console.log("New AudioContext setup complete.");
    } catch (e) {
        console.error("Error setting up new AudioContext:", e);
        alert("Could not initialize audio processing. Your browser might not support the Web Audio API or there was an issue with the audio source.");
        audioContext = null;
        startButton.disabled = true;
    }
}

function startGame() {
    if (!audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA) {
        console.error("Audio not ready.");
        if (overlayMessage) overlayMessage.textContent = "Audio not loaded. Please upload a file.";
        return;
    }
    if (!audioContext || !source || !analyser) {
        console.error("Audio context not ready.");
        setupAudioContext();
        if (!audioContext) {
            if (overlayMessage) overlayMessage.textContent = "Audio context failed. Try reloading or a different file.";
            return;
        }
        console.log("Audio context re-initialized, try starting again.");
        if (overlayMessage) overlayMessage.textContent = "Audio ready, press Start again.";
        return;
    }

    if (audioContext.state === 'suspended') {
        audioContext.resume().catch(e => {
            console.error("Error resuming AudioContext:", e);
            alert("Could not resume audio playback. User interaction might be required.");
            return;
        });
    }

    console.log("Starting game with control scheme:", controlScheme);
    overlay.style.display = 'none';
    gameContainer.style.display = 'block';
    onWindowResize(); // Call resize again to ensure bounds are correct

    gameRunning = true;
    startTime = performance.now();
    playerHealth = MAX_HEALTH;
    if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth;

    bullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) bullet.material.dispose();
    });
    bullets = [];

    if (player) {
        player.position.set(0, camera.bottom + PLAYER_RADIUS + 0.5, 0);
        player.rotation.set(0, 0, 0);
        player.material.color.set(PLAYER_COLOR_NORMAL);
        player.visible = true;
        player.userData = player.userData || {};
    }

    if (boss) {
        boss.position.set(0, camera.top - 1.5, 0);
        boss.scale.set(1, 1, 1);
        boss.rotation.set(0, 0, 0);
        boss.visible = true;
    }

    let lastBulletSpawnTime = 0;
    let lastPatternChangeTime = 0;
    let currentBulletPattern = 'randomSpread';
    let spiralAngle = 0;
    let wallDirection = 1;

    cameraShakeDuration = 0;
    camera.position.z = 10;
    originalCameraPos.set(camera.position.x, camera.position.y, camera.position.z);

    // Reset mouse position for mouse controls
    if (controlScheme === 'mouse') {
        mousePosition.set(0, 0); // Center or last known position? Start at 0,0 NDC
    }
     // Reset WASD keys state
    Object.keys(keys).forEach(key => keys[key] = false);


    audioPlayer.currentTime = 0;
    audioPlayer.play().then(() => {
        console.log("Audio playback started.");
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = requestAnimationFrame(gameLoop);
    }).catch(e => {
        console.error("Error playing audio:", e);
        alert(`Could not start audio playback: ${e.message}. Please try again.`);
        stopGame("Audio Playback Error");
    });
}

function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = gameRunning;
    gameRunning = false; // Set gameRunning false *before* potential recursion in overlays etc.
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    if (audioPlayer && !audioPlayer.paused) {
        audioPlayer.pause();
    }

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';

    if (overlayMessage) {
        if (wasRunning && startTime) {
            const finalTime = ((performance.now() - startTime) / 1000).toFixed(2);
            overlayMessage.textContent = `${reason}! You survived for ${finalTime} seconds. Upload new audio or try again!`;
        } else {
             // Default message if game didn't really start or stopped instantly
            overlayMessage.textContent = `${reason}. Upload audio, choose controls, and click Start.`;
        }
    }

    // Enable control scheme selection when game stops
    controlSchemeRadios.forEach(radio => radio.disabled = false);

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    if (playerHealthDisplay) playerHealthDisplay.textContent = MAX_HEALTH.toString();
}

function getAudioIntensity() {
    if (!analyser || !dataArray || !gameRunning) return { average: 0, bass: 0, treble: 0, overallIntensity: 0 };

    analyser.getByteFrequencyData(dataArray);

    const bufferLength = analyser.frequencyBinCount;
    const bassEndHz = 250;
    const trebleStartHz = 4000;
    const binWidth = (audioContext?.sampleRate || 44100) / analyser.fftSize;

    const bassEndIndex = Math.min(bufferLength - 1, Math.max(1, Math.floor(bassEndHz / binWidth)));
    const trebleStartIndex = Math.min(bufferLength - 1, Math.floor(trebleStartHz / binWidth));

    let bassSum = 0;
    for (let i = 0; i < bassEndIndex; i++) {
        bassSum += dataArray[i];
    }
    const bassAverage = bassEndIndex > 0 ? bassSum / bassEndIndex : 0;

    let trebleSum = 0;
    const trebleBinCount = bufferLength - trebleStartIndex;
    for (let i = trebleStartIndex; i < bufferLength; i++) {
        trebleSum += dataArray[i];
    }
    const trebleAverage = trebleBinCount > 0 ? trebleSum / trebleBinCount : 0;

    let overallSum = 0;
    for (let i = 0; i < bufferLength; i++) {
        overallSum += dataArray[i];
    }
    const overallAverage = bufferLength > 0 ? overallSum / bufferLength : 0;

    const NORM_BASS = 180;
    const NORM_TREBLE = 150;
    const NORM_OVERALL = 140;

    const normalizedBass = Math.min(1, Math.max(0, bassAverage / NORM_BASS));
    const normalizedTreble = Math.min(1, Math.max(0, trebleAverage / NORM_TREBLE));
    const normalizedOverall = Math.min(1, Math.max(0, overallAverage / NORM_OVERALL));

    const overallIntensity = Math.min(1, Math.max(0,
        normalizedBass * 0.5 +
        normalizedTreble * 0.1 +
        normalizedOverall * 0.4
    ));

    return {
        average: normalizedOverall,
        bass: normalizedBass,
        treble: normalizedTreble,
        overallIntensity: overallIntensity
    };
}

let lastFrameTime = 0;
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

    updatePlayer(deltaTime);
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

    const baseSpeed = 8;
    const playerRadius = PLAYER_RADIUS; // NEW: Use constant

    // Calculate boundaries based on current camera view
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const minX = -frustumWidth / 2 + playerRadius;
    const maxX = frustumWidth / 2 - playerRadius;
    const minY = camera.bottom + playerRadius;
    const maxY = camera.top - playerRadius;

    if (controlScheme === 'wasd') {
        let dx = 0;
        let dy = 0;
        if (keys['arrowleft'] || keys['a']) dx -= 1;
        if (keys['arrowright'] || keys['d']) dx += 1;
        if (keys['arrowup'] || keys['w']) dy += 1;
        if (keys['arrowdown'] || keys['s']) dy -= 1;

        const moveVector = new THREE.Vector2(dx, dy);
        if (moveVector.length() > 0) {
            moveVector.normalize();
        }

        player.position.x += moveVector.x * baseSpeed * deltaTime;
        player.position.y += moveVector.y * baseSpeed * deltaTime;

    } else if (controlScheme === 'mouse') {
        // Convert mouse NDC (-1 to +1) to world coordinates
        const targetPos = new THREE.Vector3(mousePosition.x, mousePosition.y, 0);
        targetPos.unproject(camera); // Convert NDC to world space

        // Simple direct follow (could use lerp for smoother movement)
        // player.position.x = targetPos.x;
        // player.position.y = targetPos.y;

        // Smoother follow using lerp
        const lerpFactor = Math.min(1, deltaTime * 15); // Adjust 15 for faster/slower follow
        player.position.lerp(new THREE.Vector3(targetPos.x, targetPos.y, player.position.z), lerpFactor);

    }

    // Clamp player position regardless of control scheme
    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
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

    const playerRadius = PLAYER_RADIUS; // NEW: Use constant
    const playerCenter = player.position;

    // Bullet collision check
    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        // Ensure bullet radius exists, default if not (shouldn't happen ideally)
        const bulletRadius = (bullet.userData && typeof bullet.userData.radius === 'number') ? bullet.userData.radius : 0.1;
        const bulletCenter = bullet.position;

        const distanceSq = playerCenter.distanceToSquared(bulletCenter);
        const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);

        if (distanceSq <= radiiSumSq) {
            const damage = (bullet.userData && typeof bullet.userData.damage === 'number') ? bullet.userData.damage : 5;
            applyDamage(damage, 'bullet');

            // Remove bullet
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

    // Boss collision check
    if (boss.geometry && !boss.geometry.boundingSphere) { // Check if geometry exists before computing sphere
        boss.geometry.computeBoundingSphere();
    }
    if (boss.geometry && boss.geometry.boundingSphere) { // Proceed only if bounding sphere is available
        const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x; // Use current scale
        const bossCenter = boss.position;

        const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
        const bossCollisionRadius = bossRadius * 0.8; // Make collision zone slightly smaller than visual
        const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

        if (playerBossDistanceSq <= playerBossRadiiSumSq) {
            const bossDamageCooldown = 250; // ms
            const now = performance.now();
            // Initialize lastBossDamageTime if it doesn't exist
            if (!player.userData) player.userData = {};
            if (!player.userData.lastBossDamageTime || (now - player.userData.lastBossDamageTime > bossDamageCooldown)) {
                const bass = getAudioIntensity().bass; // Get current bass level
                const bossDamage = 10 + Math.floor(bass * 15);
                applyDamage(bossDamage, 'boss');
                player.userData.lastBossDamageTime = now;

                if (playerHealth <= 0) {
                     console.log("Player health reached zero from boss collision.");
                     return; // Exit early
                }
            }
        }
    } else {
        console.warn("Boss geometry or bounding sphere not available for collision check.");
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