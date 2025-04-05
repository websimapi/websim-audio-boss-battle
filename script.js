// --- Imports ---
import * as THREE from 'three';

// --- Game Setup ---
const canvas = document.getElementById('game-canvas');
const audioUpload = document.getElementById('audio-upload');
const startButton = document.getElementById('start-button');
const replayButton = document.getElementById('replay-button');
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
let lastFrameTime = 0;
let animationFrameId;
let playerHealth = 100;
const MAX_HEALTH = 100;
let controlScheme = 'wasd';
let mousePosition = new THREE.Vector2();
let mouseTargetWorldPosition = new THREE.Vector3();
let ambientLight, bossLight;
let gameState = 'menu';
let keys = {};

// --- Game State Variables (reset in resetGameState) ---
let lastBulletSpawnTime = 0;
let lastPatternChangeTime = 0;
let currentBulletPattern = 'randomSpread';
let spiralAngle = 0;
let wallDirection = 1;
let cameraShakeIntensity = 0;
let cameraShakeDuration = 0;
let cameraShakeStartTime = 0;
const originalCameraPos = new THREE.Vector3();
let lastRegenTime = 0;
let difficultyFactor = 0;
let gameElapsedTime = 0;

// --- Replay Data ---
let replayData = [];
let replayEvents = [];
let replayAnimationId = null;
let activeReplayBullets = [];
let replayStartTime = 0;
let replayCurrentFrameIndex = 0;
let replayBulletSpawnIndex = 0;
let replayDamageEventIndex = 0;
let lastReplayFrameTime = 0;

// --- Constants ---
const PLAYER_RADIUS = 0.15;
const PLAYER_COLOR_NORMAL = 0x00ff00;
const PLAYER_COLOR_HIT = 0xffffff;
const PLAYER_HIT_DURATION = 150;

const BOSS_COLOR_BASE = new THREE.Color(0xff0000);
const BOSS_PULSATE_SPEED = 2;

const BULLET_COLOR_LOW = new THREE.Color(0xffa500);
const BULLET_COLOR_HIGH = new THREE.Color(0xff4500);

const PLAYER_REGEN_RATE = 1;
const PLAYER_REGEN_INTERVAL = 5000;

const MAX_DIFFICULTY_TIME = 240;
const DIFFICULTY_POWER_SCALE = 1.2;

const bulletVertexShader = `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const bulletFragmentShader = `
uniform vec3 u_color;
uniform float u_time;
uniform float u_intensity;

varying vec2 vUv;

void main() {
    float dist = distance(vUv, vec2(0.5));

    float edgeFactor = 1.0 - smoothstep(0.45, 0.5, dist);
    if (edgeFactor < 0.01) discard;

    float pulseSpeed = 5.0 + u_intensity * 10.0;
    float pulse = pow(1.0 - dist, 2.0) * (0.1 + u_intensity * 0.2) * (0.5 + sin(u_time * pulseSpeed) * 0.5);

    vec3 finalColor = u_color;
    finalColor += vec3(pulse * 1.5);

    float opacity = edgeFactor * (0.7 + u_intensity * 0.3);
    gl_FragColor = vec4(finalColor, opacity);
}
`;

// --- Player Setup ---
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
    originalCameraPos.copy(camera.position);

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setSize(gameContainer.clientWidth, gameContainer.clientHeight);

    ambientLight = new THREE.AmbientLight(0x404060, 1);
    scene.add(ambientLight);

    bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5);
    scene.add(bossLight);

    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16);
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    scene.add(player);

    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1);
    const bossMaterial = new THREE.MeshStandardMaterial({
        color: BOSS_COLOR_BASE,
        wireframe: false,
        metalness: 0.3,
        roughness: 0.6,
        emissive: BOSS_COLOR_BASE,
        emissiveIntensity: 0.2
    });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    scene.add(boss);

    window.addEventListener('resize', onWindowResize, false);
    onWindowResize();

    mouseTargetWorldPosition.set(0, camera.bottom + PLAYER_RADIUS + 0.5, 0);

    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
    replayButton.addEventListener('click', startReplay);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    gameContainer.addEventListener('mousemove', handleMouseMove, false);
    gameContainer.addEventListener('mouseleave', handleMouseLeave, false);

    controlSchemeRadios.forEach(radio => {
        radio.addEventListener('change', (event) => {
            controlScheme = event.target.value;
            console.log("Control Scheme changed to:", controlScheme);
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
    if (gameState === 'playing' && controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
    if (gameState === 'playing' && controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
    if (gameState === 'playing' && controlScheme === 'mouse') {
        const rect = gameContainer.getBoundingClientRect();
        const mousePositionX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const mousePositionY = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        mousePosition.x = mousePositionX;
        mousePosition.y = mousePositionY;

        const targetPosNDC = new THREE.Vector3(mousePosition.x, mousePosition.y, 0.5);
        targetPosNDC.unproject(camera);

        const aspect = renderer.domElement.width / renderer.domElement.height;
        const frustumHeight = camera.top - camera.bottom;
        const frustumWidth = frustumHeight * aspect;
        const minX = -frustumWidth / 2 + PLAYER_RADIUS;
        const maxX = frustumWidth / 2 - PLAYER_RADIUS;
        const minY = camera.bottom + PLAYER_RADIUS;
        const maxY = camera.top - PLAYER_RADIUS;

        mouseTargetWorldPosition.x = Math.max(minX, Math.min(maxX, targetPosNDC.x));
        mouseTargetWorldPosition.y = Math.max(minY, Math.min(maxY, targetPosNDC.y));
        mouseTargetWorldPosition.z = player.position.z;
    }
}

function handleMouseLeave() {
    // No longer reset the target position. The player will continue towards
    // the last known valid mouseTargetWorldPosition (which is clamped to the edge).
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

    if (player) player.position.y = camera.bottom + PLAYER_RADIUS + 0.5;
    if (boss) boss.position.y = camera.top - 1.5;
    originalCameraPos.set(camera.position.x, camera.position.y, camera.position.z);
}

function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        if (loadingMessage) loadingMessage.style.display = 'block';
        startButton.disabled = true;
        replayButton.style.display = 'none';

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

function resetGameState() {
    console.log("Resetting game state...");

    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
    if (replayAnimationId) {
        cancelAnimationFrame(replayAnimationId);
        replayAnimationId = null;
    }

    gameState = 'menu';
    playerHealth = MAX_HEALTH;
    startTime = 0;
    lastRegenTime = 0;
    difficultyFactor = 0;

    bullets.forEach(bullet => {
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
    });
    bullets = [];

    if (player) {
        player.position.set(0, camera.bottom + PLAYER_RADIUS + 0.5, 0);
        player.rotation.set(0, 0, 0);
        player.material.color.set(PLAYER_COLOR_NORMAL);
        player.visible = true;
        player.userData = {};
        mouseTargetWorldPosition.copy(player.position);
    }

    if (boss) {
        boss.position.set(0, camera.top - 1.5, 0);
        boss.scale.set(1, 1, 1);
        boss.rotation.set(0, 0, 0);
        boss.visible = true;
        boss.material.color.set(BOSS_COLOR_BASE);
        boss.material.emissive.set(BOSS_COLOR_BASE);
        boss.material.emissiveIntensity = 0.2;
    }

    if (bossLight) {
        bossLight.intensity = 0;
        if (boss) bossLight.position.copy(boss.position).setZ(2);
    }

    lastBulletSpawnTime = 0;
    lastPatternChangeTime = 0;
    currentBulletPattern = 'randomSpread';
    spiralAngle = 0;
    wallDirection = Math.random() > 0.5 ? 1 : -1;

    cameraShakeDuration = 0;
    cameraShakeIntensity = 0;
    cameraShakeStartTime = 0;
    camera.position.copy(originalCameraPos);

    Object.keys(keys).forEach(key => keys[key] = false);
    mousePosition.set(0, 0);

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    if (playerHealthDisplay) playerHealthDisplay.textContent = MAX_HEALTH.toString();
    updateHealthVisuals();

    if (audioPlayer) {
        if (!audioPlayer.paused) audioPlayer.pause();
        audioPlayer.currentTime = 0;
    }

    replayData = [];
    replayEvents = [];
    replayStartTime = 0;
    replayCurrentFrameIndex = 0;
    replayBulletSpawnIndex = 0;
    replayDamageEventIndex = 0;
    lastReplayFrameTime = 0;

    activeReplayBullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) bullet.material.dispose();
    });
    activeReplayBullets = [];
}

function startGame() {
    if (!audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA) {
        console.error("Audio not ready.");
        if (overlayMessage) overlayMessage.textContent = "Audio not loaded. Please upload a file.";
        return;
    }
    if (!audioContext || !source || !analyser) {
        console.error("Audio context not ready, attempting setup...");
        setupAudioContext();
        if (!audioContext) {
            if (overlayMessage) overlayMessage.textContent = "Audio context failed. Try reloading or a different file.";
            return;
        }
        console.log("Audio context initialized, try starting again.");
        if (overlayMessage) overlayMessage.textContent = "Audio ready, press Start again.";
        startButton.disabled = false;
        return;
    }

    if (audioContext.state === 'suspended') {
        audioContext.resume().catch(e => {
            console.error("Error resuming AudioContext:", e);
            alert("Could not resume audio playback. Browser interaction might be required.");
            return;
        });
    }

    console.log("Starting game with control scheme:", controlScheme);
    overlay.style.display = 'none';
    gameContainer.style.display = 'block';
    onWindowResize();

    resetGameState();

    gameState = 'playing';
    startTime = performance.now();
    lastRegenTime = startTime;

    controlSchemeRadios.forEach(radio => radio.disabled = true);

    audioPlayer.play().then(() => {
        console.log("Audio playback started.");
        lastFrameTime = performance.now();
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
    const wasPlaying = gameState === 'playing';
    if (!wasPlaying && gameState !== 'replaying') {
        console.log("stopGame called but game not playing.");
        return;
    }

    gameState = 'gameOver';

    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
    if (replayAnimationId) {
        cancelAnimationFrame(replayAnimationId);
        replayAnimationId = null;
    }

    if (audioPlayer && !audioPlayer.paused) {
        audioPlayer.pause();
    }

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';

    if (overlayMessage) {
        if (wasPlaying && startTime) {
            const finalTime = ((performance.now() - startTime) / 1000).toFixed(2);
            overlayMessage.textContent = `${reason}! You survived for ${finalTime} seconds. Watch replay or try again!`;
            replayButton.style.display = (replayData.length > 0 || replayEvents.length > 0) ? 'inline-block' : 'none';
            startButton.textContent = "Try Again";
        } else {
            overlayMessage.textContent = `${reason}. Upload audio, choose controls, and click Start.`;
            replayButton.style.display = 'none';
            startButton.textContent = "Start Game";
        }
    }

    controlSchemeRadios.forEach(radio => radio.disabled = false);
    startButton.disabled = false;

    bullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) bullet.material.dispose();
    });
    bullets = [];

    activeReplayBullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) bullet.material.dispose();
    });
    activeReplayBullets = [];
}

function startReplay() {
    resetGameState();
    gameState = 'replaying';

    replayStartTime = performance.now();
    lastReplayFrameTime = replayStartTime;

    if (replayAnimationId) cancelAnimationFrame(replayAnimationId);
    replayAnimationId = requestAnimationFrame(replayLoop);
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

function gameLoop(timestamp) {
    if (gameState !== 'playing') {
        console.log("gameLoop called but not in 'playing' state.");
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
        return;
    }

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = performance.now();
    const deltaTime = lastFrameTime > 0 ? (currentTime - lastFrameTime) / 1000 : 0;
    lastFrameTime = currentTime;

    gameElapsedTime = startTime ? (currentTime - startTime) / 1000 : 0;

    difficultyFactor = Math.min(1.0, Math.pow(gameElapsedTime / MAX_DIFFICULTY_TIME, DIFFICULTY_POWER_SCALE));
    difficultyFactor = Math.max(0, Math.min(1, difficultyFactor));

    const audioData = getAudioIntensity();
    const intensity = audioData.overallIntensity;
    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = gameElapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = intensity.toFixed(2);

    updatePlayer(deltaTime);
    updateBoss(audioData, gameElapsedTime, deltaTime);
    updateBullets(audioData, gameElapsedTime, deltaTime, difficultyFactor);
    checkCollisions();
    updateEnvironment(audioData, gameElapsedTime, deltaTime);
    handleRegeneration(currentTime);
    updateHealthVisuals();

    applyCameraShake(currentTime);

    renderer.render(scene, camera);

    if (playerHealth <= 0) {
        stopGame("Player defeated");
        return;
    }

    if (audioPlayer.ended) {
        stopGame("Song Finished");
        return;
    }

    recordReplayFrame(gameElapsedTime, audioData);
}

function recordReplayFrame(elapsedTime, audioData) {
    replayData.push({
        time: elapsedTime,
        playerPos: player.position.clone(),
        bossPos: boss.position.clone(),
        bossScale: boss.scale.clone(),
        bossRot: boss.rotation.clone(),
        camPos: camera.position.clone(),
        audioData: { ...audioData },
        health: playerHealth
    });
}

function recordReplayEvent(type, data) {
    if (gameState !== 'playing') return;
    const elapsedTime = gameElapsedTime;
    replayEvents.push({
        time: elapsedTime,
        type: type,
        data: data
    });
}

function updatePlayer(deltaTime) {
    if (!player) return;

    const baseSpeed = 7.5;
    const playerRadius = PLAYER_RADIUS;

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
        player.position.lerp(mouseTargetWorldPosition, Math.min(1, deltaTime * 15));
    }

    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
}

function updateBoss(audioData, elapsedTime, deltaTime) {
    if (!boss) return;

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const average = audioData.average;
    const treble = audioData.treble;

    const swaySpeed = 0.4 + intensity * 1.0 + Math.pow(difficultyFactor, 1.5) * 0.4;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const maxSway = (frustumWidth / 2) * (0.35 + average * 0.4);
    boss.position.x = Math.sin(elapsedTime * swaySpeed) * maxSway;
    boss.position.y = camera.top - 1.5;

    const baseScale = 0.9;
    const pulseAmount = bass * 0.6;
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + bass)) * 0.5);
    const currentScale = boss.scale.x;
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, 12 * deltaTime);
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(treble * 0.05, 0, intensity * 0.1);
    boss.material.color.lerp(targetColor, 5 * deltaTime);

    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xff8800), bass);
    boss.material.emissive.lerp(targetEmissiveColor, 10 * deltaTime);
    boss.material.emissiveIntensity = 0.1 + bass * 0.6 + intensity * 0.2;

    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2);
        const targetLightIntensity = (bass * 2.5 + intensity * 1.0) * (1.0 + difficultyFactor * 0.3);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, 10 * deltaTime);
        bossLight.color.lerp(targetEmissiveColor, 5 * deltaTime);
    }

    const rotSpeedFactor = 0.5 + intensity * 1.5 + difficultyFactor * 0.6;
    boss.rotation.x = (boss.rotation.x + (0.005 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
    boss.rotation.y = (boss.rotation.y + (0.008 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
}

function spawnBullet(audioData, spawnConfig, difficultyFactor, elapsedTime) {
    if (!boss || gameState !== 'playing') return;

    // Ensure boss has geometry for position offsets if needed
    if ((spawnConfig.offsetX || spawnConfig.offsetY) && boss.geometry && !boss.geometry.boundingSphere) {
        boss.geometry.computeBoundingSphere();
    }
    if (!boss.geometry || !boss.geometry.boundingSphere) {
        // Fallback or warning if geometry is still missing when offsets are used
        if (spawnConfig.offsetX || spawnConfig.offsetY) {
            console.warn("Boss geometry unavailable for bullet offset calculation.");
        }
    }

    const intensity = audioData.overallIntensity;
    const averageVolume = audioData.average;
    const bass = audioData.bass;
    const treble = audioData.treble;

    const minBulletSizeBase = 0.05;
    const maxBulletSizeBase = 0.30;
    const sizeDifficultyBonus = difficultyFactor * 0.03;
    const minBulletSize = minBulletSizeBase + sizeDifficultyBonus;
    const maxBulletSize = maxBulletSizeBase + sizeDifficultyBonus * 1.5;

    const bulletSize = THREE.MathUtils.lerp(minBulletSize, maxBulletSize,
        averageVolume * 0.6 + intensity * 0.4
    );

    const hue = 0.0 + bass * 0.15 - treble * 0.05;
    const saturation = 0.8 + intensity * 0.2;
    const lightness = 0.5 + averageVolume * 0.2;
    const bulletColor = new THREE.Color().setHSL(hue, saturation, lightness);

    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 16);
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 },
            u_intensity: { value: intensity }
        },
        vertexShader: bulletVertexShader,
        fragmentShader: bulletFragmentShader,
        transparent: true,
        side: THREE.DoubleSide
    });

    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

    // --- Calculate Initial Position with Offset ---
    const initialPosition = boss.position.clone();
    if (spawnConfig.offsetX) initialPosition.x += spawnConfig.offsetX;
    if (spawnConfig.offsetY) initialPosition.y += spawnConfig.offsetY;
    bullet.position.copy(initialPosition);
    // ---

    let direction;
    if (spawnConfig.targetPlayer && player) {
        direction = new THREE.Vector3().subVectors(player.position, bullet.position);
        if (direction.lengthSq() > 0) {
            direction.normalize();
            // Apply inaccuracy *after* normalization
            const inaccuracy = (1.0 - intensity * 0.8) * Math.pow(1.0 - difficultyFactor, 1.5) * (Math.PI / 8) * (Math.random() - 0.5);
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracy);
        } else {
            direction = new THREE.Vector3(0, -1, 0);
        }
    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

    if (spawnConfig.spread) {
        const spreadFactor = Math.max(0.3, 1.0 - difficultyFactor * 0.5); // Less reduction
        const spreadAngle = (Math.random() - 0.5) * spawnConfig.spread * spreadFactor * (1 + intensity * 0.8); // Slightly more responsive spread
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
    }
    if (spawnConfig.angleOffset) {
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
    }

    const baseSpeed = 2.5;
    const speedVariation = intensity * 3.0;
    const difficultySpeedBonus = difficultyFactor * 2.5;
    const finalSpeed = baseSpeed + speedVariation + difficultySpeedBonus + (spawnConfig.speedBonus || 0);
    const finalVelocity = direction.multiplyScalar(finalSpeed);

    // --- Set UserData AFTER velocity calculation ---
    const bulletDamage = 4 + Math.floor(intensity * 8) + Math.floor(difficultyFactor * 4);
    bullet.userData = {
        velocity: finalVelocity.clone(), // Store a clone
        spawnTime: elapsedTime,
        radius: bulletSize,
        damage: bulletDamage // Include damage here
    };

    // --- Record Replay Event AFTER userData is set ---
    recordReplayEvent('spawnBullet', {
        initialPos: initialPosition.clone(), // Use the calculated initial position
        velocity: finalVelocity.clone(), // Use the calculated final velocity
        radius: bulletSize,
        color: bulletColor.clone(),
        damage: bulletDamage, // Record the damage
        spawnTime: elapsedTime
    });
    // ---

    bullets.push(bullet);
    scene.add(bullet);
}

function updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor) {
    if (gameState !== 'playing') return;

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const timeSinceLastSpawn = elapsedTime - (lastBulletSpawnTime || 0);
    const currentTime = performance.now() / 1000;

    const maxSpawnIntervalBase = 0.6; // Slightly shorter max
    const minSpawnIntervalBase = 0.06; // Slightly shorter min
    const difficultySpawnMultiplier = 1.0 - difficultyFactor * 0.65; // Slightly stronger effect
    const maxSpawnInterval = maxSpawnIntervalBase * difficultySpawnMultiplier;
    const minSpawnInterval = minSpawnIntervalBase * Math.max(0.5, difficultySpawnMultiplier); // Clamp reduction
    const dynamicSpawnInterval = Math.max(minSpawnInterval, maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, 1.2)); // Slightly less sensitive to low intensity

    let shouldSpawn = false;
    // Use >= to ensure spawning even if deltaTime is large
    if (timeSinceLastSpawn >= dynamicSpawnInterval) {
        shouldSpawn = true;
    }
    // Make bass pulse more likely if conditions are met
    if (currentBulletPattern === 'bassPulse' && bass > 0.7 && timeSinceLastSpawn > minSpawnInterval * 0.7) {
        shouldSpawn = true;
    }

    if (shouldSpawn && bullets.length < (350 + difficultyFactor * 200)) { // Increase max bullets slightly
        executeBulletPattern(currentBulletPattern, audioData, elapsedTime, difficultyFactor, deltaTime);
        lastBulletSpawnTime = elapsedTime; // Record the time when a spawn *attempt* was made
    }

    const patternChangeInterval = 6 + (1 - intensity) * 8; // Slightly shorter interval possible
    if (elapsedTime - lastPatternChangeTime > patternChangeInterval) {
        changeBulletPattern(intensity, bass, difficultyFactor);
        lastPatternChangeTime = elapsedTime;
    }

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        // Add defensive check for userData and velocity
        if (!bullet || !bullet.userData || !bullet.userData.velocity) {
             console.warn("Removing bullet with missing data:", bullet);
             if (bullet && bullet.parent) scene.remove(bullet);
             if (bullet && bullet.geometry) bullet.geometry.dispose();
             if (bullet && bullet.material) bullet.material.dispose();
             bullets.splice(i, 1);
             continue;
        }

        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        if (bullet.material instanceof THREE.ShaderMaterial) {
            bullet.material.uniforms.u_time.value = currentTime;
            bullet.material.uniforms.u_intensity.value = intensity;
        }

        const aspect = renderer.domElement.width / renderer.domElement.height || 1;
        const frustumHeight = camera.top - camera.bottom;
        const frustumWidth = frustumHeight * aspect;
        const removalMargin = 2;
        const boundX = frustumWidth / 2 + removalMargin;
        const boundYTop = camera.top + removalMargin;
        const boundYBottom = camera.bottom - removalMargin;

        if (bullet.position.x > boundX || bullet.position.x < -boundX ||
            bullet.position.y > boundYTop || bullet.position.y < boundYBottom)
        {
            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);
        }
    }
}

function executeBulletPattern(patternName, audioData, elapsedTime, difficultyFactor, deltaTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    let bulletsToSpawn = 1;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    if (!boss || !boss.geometry || !boss.geometry.boundingSphere) {
         if (boss && boss.geometry) boss.geometry.computeBoundingSphere();
         if (!boss || !boss.geometry || !boss.geometry.boundingSphere) {
             //console.warn("Boss geometry or bounding sphere unavailable for pattern execution.");
             // Don't return, allow patterns without offsets to still work
         }
    }

    // Calculate boss radius safely
    const bossRadius = (boss && boss.geometry && boss.geometry.boundingSphere)
        ? boss.geometry.boundingSphere.radius * boss.scale.y
        : 0.8; // Default fallback radius

    const difficultyMultiplier = 1.0 + difficultyFactor * 1.2; // Slightly higher multiplier
    const intensityMultiplier = 1.0 + intensity * 1.0; // Stronger intensity effect

    switch (patternName) {
        case 'randomSpread':
            bulletsToSpawn = Math.floor((1 + intensity * 5) * difficultyMultiplier); // More bullets
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.2 // Wider spread
                }, difficultyFactor, elapsedTime);
            }
            break;

        case 'targetedStream':
            bulletsToSpawn = Math.floor((1 + intensity * 2.5) * difficultyMultiplier); // More bullets
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const streamSpread = Math.PI / (5 + (1 - intensity) * 8 + difficultyFactor * 2); // Tighter base, less effect from low intensity
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: true,
                    spread: streamSpread,
                    speedBonus: (0.4 + intensity * 1.0) * (1.0 + difficultyFactor * 0.4) // Faster
                }, difficultyFactor, elapsedTime);
            }
            break;

        case 'spiralOut':
            const spiralSpeed = (0.15 + intensity * 0.25 + difficultyFactor * 0.2) * Math.PI * 2; // Faster rotation
            spiralAngle += spiralSpeed * deltaTime;
            if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2;

            bulletsToSpawn = Math.floor((2 + Math.floor(intensity * 3)) * difficultyMultiplier); // More spiral bullets
            bulletsToSpawn = Math.max(2, bulletsToSpawn);
            const spiralOffsetY = -bossRadius * 0.3; // Use calculated radius
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: -0.8, // Slightly faster base speed for spiral
                    offsetY: spiralOffsetY,
                    offsetX: 0
                }, difficultyFactor, elapsedTime);
            }
            break;

        case 'wallSweep':
            bulletsToSpawn = Math.floor((5 + Math.floor(intensity * 10)) * difficultyMultiplier); // Denser wall
            bulletsToSpawn = Math.max(4, bulletsToSpawn);
            const wallWidth = frustumWidth * 0.90; // Wider wall
            const wallOffsetY = -bossRadius * 0.4; // Use calculated radius
            const wallSpeedBonus = -1.0 + difficultyFactor * 0.4; // Slightly faster wall
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1);
                const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                // Slightly angle the sweep direction based on wallDirection
                const sweepAngle = wallDirection * (0.1 + difficultyFactor * 0.15);
                const direction = new THREE.Vector3(Math.sin(sweepAngle), -Math.cos(sweepAngle), 0).normalize();
                spawnBullet(audioData, {
                    offsetX: offsetX,
                    offsetY: wallOffsetY,
                    direction: direction,
                    speedBonus: wallSpeedBonus
                }, difficultyFactor, elapsedTime);
            }
            // Increase chance of direction change based on difficulty
            if (Math.random() < (0.03 + difficultyFactor * 0.06)) {
                wallDirection *= -1;
            }
            break;

        case 'bassPulse':
            if (bass < 0.6) break; // Slightly lower threshold
            bulletsToSpawn = Math.floor((4 + Math.floor(bass * 8)) * difficultyMultiplier); // More pulse bullets
            bulletsToSpawn = Math.max(4, bulletsToSpawn);
            const pulseSpeedBonus = (0.6 + bass * 1.8) * (1.0 + difficultyFactor * 0.6); // Faster pulse
            const pulseOffsetY = 0; // Spawn from center
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = (i / bulletsToSpawn) * Math.PI * 2;
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: pulseSpeedBonus,
                    offsetY: pulseOffsetY,
                    offsetX: 0
                }, difficultyFactor, elapsedTime);
            }
            shakeCamera((bass * 0.12 + difficultyFactor * 0.06), 130); // Slightly stronger shake
            break;

        default:
            // Fallback pattern if name is unknown
            console.warn("Unknown bullet pattern:", patternName);
            bulletsToSpawn = Math.floor((1 + intensity * 4) * difficultyMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.5
                }, difficultyFactor, elapsedTime);
            }
            break;
    }
}

function changeBulletPattern(intensity, bass, difficultyFactor) {
    const patterns = ['randomSpread', 'targetedStream'];
    if (difficultyFactor > 0.15) patterns.push('spiralOut'); // Introduce earlier
    if (difficultyFactor > 0.35) patterns.push('wallSweep'); // Introduce earlier
    if (difficultyFactor > 0.1) patterns.push('bassPulse'); // Keep this one early too

    let chosenPattern = patterns[Math.floor(Math.random() * patterns.length)];

    // Prioritize bass pulse more strongly if conditions met
    if (bass > 0.7 && Math.random() < 0.7 && patterns.includes('bassPulse')) {
        chosenPattern = 'bassPulse';
    } else if (intensity < 0.25 && chosenPattern === 'targetedStream' && patterns.length > 1) {
        // Avoid targeted stream if intensity is very low, pick something else
        chosenPattern = patterns.filter(p => p !== 'targetedStream')[Math.floor(Math.random() * (patterns.length - 1))];
    } else if (chosenPattern === currentBulletPattern && patterns.length > 1) {
        // Avoid repeating the same pattern if others are available
         chosenPattern = patterns.filter(p => p !== currentBulletPattern)[Math.floor(Math.random() * (patterns.length - 1))];
    }


    console.log(`Changing pattern to: ${chosenPattern} (Intensity: ${intensity.toFixed(2)}, Bass: ${bass.toFixed(2)}, Difficulty: ${difficultyFactor.toFixed(2)})`);
    currentBulletPattern = chosenPattern;
}

function checkCollisions() {
    if (!player || !player.visible || playerHealth <= 0 || !boss || !boss.visible) return;

    const playerRadiusSq = PLAYER_RADIUS * PLAYER_RADIUS; // Use squared radius
    const playerCenter = player.position;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        // Defensive checks
        if (!bullet || !bullet.userData || typeof bullet.userData.radius !== 'number') {
             console.warn("Collision check skipped for invalid bullet:", bullet);
             continue;
        }

        const bulletRadius = bullet.userData.radius;
        const bulletCenter = bullet.position;

        const distanceSq = playerCenter.distanceToSquared(bulletCenter);
        const radiiSumSq = Math.pow(PLAYER_RADIUS + bulletRadius, 2);

        if (distanceSq <= radiiSumSq) {
            // Use damage stored in userData, fallback if missing
            const damage = (typeof bullet.userData.damage === 'number') ? bullet.userData.damage : 5;
            applyDamage(damage, 'bullet');

            // Clean up bullet
            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);

            // Check if player died immediately after hit
            if (playerHealth <= 0) {
                console.log("Player health reached zero from bullet collision check.");
                // No need to return immediately, let applyDamage handle the stopGame call
                // return; // Removed this immediate return
            }
        }
    }

    if (boss.geometry && !boss.geometry.boundingSphere) {
        boss.geometry.computeBoundingSphere();
    }
    if (boss.geometry && boss.geometry.boundingSphere) {
        const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x;
        const bossCenter = boss.position;

        const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
        const bossCollisionRadius = bossRadius * 0.8;
        const playerBossRadiiSumSq = Math.pow(PLAYER_RADIUS + bossCollisionRadius, 2);

        if (playerBossDistanceSq <= playerBossRadiiSumSq) {
            const bossDamageCooldown = 250;
            const now = performance.now();
            if (!player.userData) player.userData = {};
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
    } else {
        console.warn("Boss geometry or bounding sphere not available for collision check.");
    }
}

function applyDamage(amount, source) {
    if (!player || playerHealth <= 0 || gameState !== 'playing') return;

    playerHealth -= amount;
    playerHealth = Math.max(0, playerHealth);
    if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth;

    console.log(`Hit! Source: ${source}, Damage: ${amount}, Health Left: ${playerHealth}`);
    updateHealthVisuals();

    player.material.color.set(PLAYER_COLOR_HIT);
    setTimeout(() => {
        if (gameState === 'playing' && player && player.material && playerHealth > 0) {
            player.material.color.set(PLAYER_COLOR_NORMAL);
        }
    }, PLAYER_HIT_DURATION);

    const shakeIntensity = (source === 'boss') ? 0.15 : 0.1;
    const shakeDuration = (source === 'boss') ? 150 : 120;
    shakeCamera(shakeIntensity, shakeDuration);

    recordReplayEvent('damage', {
        amount: amount,
        source: source
    });

    if (playerHealth <= 0) {
        setTimeout(() => {
             if (gameState === 'playing') {
                stopGame("Player defeated");
             }
        }, 50);
    }
}

function shakeCamera(intensity, duration) {
    if (duration > 0 && (intensity >= cameraShakeIntensity || performance.now() > cameraShakeStartTime + cameraShakeDuration)) {
        cameraShakeIntensity = intensity;
        cameraShakeDuration = duration;
        cameraShakeStartTime = performance.now();
        if (performance.now() > cameraShakeStartTime + cameraShakeDuration) {
            originalCameraPos.copy(camera.position);
        }
    }
}

function applyCameraShake(currentTime) {
    if (cameraShakeDuration > 0 && cameraShakeStartTime > 0) {
        const elapsedShakeTime = currentTime - cameraShakeStartTime;
        if (elapsedShakeTime < cameraShakeDuration) {
            const remainingRatio = 1 - (elapsedShakeTime / cameraShakeDuration);
            const currentShakeIntensity = cameraShakeIntensity * remainingRatio * remainingRatio;
            const shakeOffsetX = (Math.random() - 0.5) * currentShakeIntensity * 2;
            const shakeOffsetY = (Math.random() - 0.5) * currentShakeIntensity * 2;
            camera.position.x = originalCameraPos.x + shakeOffsetX;
            camera.position.y = originalCameraPos.y + shakeOffsetY;
        } else {
            cameraShakeDuration = 0;
            cameraShakeIntensity = 0;
            cameraShakeStartTime = 0;
            camera.position.copy(originalCameraPos);
        }
    }
    if (cameraShakeDuration <= 0) {
        originalCameraPos.copy(camera.position);
    }
}

function handleRegeneration(currentTime) {
    if (gameState !== 'playing' || playerHealth <= 0 || playerHealth >= MAX_HEALTH) {
        return;
    }

    if (currentTime - lastRegenTime >= PLAYER_REGEN_INTERVAL) {
        playerHealth = Math.min(MAX_HEALTH, playerHealth + PLAYER_REGEN_RATE);
        playerHealthDisplay.textContent = playerHealth;
        lastRegenTime = currentTime;
        updateHealthVisuals();
        console.log(`Regenerated ${PLAYER_REGEN_RATE} HP. Current: ${playerHealth}`);
    }
}

function updateHealthVisuals() {
    if (!gameContainer) return;

    const healthRatio = Math.max(0, Math.min(1, playerHealth / MAX_HEALTH));
    const effectIntensity = 1 - healthRatio;

    const maxBlur = 60;
    const maxSpread = 50;
    const maxAlpha = 0.6;

    const blur = effectIntensity * maxBlur;
    const spread = effectIntensity * maxSpread;
    const alpha = effectIntensity * maxAlpha;

    gameContainer.style.setProperty('--vignette-blur', `${blur.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-alpha', alpha.toFixed(2));
}

function updateEnvironment(audioData, elapsedTime, deltaTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const treble = audioData.treble;
    const time = performance.now();

    const baseHue = 0.6;
    const hueShift = (bass - treble) * 0.1;
    const baseLightness = 0.02 + difficultyFactor * 0.02;
    const pulseLightness = (intensity * 0.08 + bass * 0.1) * (1 + Math.sin(time * 0.005 * (1 + bass)) * 0.5);
    const targetLightness = Math.min(0.3, baseLightness + pulseLightness);

    const currentColor = new THREE.Color(gameContainer.style.backgroundColor || '#000000');
    const targetColor = new THREE.Color().setHSL(baseHue + hueShift, 0.7, targetLightness);
    currentColor.lerp(targetColor, 8 * deltaTime);

    gameContainer.style.backgroundColor = currentColor.getStyle();

    if (ambientLight) {
        const targetAmbientIntensity = 0.8 + intensity * 0.4 + difficultyFactor * 0.2;
        ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, targetAmbientIntensity, 2 * deltaTime);
        const ambientTargetColor = new THREE.Color(0x404060).lerp(new THREE.Color(0x504070), treble*0.5).lerp(new THREE.Color(0x405060), bass*0.5);
        ambientLight.color.lerp(ambientTargetColor, 2*deltaTime);
    }
}

function replayLoop(timestamp) {
    if (gameState !== 'replaying') {
        console.log("replayLoop called but not in 'replaying' state.");
        if (replayAnimationId) cancelAnimationFrame(replayAnimationId);
        replayAnimationId = null;
        return;
    }

    replayAnimationId = requestAnimationFrame(replayLoop);

    const currentTime = performance.now();
    const replayDeltaTime = (currentTime - lastReplayFrameTime) / 1000.0;
    const elapsedReplayTime = (currentTime - replayStartTime) / 1000.0;
    lastReplayFrameTime = currentTime;

    let currentFrame, nextFrame, interpolationFactor;
    if (replayCurrentFrameIndex < replayData.length - 1 && replayData[replayCurrentFrameIndex + 1].time <= elapsedReplayTime) {
        replayCurrentFrameIndex++;
    }

    if (replayCurrentFrameIndex < replayData.length - 1) {
        currentFrame = replayData[replayCurrentFrameIndex];
        nextFrame = replayData[replayCurrentFrameIndex + 1];
        const timeDiff = nextFrame.time - currentFrame.time;
        interpolationFactor = timeDiff > 0 ? (elapsedReplayTime - currentFrame.time) / timeDiff : 0;
        interpolationFactor = Math.max(0, Math.min(1, interpolationFactor));
    } else {
        currentFrame = replayData[replayData.length - 1];
        nextFrame = currentFrame;
        interpolationFactor = 1;
    }

    if (!currentFrame) {
        stopReplay("No current frame in replay");
        return;
    }

    player.position.lerpVectors(currentFrame.playerPos, nextFrame.playerPos, interpolationFactor);
    boss.position.lerpVectors(currentFrame.bossPos, nextFrame.bossPos, interpolationFactor);
    boss.scale.lerpVectors(currentFrame.bossScale, nextFrame.bossScale, interpolationFactor);
    boss.rotation.x = THREE.MathUtils.lerp(currentFrame.bossRot.x, nextFrame.bossRot.x, interpolationFactor);
    boss.rotation.y = THREE.MathUtils.lerp(currentFrame.bossRot.y, nextFrame.bossRot.y, interpolationFactor);
    boss.rotation.z = THREE.MathUtils.lerp(currentFrame.bossRot.z, nextFrame.bossRot.z, interpolationFactor);
    camera.position.copy(currentFrame.camPos);

    playerHealth = currentFrame.health;
    playerHealthDisplay.textContent = playerHealth;
    timeSurvivedDisplay.textContent = currentFrame.time.toFixed(2);
    intensityDisplay.textContent = currentFrame.audioData.overallIntensity.toFixed(2);

    updateHealthVisuals();
    updateEnvironment(currentFrame.audioData, currentFrame.time, replayDeltaTime);
    updateBossMaterialAndLightFromData(currentFrame.audioData, currentFrame.time, replayDeltaTime);

    while (replayBulletSpawnIndex < replayEvents.length &&
           replayEvents[replayBulletSpawnIndex].type === 'spawnBullet' &&
           replayEvents[replayBulletSpawnIndex].time <= elapsedReplayTime) {
        const eventData = replayEvents[replayBulletSpawnIndex].data;
        createReplayBullet(eventData, elapsedReplayTime);
        replayBulletSpawnIndex++;
    }

    while (replayDamageEventIndex < replayEvents.length &&
           replayEvents[replayDamageEventIndex].type === 'damage' &&
           replayEvents[replayDamageEventIndex].time <= elapsedReplayTime) {
        const eventData = replayEvents[replayDamageEventIndex].data;
        triggerReplayDamageEffect(eventData);
        replayDamageEventIndex++;
    }

    updateActiveReplayBullets(replayDeltaTime, currentFrame.audioData.overallIntensity, elapsedReplayTime);

    renderer.render(scene, camera);

    if (replayData.length > 0 && elapsedReplayTime >= (replayData[replayData.length - 1]?.time || 0) + 0.1) {
        stopReplay("Replay finished");
    }
}

function updateBossMaterialAndLightFromData(audioData, elapsedTime, deltaTime) {
    if (!boss) return;

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const treble = audioData.treble;

    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(treble * 0.05, 0, intensity * 0.1);
    boss.material.color.lerp(targetColor, 5 * deltaTime);

    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xff8800), bass);
    boss.material.emissive.lerp(targetEmissiveColor, 10 * deltaTime);
    boss.material.emissiveIntensity = 0.1 + bass * 0.6 + intensity * 0.2;

    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2);
        const difficultyFactorEstimate = Math.min(1.0, Math.pow(elapsedTime / MAX_DIFFICULTY_TIME, DIFFICULTY_POWER_SCALE));
        const targetLightIntensity = (bass * 2.5 + intensity * 1.0) * (1.0 + difficultyFactorEstimate * 0.3);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, 10 * deltaTime);
        bossLight.color.lerp(targetEmissiveColor, 5 * deltaTime);
    }
}

function createReplayBullet(eventData, currentTime) {
    const { initialPos, velocity, radius, color, spawnTime } = eventData;

    if (!initialPos || !velocity || typeof radius !== 'number' || !color || typeof spawnTime !== 'number') {
        console.error("Invalid spawnBullet event data for replay:", eventData);
        return;
    }

    const bulletGeometry = new THREE.CircleGeometry(radius, 16);
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: color.clone() }, // Use clone
            u_time: { value: currentTime },
            u_intensity: { value: 0.5 } // Initial intensity placeholder
        },
        vertexShader: bulletVertexShader,
        fragmentShader: bulletFragmentShader,
        transparent: true,
        side: THREE.DoubleSide
    });

    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

    // Calculate the bullet's position based on how long it *should* have been traveling
    const timeSinceSpawn = Math.max(0, currentTime - spawnTime);
    const currentPosition = initialPos.clone().addScaledVector(velocity, timeSinceSpawn);
    bullet.position.copy(currentPosition);

    bullet.userData = {
        velocity: velocity.clone(), // Store clone
        spawnTime: spawnTime,
        radius: radius
        // No need to store damage for replay visuals
    };

    activeReplayBullets.push(bullet);
    scene.add(bullet);
}

function updateActiveReplayBullets(deltaTime, currentIntensity, currentTime) {
    const removalMargin = 2;
    const aspect = renderer.domElement.width / renderer.domElement.height || 1;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const removeX = frustumWidth / 2 + removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;

    for (let i = activeReplayBullets.length - 1; i >= 0; i--) {
        const bullet = activeReplayBullets[i];
        // Add defensive check
        if (!bullet || !bullet.userData || !bullet.userData.velocity) {
             console.warn("Updating invalid replay bullet:", bullet);
             if (bullet && bullet.parent) scene.remove(bullet);
             if (bullet && bullet.geometry) bullet.geometry.dispose();
             if (bullet && bullet.material) bullet.material.dispose();
             activeReplayBullets.splice(i, 1);
             continue;
        }

        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        if (bullet.material instanceof THREE.ShaderMaterial) {
            bullet.material.uniforms.u_time.value = currentTime; // Use the accurate replay time
            bullet.material.uniforms.u_intensity.value = currentIntensity; // Use intensity from replay frame data
        }

        // Check bounds for removal
        if (bullet.position.x > removeX || bullet.position.x < -removeX ||
            bullet.position.y > removeY || bullet.position.y < removeYneg)
        {
            if (bullet.parent) scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            activeReplayBullets.splice(i, 1);
        }
    }
}

function triggerReplayDamageEffect(eventData) {
    const { amount, source } = eventData;
    console.log(`Replay Damage: ${amount} from ${source}`);

    if (player && player.material) {
        player.material.color.set(PLAYER_COLOR_HIT);
        setTimeout(() => {
            if (gameState === 'replaying' && player && player.material) {
                player.material.color.set(PLAYER_COLOR_NORMAL);
            }
        }, PLAYER_HIT_DURATION);
    }
}

function stopReplay(reason = "Replay Stopped") {
    console.log(`Stopping replay: ${reason}`);
    if (replayAnimationId) {
        cancelAnimationFrame(replayAnimationId);
        replayAnimationId = null;
    }
    gameState = 'gameOver';

    activeReplayBullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) bullet.material.dispose();
    });
    activeReplayBullets = [];

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';

    if (overlayMessage) {
        overlayMessage.textContent = "Replay finished. Watch again or start a new game!";
    }
    replayButton.style.display = (replayData.length > 0 || replayEvents.length > 0) ? 'inline-block' : 'none';
    startButton.disabled = false;
    controlSchemeRadios.forEach(radio => radio.disabled = false);
}

init();