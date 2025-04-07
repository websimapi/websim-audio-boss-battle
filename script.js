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

function resetGameState() {
    console.log("Resetting game state...");

    gameRunning = false;
    isReplaying = false;
    if (replayAnimationFrameId) { 
        cancelAnimationFrame(replayAnimationFrameId);
        replayAnimationFrameId = null;
    }
    playerHealth = MAX_HEALTH;
    finalGameEndTime = 0;
    stopReason = "";
    let startTime = 0;
    let lastFrameTime = 0;
    let lastRegenTime = 0;
    difficultyFactor = 0;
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
    currentBulletPattern = enabledPatternNames.length > 0 ? enabledPatternNames[0] : 'randomSpread';
    spiralAngle = 0;
    wallDirection = Math.random() > 0.5 ? 1 : -1;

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

function replayLoop(timestamp) {
    if (!isReplaying || !playerMovementHistory || playerMovementHistory.length < 2) {
        isReplaying = false; 
        showGameOverOverlay(); 
        return;
    }

    const replayDeltaTime = (timestamp - (replayStartTime + replayCurrentTime * 1000)) / 1000; 
    replayCurrentTime = (timestamp - replayStartTime) / 1000; 

    const historyDuration = playerMovementHistory[playerMovementHistory.length - 1].time;

    let index1 = -1;
    let index2 = -1;
    for (let i = 0; i < playerMovementHistory.length - 1; i++) {
        if (playerMovementHistory[i].time <= replayCurrentTime && playerMovementHistory[i + 1].time >= replayCurrentTime) {
            index1 = i;
            index2 = i + 1;
            break;
        }
    }

    if (index1 !== -1 && index2 !== -1) {
        const t0 = playerMovementHistory[index1].time;
        const t1 = playerMovementHistory[index2].time;
        const factor = (t1 > t0) ? (replayCurrentTime - t0) / (t1 - t0) : 0; 

        const replayX = THREE.MathUtils.lerp(playerMovementHistory[index1].x, playerMovementHistory[index2].x, factor);
        const replayY = THREE.MathUtils.lerp(playerMovementHistory[index1].y, playerMovementHistory[index2].y, factor);
        player.position.set(replayX, replayY, player.position.z);

    } else if (replayCurrentTime < playerMovementHistory[0].time) {
         player.position.set(playerMovementHistory[0].x, playerMovementHistory[0].y, player.position.z);
    } else {
        const lastPoint = playerMovementHistory[playerMovementHistory.length - 1];
        player.position.set(lastPoint.x, lastPoint.y, player.position.z);
    }

    renderer.render(scene, camera); 

    if (replayCurrentTime >= historyDuration) {
        console.log("Replay finished.");
        isReplaying = false;
        replayAnimationFrameId = null;
        showGameOverOverlay(); 
    } else {
        replayAnimationFrameId = requestAnimationFrame(replayLoop);
    }
}

function gameLoop(timestamp) {
    if (!gameRunning) { 
         if (animationFrameId) cancelAnimationFrame(animationFrameId);
         animationFrameId = null;
         return;
    }

    animationFrameId = requestAnimationFrame(gameLoop); 

    const currentTime = performance.now();
    const deltaTime = lastFrameTime > 0 ? (currentTime - lastFrameTime) / 1000 : 0; 
    lastFrameTime = currentTime; 

    const elapsedTime = startTime ? (currentTime - startTime) / 1000 : 0; 

    const effectiveElapsedTime = elapsedTime * setting_baseDifficulty; 
    const scaledTimeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / MAX_DIFFICULTY_TIME, DIFFICULTY_POWER_SCALE));
    difficultyFactor = scaledTimeDifficulty; 
    difficultyFactor = Math.max(0, Math.min(1.5, difficultyFactor)); 


    const audioDataRaw = getAudioIntensity();
    const smoothingFactor = Math.min(1.0, deltaTime * 15); 
    let smoothedIntensity = THREE.MathUtils.lerp(smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
    let smoothedBass = THREE.MathUtils.lerp(smoothedBass, audioDataRaw.bass, smoothingFactor);
    let smoothedTreble = THREE.MathUtils.lerp(smoothedTreble, audioDataRaw.treble, smoothingFactor);
    let smoothedLowMid = THREE.MathUtils.lerp(smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
    let smoothedHighMid = THREE.MathUtils.lerp(smoothedHighMid, audioDataRaw.highMid, smoothingFactor);
    const audioData = {
        ...audioDataRaw, 
        smoothedIntensity: smoothedIntensity,
        smoothedBass: smoothedBass,
        smoothedTreble: smoothedTreble,
        smoothedLowMid: smoothedLowMid,
        smoothedHighMid: smoothedHighMid
    };

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = audioDataRaw.overallIntensity.toFixed(2); 

    updatePlayer(deltaTime, elapsedTime); 
    updateBoss(audioData, elapsedTime, deltaTime);
    updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor); 
    checkCollisions();
    updateEnvironment(audioData, elapsedTime, deltaTime);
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

// Rest of the code remains the same

init();