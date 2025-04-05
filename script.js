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

let scene, camera, renderer;
let player, boss;
let bullets = [];
let audioContext, analyser, source, dataArray;
let gameRunning = false;
let startTime;
let animationFrameId;
let playerHealth = 100; 
const MAX_HEALTH = 100;

const keys = {};

const PLAYER_COLOR_NORMAL = 0x00ff00;
const PLAYER_COLOR_HIT = 0xffffff;
const PLAYER_HIT_DURATION = 150; 

const BOSS_COLOR_BASE = new THREE.Color(0xff0000); 
const BOSS_PULSATE_SPEED = 2;

const BULLET_COLOR_LOW = new THREE.Color(0xffa500); 
const BULLET_COLOR_HIGH = new THREE.Color(0xff4500); 

function init() {
    scene = new THREE.Scene();

    const frustumSize = 12; 
    camera = new THREE.OrthographicCamera(
        frustumSize / -2, 
        frustumSize / 2,
        frustumSize / 2,
        frustumSize / -2,
        0.1, 
        1000
    );
    camera.position.z = 10; 

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); 
    renderer.setClearColor(0x000000, 0); 

    const playerShape = new THREE.Shape();
    playerShape.moveTo(0, 0.3);
    playerShape.lineTo(-0.25, -0.2);
    playerShape.lineTo(0.25, -0.2);
    playerShape.closePath();
    const playerGeometry = new THREE.ShapeGeometry(playerShape);
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.position.y = -frustumSize / 2 + 1; 
    scene.add(player);

    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1); 
    const bossMaterial = new THREE.MeshBasicMaterial({ color: BOSS_COLOR_BASE, wireframe: true });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.position.y = frustumSize / 2 - 1.5; 
    scene.add(boss);

    window.addEventListener('resize', onWindowResize, false);

    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
    document.addEventListener('keydown', (event) => { keys[event.key.toLowerCase()] = true; });
    document.addEventListener('keyup', (event) => { keys[event.key.toLowerCase()] = false; });
}

function onWindowResize() {
    if (!gameContainer || gameContainer.offsetWidth === 0) return;

    const containerWidth = gameContainer.clientWidth;
    const containerHeight = gameContainer.clientHeight;
    renderer.setSize(containerWidth, containerHeight);

    const aspect = containerWidth / containerHeight;
    const frustumSize = 12;
    camera.left = frustumSize * aspect / -2;
    camera.right = frustumSize * aspect / 2;
    camera.top = frustumSize / 2;
    camera.bottom = frustumSize / -2;
    camera.updateProjectionMatrix();

    if (player && !gameRunning) player.position.y = camera.bottom + 1;
    if (boss && !gameRunning) boss.position.y = camera.top - 1.5;
}

function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        loadingMessage.style.display = 'block';
        startButton.disabled = true;
        audioUpload.disabled = true; 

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
            if(audioContext){
                startButton.disabled = false;
                console.log("Audio loaded and context ready:", file.name);
            } else {
                alert("Failed to initialize audio context for this file.");
                startButton.disabled = true; 
            }
            loadingMessage.style.display = 'none';
            audioUpload.disabled = false; 
        };
        audioPlayer.onerror = (e) => {
            console.error("Audio loading error:", e);
            alert("Error loading audio file. It might be corrupted or an unsupported format.");
            loadingMessage.style.display = 'none';
            startButton.disabled = true;
            audioUpload.disabled = false; 
            audioUpload.value = null;
            if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                URL.revokeObjectURL(audioPlayer.src);
                audioPlayer.src = ''; 
            }
        }
    } else {
        startButton.disabled = true; 
    }
}

function setupAudioContext() {
    if (audioContext && audioContext.state === 'running') {
        console.log("AudioContext already exists and is running.");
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
            console.log("AudioContext reconnected.");
            return; 
        } catch (e) {
            console.error("Error reconnecting existing AudioContext:", e);
        }
    }

    if (audioContext) {
        audioContext.close().catch(e => console.error("Error closing previous AudioContext:", e));
    }

    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        source = audioContext.createMediaElementSource(audioPlayer);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 512; 
        analyser.smoothingTimeConstant = 0.7; 
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        source.connect(analyser);
        analyser.connect(audioContext.destination);
        console.log("AudioContext setup complete.");
    } catch (e) {
        console.error("Error setting up AudioContext:", e);
        alert("Could not initialize audio processing. Your browser might not support the Web Audio API or there was an issue with the audio source.");
        audioContext = null; 
        startButton.disabled = true;
    }
}

function startGame() {
    if (!audioContext || !source || audioPlayer.readyState < 2) { 
        console.error("Audio not ready or context failed.");
        alert("Audio is not ready or the audio context failed. Please wait for loading to complete or try uploading again.");
        return;
    }
    if (audioContext.state === 'suspended') {
        audioContext.resume().catch(e => {
            console.error("Error resuming AudioContext:", e);
            alert("Could not resume audio playback. Please try again.");
            return; 
        });
    }

    console.log("Starting game...");
    overlay.style.display = 'none'; 
    gameContainer.style.display = 'block'; 
    onWindowResize(); 

    gameRunning = true;
    startTime = Date.now();
    playerHealth = MAX_HEALTH; 
    playerHealthDisplay.textContent = playerHealth; 
    bullets.forEach(bullet => { 
        scene.remove(bullet);
        if(bullet.geometry) bullet.geometry.dispose();
        if(bullet.material) bullet.material.dispose();
    });
    bullets = []; 

    player.position.set(0, camera.bottom + 1, 0); 
    player.rotation.z = 0; 
    player.material.color.set(PLAYER_COLOR_NORMAL); 
    player.visible = true; 

    boss.position.set(0, camera.top - 1.5, 0); 
    boss.scale.set(1, 1, 1);
    boss.rotation.set(0,0,0);
    boss.visible = true;

    lastBulletSpawnTime = 0;
    lastPatternChangeTime = 0;
    currentBulletPattern = 'randomSpread'; 
    spiralAngle = 0;
    wallDirection = 1;

    audioPlayer.currentTime = 0; 
    audioPlayer.play().then(() => {
        console.log("Audio playback started.");
        if (animationFrameId) cancelAnimationFrame(animationFrameId); 
        gameLoop(); 
    }).catch(e => {
        console.error("Error playing audio:", e);
        alert(`Could not start audio playback: ${e.message}. Please try again.`);
        stopGame("Audio Playback Error"); 
    });
}

function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = gameRunning; 
    gameRunning = false;
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    animationFrameId = null; 

    if (audioPlayer && !audioPlayer.paused) {
        audioPlayer.pause();
    }

    overlay.style.display = 'flex'; 
    overlay.style.flexDirection = 'column'; 
    overlay.style.justifyContent = 'center';
    overlay.style.alignItems = 'center';
    gameContainer.style.display = 'none'; 

    if (wasRunning && startTime) { 
        const finalTime = ((Date.now() - startTime) / 1000).toFixed(2);
        const gameOverMessage = overlay.querySelector('p'); 
        if (gameOverMessage) {
            gameOverMessage.textContent = `${reason}! You survived for ${finalTime} seconds. Upload new audio or try again!`;
        }
    } else {
        const gameOverMessage = overlay.querySelector('p');
        if (gameOverMessage) {
            gameOverMessage.textContent = `${reason}. Please upload audio and click Start.`;
        }
    }

    timeSurvivedDisplay.textContent = '0.00';
    intensityDisplay.textContent = '0.00';
    playerHealthDisplay.textContent = MAX_HEALTH; 
}

function getAudioIntensity() {
    if (!analyser || !dataArray) return { average: 0, bass: 0, treble: 0, overallIntensity: 0 };

    analyser.getByteFrequencyData(dataArray);

    const bufferLength = analyser.frequencyBinCount;
    const bassEndIndex = Math.floor(bufferLength * 0.15); 
    const trebleStartIndex = Math.floor(bufferLength * 0.6); 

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

    const normalizedBass = Math.min(1, bassAverage / NORM_BASS);
    const normalizedTreble = Math.min(1, trebleAverage / NORM_TREBLE);
    const normalizedOverall = Math.min(1, overallAverage / NORM_OVERALL);

    const overallIntensity = Math.min(1, (normalizedBass * 0.5 + normalizedTreble * 0.1 + normalizedOverall * 0.4));

    return {
        average: normalizedOverall,
        bass: normalizedBass,
        treble: normalizedTreble,
        overallIntensity: overallIntensity 
    };
}

function gameLoop() {
    if (!gameRunning) return; 

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = Date.now();
    const elapsedTime = startTime ? (currentTime - startTime) / 1000 : 0;
    timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);

    const audioData = getAudioIntensity();
    const intensity = audioData.overallIntensity;
    intensityDisplay.textContent = intensity.toFixed(2);

    updatePlayer(); 
    updateBoss(audioData, elapsedTime); 
    updateBullets(audioData, elapsedTime); 
    checkCollisions(); 
    updateEnvironment(audioData); 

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

function updatePlayer() {
    const speed = 0.15; 
    const playerSize = 0.3; 

    const minX = camera.left + playerSize;
    const maxX = camera.right - playerSize;
    const minY = camera.bottom + playerSize;
    const maxY = camera.top - playerSize;

    let dx = 0;
    let dy = 0;
    if (keys['arrowleft'] || keys['a']) dx -= speed;
    if (keys['arrowright'] || keys['d']) dx += speed;
    if (keys['arrowup'] || keys['w']) dy += speed;
    if (keys['arrowdown'] || keys['s']) dy -= speed;

    player.position.x += dx;
    player.position.y += dy;

    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
}

function updateBoss(audioData, elapsedTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;

    const swayRange = camera.right * (0.4 + audioData.average * 0.4); 
    boss.position.x = Math.sin(elapsedTime * (0.4 + intensity * 1.0)) * swayRange; 

    const baseScale = 0.9; 
    const pulseAmount = bass * 0.6; 
    const scale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + bass)) * 0.5); 
    boss.scale.set(scale, scale, scale);

    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(audioData.treble * 0.1, 0, intensity * 0.2); 
    boss.material.color.lerp(targetColor, 0.1); 

    boss.rotation.x += 0.005 + intensity * 0.015;
    boss.rotation.y += 0.008 + intensity * 0.020;
}

let lastBulletSpawnTime = 0;
let lastPatternChangeTime = 0;
let currentBulletPattern = 'randomSpread'; 
const patternDuration = 8; 
let spiralAngle = 0; 
let wallDirection = 1; 

function spawnBullet(audioData, spawnConfig) {
    const intensity = audioData.overallIntensity;

    const bulletSize = 0.1 + intensity * 0.15;
    const bulletColor = BULLET_COLOR_LOW.clone().lerp(BULLET_COLOR_HIGH, intensity); 

    const bulletGeometry = new THREE.SphereGeometry(bulletSize, 6, 6); 
    const bulletMaterial = new THREE.MeshBasicMaterial({ color: bulletColor });
    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

    bullet.position.copy(boss.position);
    const scaledOffsetY = (spawnConfig.offsetY || (-boss.geometry.parameters.radius * 0.9)) * boss.scale.y; 
    bullet.position.x += (spawnConfig.offsetX || 0) * boss.scale.x; 
    bullet.position.y += scaledOffsetY;

    let direction;
    if (spawnConfig.targetPlayer && player) { 
        direction = new THREE.Vector3().subVectors(player.position, bullet.position);
        const inaccuracy = intensity * (Math.PI / 8) * (Math.random() - 0.5);
        direction.applyAxisAngle(new THREE.Vector3(0,0,1), inaccuracy);
        direction.normalize();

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

    const baseSpeed = 0.06; 
    const speedVariation = intensity * 0.12; 
    const finalSpeed = baseSpeed + speedVariation + (spawnConfig.speedBonus || 0);

    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        damage: 5 + Math.floor(intensity * 5) 
    };

    bullets.push(bullet);
    scene.add(bullet);
}

function updateBullets(audioData, elapsedTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const timeSinceLastSpawn = elapsedTime - (lastBulletSpawnTime || 0) ; 

    if (elapsedTime - (lastPatternChangeTime || 0) > patternDuration) {
        const patterns = ['randomSpread', 'targetedStream', 'spiralOut', 'wallSweep', 'bassPulse']; 
        let nextPattern;
        if (intensity > 0.75 && Math.random() > 0.3) {
            const hardPatterns = ['spiralOut', 'wallSweep', 'targetedStream'];
            nextPattern = hardPatterns[Math.floor(Math.random() * hardPatterns.length)];
        } else if (bass > 0.8 && Math.random() > 0.5) {
            nextPattern = 'bassPulse';
        }
        else {
            const easyPatterns = ['randomSpread', 'targetedStream'];
            nextPattern = easyPatterns[Math.floor(Math.random() * easyPatterns.length)];
        }
        if(nextPattern !== currentBulletPattern){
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
    if (timeSinceLastSpawn > dynamicSpawnInterval) {
        shouldSpawn = true;
    }
    if (currentBulletPattern === 'bassPulse' && bass > 0.8 && Math.random() > 0.5) { 
        shouldSpawn = true;
    }

    const MAX_BULLETS = 400; 
    if (shouldSpawn && bullets.length < MAX_BULLETS) {
        executeBulletPattern(currentBulletPattern, audioData, elapsedTime);
        lastBulletSpawnTime = elapsedTime;
    }

    const removalMargin = 2; 
    const removeX = camera.right + removalMargin;
    const removeY = camera.top + removalMargin;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        bullet.position.add(bullet.userData.velocity);

        if (Math.abs(bullet.position.x) > removeX || Math.abs(bullet.position.y) > removeY) {
            scene.remove(bullet);
            if(bullet.geometry) bullet.geometry.dispose();
            if(bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);
        }
    }
}

function executeBulletPattern(patternName, audioData, elapsedTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    let bulletsToSpawn = 1;

    switch (patternName) {
        case 'randomSpread':
            bulletsToSpawn = Math.floor(1 + intensity * 6);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, { targetPlayer: false, direction: new THREE.Vector3(0,-1,0), spread: Math.PI / 1.5 });
            }
            break;

        case 'targetedStream':
            bulletsToSpawn = Math.floor(1 + intensity * 3); 
            const streamSpread = Math.PI / (10 + (1-intensity)*10) ; 
            for(let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, { targetPlayer: true, spread: streamSpread, speedBonus: 0.01 + intensity * 0.03 }); 
            }
            break;

        case 'spiralOut':
            const spiralSpeed = 0.15 + intensity * 0.3; 
            bulletsToSpawn = 2 + Math.floor(intensity * 3); 
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, { direction: direction, speedBonus: -0.01, offsetY: 0, offsetX: 0 });
            }
            spiralAngle += spiralSpeed;
            if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2; 
            break;

        case 'wallSweep':
            bulletsToSpawn = 6 + Math.floor(intensity * 12);
            const wallWidth = camera.right * 1.8; 
            for(let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn === 1) ? 0.5 : i / (bulletsToSpawn - 1); 
                const offsetX = -wallWidth/2 + fraction * wallWidth;
                const direction = new THREE.Vector3(wallDirection * 0.1, -1, 0).normalize();
                spawnBullet(audioData, { offsetX: offsetX, offsetY: -0.5, direction: direction, speedBonus: -0.02}); 
            }
            if(Math.random() < 0.02) { 
                wallDirection *= -1;
            }
            break;

        case 'bassPulse':
            bulletsToSpawn = 5 + Math.floor(bass * 10); 
            const pulseSpeed = 0.02 + bass * 0.05; 
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = (i / bulletsToSpawn) * Math.PI * 2;
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, { direction: direction, speedBonus: pulseSpeed, offsetY: 0, offsetX: 0 }); 
            }
            shakeCamera(bass * 0.15, 150); 
            break;

        default: 
            bulletsToSpawn = Math.floor(1 + intensity * 6);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, { targetPlayer: false, direction: new THREE.Vector3(0,-1,0), spread: Math.PI / 1.5 });
            }
            break;
    }
}

function checkCollisions() {
    if (!player || playerHealth <= 0) return; 

    const playerBox = new THREE.Box3().setFromObject(player);

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet) continue; 

        const bulletBox = new THREE.Box3().setFromObject(bullet);

        if (playerBox.intersectsBox(bulletBox)) {
            const damage = bullet.userData.damage || 5; 
            playerHealth -= damage;
            playerHealth = Math.max(0, playerHealth); 
            playerHealthDisplay.textContent = playerHealth; 

            console.log(`Hit! Damage: ${damage}, Health Left: ${playerHealth}`);

            player.material.color.set(PLAYER_COLOR_HIT); 
            setTimeout(() => {
                if (gameRunning && player.material && playerHealth > 0) {
                    player.material.color.set(PLAYER_COLOR_NORMAL); 
                }
            }, PLAYER_HIT_DURATION);

            shakeCamera(0.1, 120); 

            scene.remove(bullet);
            if(bullet.geometry) bullet.geometry.dispose();
            if(bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);

            if (playerHealth <= 0) {
                console.log("Player health reached zero.");
                return; 
            }
        }
    }
}

let cameraShakeIntensity = 0;
let cameraShakeDuration = 0;
let cameraShakeStartTime = 0;
const originalCameraPos = new THREE.Vector3(); 

function shakeCamera(intensity, duration) {
    cameraShakeIntensity = intensity;
    cameraShakeDuration = duration;
    cameraShakeStartTime = performance.now();
    originalCameraPos.copy(camera.position);
}

function updateEnvironment(audioData) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const time = performance.now();

    const baseHue = 0.6; 
    const hueShift = intensity * 0.3; 
    const baseLightness = 0.03; 
    const pulseLightness = bass * 0.15; 
    const pulseCycle = Math.sin(time * 0.005 * (1 + bass * 2)); 
    const currentLightness = baseLightness + pulseLightness * (0.5 + pulseCycle * 0.5); 

    const bgColor = new THREE.Color().setHSL(baseHue + hueShift, 0.7, currentLightness); 
    gameContainer.style.backgroundColor = bgColor.getStyle();

    if (cameraShakeDuration > 0) {
        const elapsed = time - cameraShakeStartTime;
        if (elapsed < cameraShakeDuration) {
            const remainingRatio = 1 - (elapsed / cameraShakeDuration);
            const currentShakeIntensity = cameraShakeIntensity * remainingRatio;
            camera.position.x = originalCameraPos.x + (Math.random() - 0.5) * currentShakeIntensity * 2; 
            camera.position.y = originalCameraPos.y + (Math.random() - 0.5) * currentShakeIntensity * 2;

        } else {
            cameraShakeDuration = 0; 
            camera.position.copy(originalCameraPos); 
        }
    } else {
    }
}

init();