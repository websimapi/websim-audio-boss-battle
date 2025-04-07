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
const patternListElement = document.getElementById('pattern-list');
const patternNoteElement = document.querySelector('.pattern-note');

// --- Settings Elements ---
const difficultySlider = document.getElementById('difficulty-slider');
const bulletDensitySlider = document.getElementById('bullet-density-slider');
const patternComplexitySlider = document.getElementById('pattern-complexity-slider');
const startHealthSlider = document.getElementById('start-health-slider');
const regenRateSlider = document.getElementById('regen-rate-slider');
const difficultyValueSpan = document.getElementById('difficulty-value');
const bulletDensityValueSpan = document.getElementById('bullet-density-value');
const patternComplexityValueSpan = document.getElementById('pattern-complexity-value');
const startHealthValueSpan = document.getElementById('start-health-value');
const regenRateValueSpan = document.getElementById('regen-rate-value');

let scene, camera, renderer;
let player, boss;
let bullets = [];
let audioContext, analyser, source, dataArray;
let gameRunning = false;
let isReplaying = false;
let replayAnimationFrameId;
let animationFrameId;
let playerHealth = 100; 
let MAX_HEALTH = 100; 
let controlScheme = 'wasd'; 
let mousePosition = new THREE.Vector2(); 
let mouseTargetWorldPosition = new THREE.Vector3(); 
let ambientLight, bossLight; 
let playerMovementHistory = [];
let replayStartTime = 0;
let replayCurrentTime = 0;
let finalGameEndTime = 0;
let stopReason = "";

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
let setting_baseDifficulty = 1.0;
let setting_bulletDensity = 1.0;
let setting_patternComplexity = 1.0;
let setting_startHealth = 100;
let setting_regenMultiplier = 1.0;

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
const MIN_DIFFICULTY_FACTOR = 0.05;

const keys = {};

// --- Game State Variables ---
let availablePatterns = [ 
    { name: 'randomSpread', label: 'Random Spread', enabled: true, minDifficulty: 0, minIntensity: 0 },
    { name: 'targetedStream', label: 'Targeted Stream', enabled: true, minDifficulty: 0.15, minIntensity: 0.3 },
    { name: 'spiralOut', label: 'Spiral Out', enabled: true, minDifficulty: 0.35, minIntensity: 0.4 },
    { name: 'wallSweep', label: 'Wall Sweep', enabled: true, minDifficulty: 0.3, minIntensity: 0.35 },
    { name: 'bassPulse', label: 'Bass Pulse', enabled: true, minDifficulty: 0.2, minIntensity: 0.6, requires: 'bass' }, 
    { name: 'midBurst', label: 'Mid Burst', enabled: true, minDifficulty: 0.25, minIntensity: 0.5, requires: 'mid' }, 
    { name: 'crossfire', label: 'Crossfire', enabled: true, minDifficulty: 0.45, minIntensity: 0.4 },
    { name: 'wave', label: 'Wave', enabled: true, minDifficulty: 0.5, minIntensity: 0.45 },
    { name: 'shotgun', label: 'Shotgun Blast', enabled: true, minDifficulty: 0.4, minIntensity: 0.55 },
];
let enabledPatternNames = []; 

// --- Initialization and Setup ---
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
    player.userData.hitCooldown = 0; 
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
    boss.userData = {}; 
    scene.add(boss);

    window.addEventListener('resize', onWindowResize, false);
    onWindowResize(); 

    mouseTargetWorldPosition.set(0, camera.bottom + PLAYER_RADIUS + 0.5, 0);

    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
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

    difficultySlider.addEventListener('input', (e) => {
        setting_baseDifficulty = parseFloat(e.target.value);
        difficultyValueSpan.textContent = setting_baseDifficulty.toFixed(1);
    });
    bulletDensitySlider.addEventListener('input', (e) => {
        setting_bulletDensity = parseFloat(e.target.value);
        bulletDensityValueSpan.textContent = setting_bulletDensity.toFixed(1);
    });
    patternComplexitySlider.addEventListener('input', (e) => {
        setting_patternComplexity = parseFloat(e.target.value);
        patternComplexityValueSpan.textContent = setting_patternComplexity.toFixed(1);
    });
    startHealthSlider.addEventListener('input', (e) => {
        setting_startHealth = parseInt(e.target.value);
        startHealthValueSpan.textContent = setting_startHealth;
        MAX_HEALTH = setting_startHealth; 
        if (!gameRunning && !isReplaying) {
            playerHealth = MAX_HEALTH; 
            updateHealthVisuals();
        }
    });
    regenRateSlider.addEventListener('input', (e) => {
        setting_regenMultiplier = parseFloat(e.target.value);
        regenRateValueSpan.textContent = setting_regenMultiplier.toFixed(1);
    });

    difficultyValueSpan.textContent = difficultySlider.value;
    bulletDensityValueSpan.textContent = bulletDensitySlider.value;
    patternComplexityValueSpan.textContent = patternComplexitySlider.value;
    startHealthValueSpan.textContent = startHealthSlider.value;
    regenRateValueSpan.textContent = regenRateSlider.value;
    setting_baseDifficulty = parseFloat(difficultySlider.value);
    setting_bulletDensity = parseFloat(bulletDensitySlider.value);
    setting_patternComplexity = parseFloat(patternComplexitySlider.value);
    setting_startHealth = parseInt(startHealthSlider.value);
    MAX_HEALTH = setting_startHealth; 
    setting_regenMultiplier = parseFloat(regenRateSlider.value);

    populatePatternList(); 
    patternListElement.addEventListener('change', handlePatternSelectionChange);

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    if (overlayMessage) overlayMessage.textContent = "Upload an audio file, adjust settings, and press Start!";
    playerHealth = MAX_HEALTH; 
    updateHealthVisuals(); 
}

// --- Pattern List UI ---
function populatePatternList() {
    if (!patternListElement) return;
    patternListElement.innerHTML = ''; 
    availablePatterns.forEach(pattern => {
        const li = document.createElement('li');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.id = `pattern-${pattern.name}`;
        checkbox.checked = pattern.enabled;
        checkbox.dataset.patternName = pattern.name;

        const label = document.createElement('label');
        label.htmlFor = `pattern-${pattern.name}`;
        label.textContent = pattern.label;

        li.appendChild(checkbox);
        li.appendChild(label);
        patternListElement.appendChild(li);
    });
    validatePatternSelection(); 
}

function handlePatternSelectionChange(event) {
    if (event.target.type === 'checkbox') {
        const patternName = event.target.dataset.patternName;
        const isEnabled = event.target.checked;
        const pattern = availablePatterns.find(p => p.name === patternName);
        if (pattern) {
            pattern.enabled = isEnabled;
        }
        validatePatternSelection();
    }
}

function validatePatternSelection() {
    const enabledCount = availablePatterns.filter(p => p.enabled).length;
    const isValid = enabledCount > 0;
    if (patternNoteElement) {
        patternNoteElement.style.color = isValid ? '#999' : '#ff6666'; 
    }
    if (startButton) {
         startButton.disabled = !isValid || !audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA || loadingMessage.style.display === 'block';
    }
    return isValid;
}

// --- Initialization and Setup ---
function resetGameState() {
    console.log("Resetting game state...");

    gameRunning = false;
    isReplaying = false;
    if (replayAnimationFrameId) { 
        cancelAnimationFrame(replayAnimationFrameId);
        replayAnimationFrameId = null;
    }
    readAndApplySettings();
    playerHealth = MAX_HEALTH; 
    finalGameEndTime = 0;
    stopReason = "";
    let startTime = 0;
    let lastFrameTime = 0;
    let lastRegenTime = 0;
    difficultyFactor = MIN_DIFFICULTY_FACTOR; 
    playerMovementHistory = []; 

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
        player.userData = { hitCooldown: 0 }; 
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
        boss.userData = {}; 
    }

    if (bossLight) {
        bossLight.intensity = 0;
        if (boss) bossLight.position.copy(boss.position).setZ(2);
    }

    lastBulletSpawnTime = 0;
    lastPatternChangeTime = 0;
    enabledPatternNames = availablePatterns.filter(p => p.enabled).map(p => p.name);
    if (enabledPatternNames.length > 0) {
         const easyPatterns = enabledPatternNames.filter(name => {
             const pattern = availablePatterns.find(p => p.name === name);
             return pattern && pattern.minDifficulty <= MIN_DIFFICULTY_FACTOR && pattern.minIntensity <= 0.2;
         });
         if (easyPatterns.length > 0) {
             currentBulletPattern = easyPatterns[Math.floor(Math.random() * easyPatterns.length)];
         } else {
             currentBulletPattern = enabledPatternNames[Math.floor(Math.random() * enabledPatternNames.length)];
         }
    } else {
        currentBulletPattern = 'randomSpread'; 
    }
    console.log("Initial pattern set to:", currentBulletPattern);

    spiralAngle = 0;
    wallDirection = Math.random() > 0.5 ? 1 : -1;

    lastPulseTime_bassPulse = 0;
    lastPulseTime_midBurst = 0;

    cameraShakeDuration = 0;
    cameraShakeIntensity = 0;
    cameraShakeStartTime = 0;
    camera.position.copy(originalCameraPos);

    Object.keys(keys).forEach(key => keys[key] = false);
    mousePosition.set(0, 0);

    if (audioPlayer) {
        audioPlayer.currentTime = 0;
        console.log("Audio player time reset to 0 in resetGameState.");
    } else {
        console.warn("Audio player not found during resetGameState.");
    }

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    if (playerHealthDisplay) playerHealthDisplay.textContent = MAX_HEALTH.toString();
    updateHealthVisuals(); 
}

// --- Game Loop ---
let smoothedIntensity = 0;
let smoothedBass = 0;
let smoothedTreble = 0;
let smoothedLowMid = 0;
let smoothedHighMid = 0;

// --- Audio Analysis ---
function getAudioIntensity() {
    if (!analyser || !dataArray) {
        return { overallIntensity: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, average: 0, smoothedIntensity: 0, smoothedBass: 0, smoothedTreble: 0, smoothedLowMid: 0, smoothedHighMid: 0 };
    }
    analyser.getByteFrequencyData(dataArray);

    const bufferLength = analyser.frequencyBinCount;
    const sampleRate = audioContext.sampleRate;

    const bassEnd = Math.floor(bufferLength * 250 / (sampleRate / 2)); 
    const lowMidEnd = Math.floor(bufferLength * 500 / (sampleRate / 2)); 
    const highMidEnd = Math.floor(bufferLength * 2000 / (sampleRate / 2)); 
    const trebleEnd = Math.floor(bufferLength * 6000 / (sampleRate / 2)); 

    let bassSum = 0;
    let lowMidSum = 0;
    let highMidSum = 0;
    let trebleSum = 0;
    let totalSum = 0;

    for (let i = 0; i < bufferLength; i++) {
        const value = dataArray[i] / 255.0; 
        totalSum += value;

        if (i <= bassEnd) bassSum += value;
        if (i > bassEnd && i <= lowMidEnd) lowMidSum += value;
        if (i > lowMidEnd && i <= highMidEnd) highMidSum += value;
        if (i > highMidEnd && i <= trebleEnd) trebleSum += value;
    }

    const bassAvg = bassEnd > 0 ? bassSum / bassEnd : 0;
    const lowMidAvg = (lowMidEnd - bassEnd) > 0 ? lowMidSum / (lowMidEnd - bassEnd) : 0;
    const highMidAvg = (highMidEnd - lowMidEnd) > 0 ? highMidSum / (highMidEnd - lowMidEnd) : 0;
    const trebleAvg = (trebleEnd - highMidEnd) > 0 ? trebleSum / (trebleEnd - highMidEnd) : 0;
    const overallAverage = totalSum / bufferLength;

    const intensity = (bassAvg * 0.4 + lowMidAvg * 0.3 + highMidAvg * 0.2 + trebleAvg * 0.1 + overallAverage * 0.5) / 1.5; 


    return {
        overallIntensity: Math.min(1.0, intensity * 1.8), 
        bass: Math.min(1.0, bassAvg * 2.0), 
        lowMid: Math.min(1.0, lowMidAvg * 1.5),
        highMid: Math.min(1.0, highMidAvg * 1.2),
        treble: Math.min(1.0, trebleAvg * 1.2),
        average: overallAverage,
        smoothedIntensity: smoothedIntensity,
        smoothedBass: smoothedBass,
        smoothedTreble: smoothedTreble,
        smoothedLowMid: smoothedLowMid,
        smoothedHighMid: smoothedHighMid
    };
}

// --- Game Loop ---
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

    readAndApplySettings();
    setSettingsEnabled(false);

    if (enabledPatternNames.length === 0) {
         console.error("Cannot start game: No bullet patterns selected.");
         if (overlayMessage) overlayMessage.textContent = "Please enable at least one bullet pattern in the settings.";
         setSettingsEnabled(true);
         return;
    }

    console.log("Starting game with control scheme:", controlScheme);
    overlay.style.display = 'none';
    gameContainer.style.display = 'block';
    onWindowResize();

    resetGameState(); 

    gameRunning = true;
    let startTime = performance.now(); 
    lastFrameTime = startTime; 
    lastRegenTime = startTime; 

    audioPlayer.play().then(() => {
        console.log("Audio playback started.");
        let lastFrameTime = performance.now();
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = requestAnimationFrame(gameLoop);
    }).catch(e => {
        console.error("Error playing audio:", e);
        alert(`Could not start audio playback: ${e.message}. Please try again.`);
        stopGame("Audio Playback Error");
    });
}

function gameLoop(timestamp) {
    if (!gameRunning) { 
         if (animationFrameId) cancelAnimationFrame(animationFrameId);
         animationFrameId = null;
         return;
    }

    animationFrameId = requestAnimationFrame(gameLoop); 

    if (!startTime) {
        startTime = timestamp;
        lastFrameTime = timestamp;
    }
    const currentTime = timestamp; 
    const deltaTime = (currentTime - lastFrameTime) / 1000;
    lastFrameTime = currentTime;

    const cappedDeltaTime = Math.min(deltaTime, 1/30); 

    const elapsedTime = (currentTime - startTime) / 1000;

    const effectiveElapsedTime = elapsedTime * setting_baseDifficulty;
    const timeScaleFactor = Math.min(1.0, Math.pow(effectiveElapsedTime / MAX_DIFFICULTY_TIME, DIFFICULTY_POWER_SCALE));
    difficultyFactor = MIN_DIFFICULTY_FACTOR + timeScaleFactor * (1.0 - MIN_DIFFICULTY_FACTOR);
    difficultyFactor = Math.min(1.5, difficultyFactor);

    const audioDataRaw = getAudioIntensity();
    const smoothingFactor = Math.min(1.0, cappedDeltaTime * 15);
    smoothedIntensity = THREE.MathUtils.lerp(smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
    smoothedBass = THREE.MathUtils.lerp(smoothedBass, audioDataRaw.bass, smoothingFactor);
    smoothedTreble = THREE.MathUtils.lerp(smoothedTreble, audioDataRaw.treble, smoothingFactor);
    smoothedLowMid = THREE.MathUtils.lerp(smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
    smoothedHighMid = THREE.MathUtils.lerp(smoothedHighMid, audioDataRaw.highMid, smoothingFactor);
    const audioData = {
        ...audioDataRaw, 
        smoothedIntensity: smoothedIntensity,
        smoothedBass: smoothedBass,
        smoothedTreble: smoothedTreble,
        smoothedLowMid: smoothedLowMid,
        smoothedHighMid: smoothedHighMid
    };

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = audioData.smoothedIntensity.toFixed(2); 

    updatePlayer(cappedDeltaTime, elapsedTime); 
    updateBoss(audioData, elapsedTime, cappedDeltaTime);
    updateBullets(audioData, elapsedTime, cappedDeltaTime, difficultyFactor); 
    checkCollisions(cappedDeltaTime); 
    updateEnvironment(audioData, elapsedTime, cappedDeltaTime);
    handleRegeneration(currentTime); 
    updateHealthVisuals(); 

    applyCameraShake(currentTime); 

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

// --- Player Update ---
function updatePlayer(deltaTime, elapsedTime) { 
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

    if (gameRunning && playerMovementHistory) { 
        playerMovementHistory.push({ time: elapsedTime, x: player.position.x, y: player.position.y });
    }
}

// --- Boss Update ---
function updateBoss(audioData, elapsedTime, deltaTime) {
    if (!boss) return;

    const intensity = audioData.smoothedIntensity;
    const bass = audioData.smoothedBass;
    const average = audioData.average; 
    const smoothedAverage = THREE.MathUtils.lerp(boss.userData.lastAvg || 0, audioData.average, deltaTime * 5);
    boss.userData.lastAvg = smoothedAverage;
    const treble = audioData.smoothedTreble;
    const lowMid = audioData.smoothedLowMid; 

    const swaySpeed = 0.35 + intensity * 1.2 + Math.pow(difficultyFactor, 1.5) * 0.4;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const maxSway = (frustumWidth / 2) * (0.30 + smoothedAverage * 0.3 + lowMid * 0.25);
    const targetX = Math.sin(elapsedTime * swaySpeed) * maxSway;
    boss.position.x = THREE.MathUtils.lerp(boss.position.x, targetX, deltaTime * 8); 
    boss.position.y = camera.top - 1.5;

    const baseScale = 0.85; 
    const pulseAmount = bass * 0.65; 
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + bass)) * 0.5);
    const currentScale = boss.scale.x;
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, 10 * deltaTime); 
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();

    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(
        (treble - bass) * 0.08, 
        0,
        intensity * 0.15 
    );
    boss.material.color.lerp(targetColor, 4 * deltaTime);

    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xffaa00), bass * 0.8 + lowMid * 0.2);
    boss.material.emissive.lerp(targetEmissiveColor, 8 * deltaTime); 
    boss.material.emissiveIntensity = 0.05 + bass * 0.7 + intensity * 0.2; 

    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2);
        const targetLightIntensity = (bass * 3.0 + intensity * 1.0) * (1.0 + difficultyFactor * 0.3);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, 8 * deltaTime); 
        bossLight.color.lerp(targetEmissiveColor, 4 * deltaTime); 
    }

    const rotSpeedFactor = 0.4 + intensity * 1.8 + difficultyFactor * 0.6; 
    boss.rotation.x = (boss.rotation.x + (0.006 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
    boss.rotation.y = (boss.rotation.y + (0.009 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
}

// --- Bullet Handling ---
const bulletGeometry = new THREE.SphereGeometry(0.1, 8, 8);
const baseBulletMaterial = new THREE.MeshBasicMaterial({ color: 0xffa500 });

let lastPulseTime_bassPulse = 0;
let lastPulseTime_midBurst = 0;

const bulletPatterns = {
    randomSpread: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const baseRate = 5;
        const scaledRate = 30 * difficultyFactor * audioData.smoothedIntensity * setting_bulletDensity;
        const spawnRate = baseRate + scaledRate;
        const bulletSpeed = 3 + 3 * difficultyFactor * audioData.smoothedLowMid;
        if (Math.random() < spawnRate * deltaTime) {
            const angle = Math.random() * Math.PI * 2;
            const speed = bulletSpeed * (0.8 + Math.random() * 0.4);
            spawnBullet(angle, speed, audioData);
        }
    },
    targetedStream: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const baseRate = 3;
        const scaledRate = 25 * difficultyFactor * audioData.smoothedHighMid * setting_bulletDensity;
        const spawnRate = baseRate + scaledRate;
        const bulletSpeed = 4 + 4 * difficultyFactor;
        const accuracy = 0.25 - 0.2 * difficultyFactor * setting_patternComplexity; 

        if (Math.random() < spawnRate * deltaTime) {
            const angleToPlayer = Math.atan2(player.position.y - boss.position.y, player.position.x - boss.position.x);
            const randomOffset = (Math.random() - 0.5) * accuracy * Math.PI;
            spawnBullet(angleToPlayer + randomOffset, bulletSpeed, audioData);
        }
    },
    spiralOut: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const spirals = Math.max(1, Math.floor(1.5 + 4 * difficultyFactor * setting_patternComplexity)); 
        const rotationSpeed = 0.6 + 1.8 * difficultyFactor;
        const baseRate = 10;
        const scaledRate = 40 * difficultyFactor * audioData.smoothedIntensity * setting_bulletDensity;
        const spawnRate = baseRate + scaledRate;
        const bulletSpeed = 2.5 + 3 * difficultyFactor * audioData.smoothedTreble;

        spiralAngle += rotationSpeed * deltaTime * (Math.PI * 2); 

        if (Math.random() < spawnRate * deltaTime) {
            for (let i = 0; i < spirals; i++) {
                const angle = spiralAngle + (i / spirals) * Math.PI * 2;
                spawnBullet(angle, bulletSpeed, audioData);
            }
        }
    },
    wallSweep: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const bulletsInWall = Math.floor(8 + 25 * difficultyFactor * setting_patternComplexity); 
        const wallSpeed = 1.5 + 2 * difficultyFactor; 
        const baseRate = 0.5; 
        const scaledRate = 2.5 * difficultyFactor * setting_bulletDensity;
        const spawnRate = baseRate + scaledRate; 
        const bulletSpeed = 3 + 2.5 * difficultyFactor; 

        if (Math.random() < spawnRate * deltaTime) {
             const centerAngle = Math.PI * 1.5; 
             const sweepWidth = Math.PI * (0.4 + 0.4 * difficultyFactor * setting_patternComplexity); 
             const startAngle = centerAngle - sweepWidth / 2 * wallDirection;
             const endAngle = centerAngle + sweepWidth / 2 * wallDirection;

            for (let i = 0; i < bulletsInWall; i++) {
                const angle = THREE.MathUtils.lerp(startAngle, endAngle, i / (bulletsInWall -1)); 
                spawnBullet(angle, bulletSpeed, audioData);
            }
            wallDirection *= -1; 
        }
    },
    bassPulse: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const threshold = 0.65 + (1.0 - difficultyFactor) * 0.25; 
        const cooldown = 0.45 - 0.25 * difficultyFactor; 
        const numBullets = Math.floor(6 + 20 * difficultyFactor * setting_patternComplexity * audioData.smoothedBass); 
        const speed = 3.0 + 4 * difficultyFactor * audioData.smoothedIntensity; 

        if (audioData.smoothedBass > threshold && (elapsedTime - (lastPulseTime_bassPulse || 0) > cooldown)) {
            const angleOffset = Math.random() * Math.PI * 2; 
            for (let i = 0; i < numBullets; i++) {
                const angle = angleOffset + (i / numBullets) * Math.PI * 2;
                spawnBullet(angle, speed, audioData);
            }
            lastPulseTime_bassPulse = elapsedTime;
        }
    },
    midBurst: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const threshold = 0.55 + (1.0 - difficultyFactor) * 0.2;
        const cooldown = 0.3 - 0.15 * difficultyFactor;
        const numBullets = Math.floor(2 + 6 * difficultyFactor * setting_patternComplexity);
        const spread = Math.PI / (3.5 + 3 * difficultyFactor * setting_patternComplexity);
        const speed = 4 + 3 * difficultyFactor * audioData.smoothedLowMid; 

        if (audioData.smoothedLowMid > threshold && (elapsedTime - (lastPulseTime_midBurst || 0) > cooldown)) {
            const angleToPlayer = Math.atan2(player.position.y - boss.position.y, player.position.x - boss.position.x);
            for (let i = 0; i < numBullets; i++) {
                const angle = angleToPlayer + (Math.random() - 0.5) * spread;
                spawnBullet(angle, speed * (0.9 + Math.random() * 0.2), audioData);
            }
            lastPulseTime_midBurst = elapsedTime;
        }
    },
    crossfire: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const baseRate = 2;
        const scaledRate = 12 * difficultyFactor * setting_bulletDensity;
        const spawnRate = baseRate + scaledRate;
        const bulletSpeed = 3.5 + 5 * difficultyFactor; 
        const angleOffsetBase = Math.PI / 6; 
        const angleOffsetVariation = Math.PI / (4 + 4 * difficultyFactor * setting_patternComplexity);

        if (Math.random() < spawnRate * deltaTime) {
            const angleToPlayer = Math.atan2(player.position.y - boss.position.y, player.position.x - boss.position.x);
            const offset = angleOffsetBase + (Math.random() - 0.5) * angleOffsetVariation;
            spawnBullet(angleToPlayer - offset, bulletSpeed * (0.9 + Math.random() * 0.2), audioData);
            spawnBullet(angleToPlayer + offset, bulletSpeed * (0.9 + Math.random() * 0.2), audioData);
        }
    },
    wave: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const baseRate = 4;
        const scaledRate = 22 * difficultyFactor * setting_bulletDensity;
        const spawnRate = baseRate + scaledRate;
        const bulletSpeed = 2.8 + 3.5 * difficultyFactor;
        const amplitude = 0.15 + 0.5 * difficultyFactor * setting_patternComplexity * audioData.smoothedTreble; 
        const frequency = 1.5 + 5 * difficultyFactor * setting_patternComplexity; 
        const numBullets = Math.floor(4 + 12 * difficultyFactor * setting_patternComplexity); 

        if (Math.random() < spawnRate * deltaTime) {
            const baseAngle = Math.atan2(player.position.y - boss.position.y, player.position.x - boss.position.x);
            for(let i = 0; i < numBullets; i++) {
                const timeOffset = Math.cos(elapsedTime * frequency + (i / numBullets) * Math.PI * 4) * amplitude; 
                const angle = baseAngle + timeOffset;
                spawnBullet(angle, bulletSpeed, audioData);
            }
        }
    },
    shotgun: (audioData, elapsedTime, difficultyFactor, deltaTime) => {
        const baseRate = 1.0; 
        const scaledRate = 5 * difficultyFactor * setting_bulletDensity;
        const spawnRate = baseRate + scaledRate;
        const bulletSpeed = 4.5 + 4 * difficultyFactor; 
        const numPellets = Math.floor(4 + 15 * difficultyFactor * setting_patternComplexity * audioData.smoothedIntensity); 
        const spread = Math.PI / (4 + (1 - difficultyFactor) * 6); 

        if (Math.random() < spawnRate * deltaTime) {
            const angleToPlayer = Math.atan2(player.position.y - boss.position.y, player.position.x - boss.position.x);
            for (let i = 0; i < numPellets; i++) {
                const angle = angleToPlayer + (Math.random() - 0.5) * spread;
                spawnBullet(angle, bulletSpeed * (0.7 + Math.random() * 0.6), audioData); 
            }
        }
    },
};

function spawnBullet(angle, speed, audioData) {
    const bullet = new THREE.Mesh(bulletGeometry, baseBulletMaterial.clone()); 

    bullet.position.copy(boss.position);
    bullet.userData.velocity = new THREE.Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed, 0);

    const intensityFactor = Math.min(1, (audioData.smoothedIntensity || 0) * 1.5);
    const frequencyFactor = THREE.MathUtils.smoothstep(audioData.smoothedBass || 0, 0.0, 1.0);

    const bulletColor = BULLET_COLOR_LOW.clone().lerp(BULLET_COLOR_HIGH, frequencyFactor);
    bulletColor.multiplyScalar(0.8 + intensityFactor * 0.4); 

    bullet.material.color.set(bulletColor);

    const baseScale = 0.1;
    const scaleFactor = baseScale * (1 + (audioData.smoothedBass || 0) * 0.5);
    bullet.scale.set(scaleFactor, scaleFactor, scaleFactor);

    if (!bullet.geometry.boundingSphere) bullet.geometry.computeBoundingSphere();

    scene.add(bullet);
    bullets.push(bullet);
}

function chooseBulletPattern(audioData, elapsedTime, difficultyFactor) {
    const patternChangeCooldown = 6 - 2.5 * setting_patternComplexity; 

    if (elapsedTime - lastPatternChangeTime > patternChangeCooldown || !currentBulletPattern) {
         const eligiblePatterns = availablePatterns.filter(p => {
            if (!p.enabled) return false;
            if (p.minDifficulty > difficultyFactor) return false;
            if (p.minIntensity > (audioData.smoothedIntensity || 0) && elapsedTime > 5) return false; 
            if (p.requires === 'bass' && (audioData.smoothedBass || 0) < 0.4) return false; 
            if (p.requires === 'mid' && (audioData.smoothedLowMid || 0) < 0.3) return false; 
            return true;
        }).map(p => p.name);

        let newPattern = null;
        if (eligiblePatterns.length > 0) {
            newPattern = eligiblePatterns[Math.floor(Math.random() * eligiblePatterns.length)];
        } else {
            const fallbackPatterns = availablePatterns.filter(p => p.enabled && p.minDifficulty <= difficultyFactor).map(p=>p.name);
            if (fallbackPatterns.length > 0) {
                newPattern = fallbackPatterns[Math.floor(Math.random() * fallbackPatterns.length)];
            } else {
                 if (enabledPatternNames.includes('randomSpread')) {
                     newPattern = 'randomSpread';
                 } else if (enabledPatternNames.length > 0) {
                     newPattern = enabledPatternNames[0];
                 }
            }
        }

        if (newPattern && newPattern !== currentBulletPattern) {
            console.log(`Changing pattern to: ${newPattern} (Difficulty: ${difficultyFactor.toFixed(2)}, Intensity: ${(audioData.smoothedIntensity || 0).toFixed(2)})`);
            currentBulletPattern = newPattern;
            lastPatternChangeTime = elapsedTime;
            if (currentBulletPattern !== 'bassPulse') lastPulseTime_bassPulse = 0;
            if (currentBulletPattern !== 'midBurst') lastPulseTime_midBurst = 0;
            if (currentBulletPattern !== 'spiralOut') spiralAngle = 0;
        } else if (!currentBulletPattern && newPattern) {
            console.log(`Setting initial pattern to: ${newPattern}`);
            currentBulletPattern = newPattern;
            lastPatternChangeTime = elapsedTime;
        }
    }
}

function executeBulletPattern(audioData, elapsedTime, difficultyFactor, deltaTime) {
    if (!currentBulletPattern || !bulletPatterns[currentBulletPattern]) {
         chooseBulletPattern(audioData, elapsedTime, difficultyFactor);
         if (!currentBulletPattern || !bulletPatterns[currentBulletPattern]) {
             console.error(`Error: Invalid or no bullet pattern selected ("${currentBulletPattern}"). Bullets may not spawn.`);
             if (availablePatterns.find(p => p.name === 'randomSpread' && p.enabled)) {
                 currentBulletPattern = 'randomSpread';
             } else {
                 return;
             }
        }
    }
    bulletPatterns[currentBulletPattern](audioData, elapsedTime, difficultyFactor, deltaTime);
}

function updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor) {
    chooseBulletPattern(audioData, elapsedTime, difficultyFactor);
    executeBulletPattern(audioData, elapsedTime, difficultyFactor, deltaTime);

    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const boundsMargin = 2; 
    const bounds = {
        left: -frustumWidth / 2 - boundsMargin,
        right: frustumWidth / 2 + boundsMargin,
        top: camera.top + boundsMargin,
        bottom: camera.bottom - boundsMargin
    };

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (bullet.userData.velocity) {
            bullet.position.addScaledVector(bullet.userData.velocity, deltaTime);
        } else {
             console.warn("Bullet missing velocity data:", bullet); 
        }

        if (bullet.position.x < bounds.left || bullet.position.x > bounds.right ||
            bullet.position.y < bounds.bottom || bullet.position.y > bounds.top)
        {
            scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
            bullets.splice(i, 1);
        }
    }
}

// --- Collision Detection ---
function checkCollisions(deltaTime) { 
    if (!player || !player.geometry.boundingSphere) {
        return;
    }

    if (player.userData.hitCooldown > 0) {
        player.userData.hitCooldown -= deltaTime * 1000; 
        if (player.userData.hitCooldown < 0) player.userData.hitCooldown = 0;
    }

    if (player.userData.hitCooldown <= 0) {
        const playerWorldPos = player.position;
        for (let i = bullets.length - 1; i >= 0; i--) {
            const bullet = bullets[i];
            if (!bullet.geometry || !bullet.geometry.boundingSphere) {
                if (bullet.geometry) bullet.geometry.computeBoundingSphere();
                 if (!bullet.geometry.boundingSphere) continue; 
            }

            const bulletRadius = bullet.geometry.boundingSphere.radius * bullet.scale.x;
            const bulletWorldPos = bullet.position;

            const distanceSq = playerWorldPos.distanceToSquared(bulletWorldPos);
            const radiiSum = PLAYER_RADIUS + bulletRadius;
            const radiiSumSq = radiiSum * radiiSum;

            if (distanceSq < radiiSumSq) {
                playerHealth -= 10;
                playerHealthDisplay.textContent = Math.max(0, Math.ceil(playerHealth)).toString(); 
                updateHealthVisuals();

                triggerCameraShake(0.2, 150);
                flashPlayerColor();
                player.userData.hitCooldown = 300; 

                scene.remove(bullet);
                if (bullet.geometry) bullet.geometry.dispose();
                if (bullet.material) bullet.material.dispose();
                bullets.splice(i, 1);

                if (playerHealth <= 0 && gameRunning) {
                    stopGame("Player defeated");
                    return; 
                }
                break; 
            }
        }
    }
}

// --- Environment & Effects ---
function updateEnvironment(audioData, elapsedTime, deltaTime) {
    const baseBgColor = new THREE.Color(0x020204);
    const pulseColor = new THREE.Color(0x100510); 
    const targetBg = baseBgColor.clone().lerp(pulseColor, audioData.smoothedBass * 0.3 + audioData.smoothedIntensity * 0.1);
}

function updateHealthVisuals() {
    if (!gameContainer) return;

    const healthPercent = Math.max(0, playerHealth) / MAX_HEALTH;
    const invertedHealth = 1.0 - healthPercent; 

    const maxBlur = 80; 
    const maxSpread = 100; 
    const maxAlpha = 0.65; 

    const blur = Math.pow(invertedHealth, 1.5) * maxBlur;
    const spread = Math.pow(invertedHealth, 1.2) * maxSpread;
    const alpha = Math.pow(invertedHealth, 1.0) * maxAlpha;

    gameContainer.style.setProperty('--vignette-blur', `${blur}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread}px`);
    gameContainer.style.setProperty('--vignette-alpha', `${alpha}`);

    if (playerHealthDisplay) {
        playerHealthDisplay.textContent = Math.max(0, Math.ceil(playerHealth)).toString();
    }
}

// --- Regeneration ---
function handleRegeneration(currentTime) {
    const regenInterval = PLAYER_REGEN_INTERVAL / Math.max(0.1, setting_regenMultiplier); 
    const regenAmount = PLAYER_REGEN_RATE;

    if (gameRunning && setting_regenMultiplier > 0 && playerHealth < MAX_HEALTH && (currentTime - lastRegenTime) >= regenInterval) {
        playerHealth = Math.min(MAX_HEALTH, playerHealth + regenAmount);
        lastRegenTime = currentTime;
        updateHealthVisuals(); 
    }
}

// --- Camera Shake ---
function triggerCameraShake(intensity, duration) {
    if (intensity > cameraShakeIntensity) { 
        cameraShakeIntensity = intensity;
        cameraShakeDuration = duration;
        cameraShakeStartTime = performance.now();
    }
}

function applyCameraShake(currentTime) {
    if (cameraShakeDuration > 0) {
        const elapsed = currentTime - cameraShakeStartTime;
        if (elapsed < cameraShakeDuration) {
            const shakeFactor = (1 - elapsed / cameraShakeDuration); 
            const shakeAmount = cameraShakeIntensity * shakeFactor;
            camera.position.x = originalCameraPos.x + (Math.random() - 0.5) * shakeAmount;
            camera.position.y = originalCameraPos.y + (Math.random() - 0.5) * shakeAmount;
        } else {
            cameraShakeDuration = 0;
            cameraShakeIntensity = 0;
            camera.position.copy(originalCameraPos); 
        }
    } else {
        if (!camera.position.equals(originalCameraPos)) {
            camera.position.lerp(originalCameraPos, 0.1); 
            if (camera.position.distanceToSquared(originalCameraPos) < 0.001) {
                camera.position.copy(originalCameraPos);
            }
        }
    }
}

// --- Start ---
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

// --- Handle Key Presses ---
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

// --- Handle Mouse Movement ---
function handleMouseMove(event) {
    if (controlScheme === 'mouse' && gameRunning) {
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
    mouseTargetWorldPosition.copy(player.position);
}

// --- Handle Audio Upload ---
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
                startButton.disabled = !validatePatternSelection(); 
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

// --- Setup Audio Context ---
function setupAudioContext() {
    if (audioContext) {
        if (audioContext.state === 'closed') {
            audioContext = null;
        } else {
            console.log("Attempting to reuse existing AudioContext.");
            try {
                if (!source) source = audioContext.createMediaElementSource(audioPlayer);
                if (!analyser) analyser = audioContext.createAnalyser();

                analyser.fftSize = 1024;
                analyser.smoothingTimeConstant = 0.65;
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
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.65;
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        source.connect(analyser);
        analyser.connect(audioContext.destination);
        console.log("New AudioContext setup complete (FFT: 1024).");
    } catch (e) {
        console.error("Error setting up new AudioContext:", e);
        alert("Could not initialize audio processing. Your browser might not support the Web Audio API or there was an issue with the audio source.");
        audioContext = null;
        startButton.disabled = true;
    }
}

// --- Validate Pattern Selection ---
function validatePatternSelection() {
    const enabledCount = availablePatterns.filter(p => p.enabled).length;
    const isValid = enabledCount > 0;
    if (patternNoteElement) {
        patternNoteElement.style.color = isValid ? '#999' : '#ff6666'; 
    }
    if (startButton) {
         startButton.disabled = !isValid || !audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA || loadingMessage.style.display === 'block';
    }
    return isValid;
}

// --- Stop Game ---
function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = gameRunning;
    if (!gameRunning && !isReplaying) { 
        console.log("stopGame called but game already stopped/replaying.");
        return;
    }

    finalGameEndTime = performance.now(); 
    stopReason = reason; 
    gameRunning = false; 

    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    if (audioPlayer) {
        if (!audioPlayer.paused) {
            audioPlayer.pause();
            console.log("Audio paused in stopGame.");
        }
    } else {
        console.warn("Audio player not found during stopGame.");
    }

    if (playerMovementHistory && playerMovementHistory.length > 1 && wasRunning) {
        console.log("Starting replay...");
        isReplaying = true;
        replayStartTime = performance.now();
        replayCurrentTime = 0;

        player.material.transparent = true;
        player.material.opacity = 0.6;

        if (replayAnimationFrameId) cancelAnimationFrame(replayAnimationFrameId);
        replayAnimationFrameId = requestAnimationFrame(replayLoop);
    } else {
        console.log("No replay history or game wasn't running, showing overlay immediately.");
        showGameOverOverlay();
    }
}

// --- Show Game Over Overlay ---
function showGameOverOverlay() {
    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    setSettingsEnabled(true);

    if (audioPlayer) {
        audioPlayer.currentTime = 0;
        console.log("Audio player time reset to 0 after game/replay.");
    }

    if (overlayMessage) {
        if (startTime && finalGameEndTime) { 
            const finalTime = ((finalGameEndTime - startTime) / 1000).toFixed(2);
            overlayMessage.textContent = `${stopReason}! You survived for ${finalTime} seconds. Upload new audio or try again!`;
        } else {
             overlayMessage.textContent = `${stopReason}. Upload audio, choose controls, and click Start.`;
        }
    }

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    updateHealthVisuals(); 
    player.material.opacity = 1.0; 
    player.material.transparent = false;
}

// --- Flash Player Color ---
function flashPlayerColor() {
    if (player) {
        player.material.color.set(PLAYER_COLOR_HIT);
        setTimeout(() => {
            if (player) player.material.color.set(PLAYER_COLOR_NORMAL); 
        }, PLAYER_HIT_DURATION);
    }
}

// --- Read and Apply Settings ---
function readAndApplySettings() {
    setting_baseDifficulty = parseFloat(difficultySlider.value);
    setting_bulletDensity = parseFloat(bulletDensitySlider.value);
    setting_patternComplexity = parseFloat(patternComplexitySlider.value);
    setting_startHealth = parseInt(startHealthSlider.value);
    setting_regenMultiplier = parseFloat(regenRateSlider.value);
    controlScheme = document.querySelector('input[name="control-scheme"]:checked').value;

    MAX_HEALTH = setting_startHealth; 

    enabledPatternNames = availablePatterns
        .filter(p => p.enabled)
        .map(p => p.name);

    console.log("Applying settings:", {
        baseDifficulty: setting_baseDifficulty,
        bulletDensity: setting_bulletDensity,
        patternComplexity: setting_patternComplexity,
        startHealth: setting_startHealth,
        regenMultiplier: setting_regenMultiplier,
        controlScheme: controlScheme,
        enabledPatterns: enabledPatternNames
    });

    if (enabledPatternNames.length === 0) {
        console.warn("No bullet patterns enabled! Defaulting to 'randomSpread'");
        enabledPatternNames = ['randomSpread'];
        const firstCheckbox = patternListElement.querySelector('input[type="checkbox"]');
        if (firstCheckbox) {
            firstCheckbox.checked = true;
            const pattern = availablePatterns.find(p => p.name === firstCheckbox.dataset.patternName);
            if(pattern) pattern.enabled = true;
        }
    }
}

// --- Set Settings Enabled ---
function setSettingsEnabled(enabled) {
    difficultySlider.disabled = !enabled;
    bulletDensitySlider.disabled = !enabled;
    patternComplexitySlider.disabled = !enabled;
    startHealthSlider.disabled = !enabled;
    regenRateSlider.disabled = !enabled;
    controlSchemeRadios.forEach(radio => radio.disabled = !enabled);

    const patternCheckboxes = patternListElement.querySelectorAll('input[type="checkbox"]');
    patternCheckboxes.forEach(checkbox => checkbox.disabled = !enabled);
    if (patternListElement) {
        patternListElement.style.opacity = enabled ? '1' : '0.6';
        patternListElement.style.pointerEvents = enabled ? 'auto' : 'none';
    }

    const settingsContainer = document.getElementById('game-settings');
    if (settingsContainer) {
        settingsContainer.style.opacity = enabled ? '1' : '0.6';
    }
}

init();