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
const replayLoadingMessage = document.getElementById('replay-loading-message');
const overlayTitle = document.getElementById('overlay-title');
const overlayMessage = document.getElementById('overlay-message');
const controlSchemeRadios = document.querySelectorAll('input[name="control-scheme"]');
const patternListElement = document.getElementById('pattern-list');
const patternNoteElement = document.querySelector('.pattern-note');
const saveReplayButton = document.getElementById('save-replay-button');
const replayUpload = document.getElementById('replay-upload');
const loadLastReplayButton = document.getElementById('load-last-replay-button');
const replayInfoDiv = document.getElementById('replay-info');
const replayFilenameSpan = document.getElementById('replay-filename');
const replaySongnameSpan = document.getElementById('replay-songname');
const replayDurationSpan = document.getElementById('replay-duration');
const startReplayButton = document.getElementById('start-replay-button');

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
let startTime;
let lastFrameTime = 0; 
let animationFrameId;
let playerHealth = 100; 
let MAX_HEALTH = 100; 
let controlScheme = 'wasd'; 
let mousePosition = new THREE.Vector2(); 
let mouseTargetWorldPosition = new THREE.Vector3(); 
let ambientLight, bossLight; 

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
let originalAudioFileName = ''; // Store name of uploaded audio file

// --- Replay Variables ---
let isReplaying = false;
let loadedReplayData = null;
let replayFrameIndex = 0;
let lastReplayFrameTime = 0;
let replayStartTime = 0;
let currentReplayRecording = null; // Holds data for the *current* game being recorded
let lastRecordedFrameTime = -1;
const RECORD_FRAME_INTERVAL = 1 / 30; // Record approx 30 frames per second
let lastGameReplayAvailable = false; // Track if the last game can be replayed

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
    startButton.addEventListener('click', () => startGame(false)); // Normal start
    replayUpload.addEventListener('change', handleReplayUpload);
    loadLastReplayButton.addEventListener('click', handleLoadLastReplay); // Add listener
    startReplayButton.addEventListener('click', () => startGame(true)); // Start replay
    saveReplayButton.addEventListener('click', downloadReplay);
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

    loadLastReplayButton.disabled = true;
    saveReplayButton.style.display = 'none';

    showOverlay(); // Centralized function to show the overlay
}

function showOverlay(reason = null, timeSurvived = null) {
    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    replayInfoDiv.style.display = 'none'; // Hide replay info by default
    setSettingsEnabled(true); // Enable settings by default on overlay

    let title = "Audio Boss Battle";
    let message = "Upload an audio file, adjust settings, and press Start!";

    if (reason) {
        title = reason;
        if (timeSurvived !== null) {
            message = `You survived for ${timeSurvived} seconds. Try again?`;
            if (lastGameReplayAvailable && currentReplayRecording && currentReplayRecording.frames.length > 0) {
                 message += " You can save or load the replay of your last game.";
                 saveReplayButton.style.display = 'inline-block'; // Show save button
                 loadLastReplayButton.disabled = false; // Enable load last game button
             } else {
                 saveReplayButton.style.display = 'none';
                 loadLastReplayButton.disabled = true;
             }
        } else {
            message = "Something went wrong. Please try again.";
            saveReplayButton.style.display = 'none';
            loadLastReplayButton.disabled = true;
        }
    } else if (loadedReplayData) {
        title = "Replay Ready";
        message = `Ready to replay: ${loadedReplayData.replayFileName || 'Loaded Replay'}. Press 'Start Replay' below.`;
        replayInfoDiv.style.display = 'block';
        setSettingsEnabled(false); // Disable settings when replay is loaded
        saveReplayButton.style.display = 'none'; // Hide save button when a file replay is loaded
        loadLastReplayButton.disabled = true; // Disable load last game button too
    } else {
        // Default overlay state
        saveReplayButton.style.display = lastGameReplayAvailable ? 'inline-block' : 'none';
        loadLastReplayButton.disabled = !lastGameReplayAvailable;
    }

    overlayTitle.textContent = title;
    overlayMessage.textContent = message;

    // Reset buttons state based on context
    startButton.disabled = !audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA || loadingMessage.style.display === 'block' || !validatePatternSelection();
    startButton.style.display = loadedReplayData ? 'none' : 'inline-block';
    startReplayButton.style.display = loadedReplayData ? 'inline-block' : 'none';

    // Disable start button if settings are disabled (i.e., replay loaded)
     if (!settingsAreEnabled()) {
        startButton.disabled = true;
     }
}

// Helper function to check if settings are currently enabled
function settingsAreEnabled() {
    return !difficultySlider.disabled;
}

function handleKeyDown(event) {
    if (isReplaying) return; // Ignore input during replay
    if (controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = true;
    }
}

function handleKeyUp(event) {
    if (isReplaying) return; // Ignore input during replay
     if (controlScheme === 'wasd') {
        keys[event.key.toLowerCase()] = false;
    }
}

function handleMouseMove(event) {
    if (isReplaying) return; // Ignore input during replay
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
    if (isReplaying) return; // Ignore input during replay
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
        originalAudioFileName = file.name; // Store the original filename
        if (loadingMessage) loadingMessage.style.display = 'block';
        startButton.disabled = true;
        saveReplayButton.style.display = 'none';
        loadLastReplayButton.disabled = true; // Disable load last game when new audio is chosen
        lastGameReplayAvailable = false; // New audio invalidates last game replay context
        replayInfoDiv.style.display = 'none'; // Hide replay info if new audio is uploaded
        loadedReplayData = null; // Clear any loaded replay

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
                 startReplayButton.style.display = 'none'; // Ensure replay button is hidden
                 startButton.style.display = 'inline-block';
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
            originalAudioFileName = '';
            loadLastReplayButton.disabled = true; // Disable on error too
            lastGameReplayAvailable = false;
        }
    } else {
        startButton.disabled = true;
        if (overlayMessage) overlayMessage.textContent = "Upload an audio file and press Start!";
        originalAudioFileName = '';
        loadLastReplayButton.disabled = true; // Disable if no file selected
        lastGameReplayAvailable = false;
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

    // Disable replay load buttons if settings are disabled (e.g., during game/replay)
    const replayLoadLabel = document.querySelector('label[for="replay-upload"]');
    if (replayLoadLabel) {
        replayLoadLabel.style.pointerEvents = enabled ? 'auto' : 'none';
        replayLoadLabel.style.opacity = enabled ? '1' : '0.5';
    }
    // Also disable 'Load Last Game' button when settings are off (e.g., replay loaded from file)
    if (loadLastReplayButton) {
        loadLastReplayButton.style.pointerEvents = enabled ? 'auto' : 'none';
         loadLastReplayButton.style.opacity = enabled ? '1' : '0.5';
         // Re-enable loadLastReplayButton only if settings are enabled AND a last game replay is available
         if(enabled) {
            loadLastReplayButton.disabled = !lastGameReplayAvailable;
         } else {
            loadLastReplayButton.disabled = true;
         }

    }
    // Disable audio upload too
    const audioUploadLabel = document.querySelector('label[for="audio-upload"]');
     if (audioUploadLabel) {
        audioUploadLabel.style.pointerEvents = enabled ? 'auto' : 'none';
        audioUploadLabel.style.opacity = enabled ? '1' : '0.5';
    }

     // Show/hide save button based on last game availability and if settings are enabled
     if (saveReplayButton) {
        saveReplayButton.style.display = (enabled && lastGameReplayAvailable) ? 'inline-block' : 'none';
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

// --- Replay Handling ---

function initializeReplayRecording() {
    currentReplayRecording = {
        version: 1,
        initialSettings: {
            baseDifficulty: setting_baseDifficulty,
            bulletDensity: setting_bulletDensity,
            patternComplexity: setting_patternComplexity,
            startHealth: setting_startHealth,
            regenMultiplier: setting_regenMultiplier,
            controlScheme: controlScheme,
            enabledPatterns: [...enabledPatternNames],
            MAX_HEALTH: MAX_HEALTH,
        },
        audioFileName: originalAudioFileName || 'Unknown',
        frames: [],
        duration: 0, // Initialize duration
        replayFileName: 'Last Played Game' // Default name for this recording
    };
    lastRecordedFrameTime = -1;
    lastGameReplayAvailable = false; // Mark as not available until finalized
    loadLastReplayButton.disabled = true; // Disable button while recording
    saveReplayButton.style.display = 'none'; // Hide save button while recording
    console.log("Initialized replay recording for:", currentReplayRecording.audioFileName);
}

function recordReplayFrame(elapsedTime) {
    if (!currentReplayRecording || !player || !boss || elapsedTime <= lastRecordedFrameTime + RECORD_FRAME_INTERVAL) {
        return; // Don't record if not initialized, objects missing, or too soon since last frame
    }

    currentReplayRecording.frames.push({
        time: elapsedTime,
        playerPos: { x: player.position.x, y: player.position.y },
        bossPos: { x: boss.position.x, y: boss.position.y },
        health: playerHealth,
        // We could add audio intensity here if needed for visual effects during replay
        // intensity: smoothedIntensity,
        // bass: smoothedBass,
    });
    lastRecordedFrameTime = elapsedTime;
}

function finalizeReplayRecording() {
    if (currentReplayRecording && currentReplayRecording.frames.length > 0) {
        const lastFrame = currentReplayRecording.frames[currentReplayRecording.frames.length - 1];
        currentReplayRecording.duration = lastFrame ? lastFrame.time : 0;
        console.log(`Finalized replay recording. Duration: ${currentReplayRecording.duration.toFixed(2)}s, Frames: ${currentReplayRecording.frames.length}`);
        lastGameReplayAvailable = true; // Mark the last game as available
        // Buttons will be updated by showOverlay called from stopGame
    } else {
        console.log("No replay data recorded or recording empty.");
        currentReplayRecording = null; // Discard empty recording
        lastGameReplayAvailable = false;
        // Buttons will be updated by showOverlay called from stopGame
    }
}

function downloadReplay() {
    if (!currentReplayRecording || currentReplayRecording.frames.length === 0 || !lastGameReplayAvailable) {
        alert("No replay data available from the last game to save.");
        return;
    }

    const jsonData = JSON.stringify(currentReplayRecording, null, 2); // Pretty print JSON
    const blob = new Blob([jsonData], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const timestamp = new Date().toISOString().replace(/[:.-]/g, '').slice(0, -4); // Basic timestamp YYYYMMDDTHHMMSS
    const safeAudioName = (currentReplayRecording.audioFileName || 'unknown').replace(/[^a-z0-9]/gi, '_').toLowerCase();
    a.download = `audioboss_${safeAudioName}_${timestamp}.json`;
    a.href = url;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    console.log("Replay saved.");
}

function handleReplayUpload(event) {
    const file = event.target.files[0];
    if (!file) return;

    replayLoadingMessage.style.display = 'block';
    replayInfoDiv.style.display = 'none';
    startButton.disabled = true;
    startButton.style.display = 'none';
    startReplayButton.style.display = 'none';
    saveReplayButton.style.display = 'none'; // Hide save button when loading replay
    loadLastReplayButton.disabled = true; // Disable load last game button
    setSettingsEnabled(false); // Disable settings while loading/loaded

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            // Basic validation
            if (data && data.version && data.initialSettings && data.frames && Array.isArray(data.frames)) {
                loadedReplayData = data;
                loadedReplayData.replayFileName = file.name; // Store filename in loaded data
                replayFilenameSpan.textContent = file.name;
                replaySongnameSpan.textContent = data.audioFileName || 'Unknown';
                const duration = data.duration || (data.frames.length > 0 ? data.frames[data.frames.length - 1].time : 0);
                replayDurationSpan.textContent = duration.toFixed(2);

                console.log("Replay loaded:", file.name, "Song:", data.audioFileName);
                replayLoadingMessage.style.display = 'none';
                showOverlay("Replay Ready"); // Update overlay to show replay info and start button
            } else {
                throw new Error("Invalid replay file format.");
            }
        } catch (error) {
            console.error("Error loading or parsing replay file:", error);
            alert(`Error loading replay: ${error.message}. Please select a valid replay JSON file.`);
            replayLoadingMessage.style.display = 'none';
            loadedReplayData = null;
            showOverlay(); // Reset overlay to default state
            loadLastReplayButton.disabled = !lastGameReplayAvailable; // Re-enable if available
        }
    };
    reader.onerror = (e) => {
        console.error("Error reading file:", e);
        alert("Error reading the replay file.");
        replayLoadingMessage.style.display = 'none';
        loadedReplayData = null;
        showOverlay(); // Reset overlay to default state
        loadLastReplayButton.disabled = !lastGameReplayAvailable; // Re-enable if available
    };
    reader.readAsText(file);
     // Clear the input value so the same file can be loaded again if needed after an error
    replayUpload.value = null;
}

// New handler for the "Load Last Game" button
function handleLoadLastReplay() {
    if (!currentReplayRecording || !currentReplayRecording.frames || currentReplayRecording.frames.length === 0) {
        alert("No replay data available from the last game.");
        console.warn("Attempted to load last replay, but none available.");
        return;
    }

     // Check if the audio for the last replay is still loaded
    if (!audioPlayer.src || !originalAudioFileName || (currentReplayRecording.audioFileName !== 'Unknown' && originalAudioFileName !== currentReplayRecording.audioFileName)) {
         alert(`Audio for the last game replay (${currentReplayRecording.audioFileName || 'Unknown'}) is not currently loaded. Please upload it first.`);
         console.warn("Audio mismatch for last game replay.");
         // Keep the button enabled, but don't proceed
         return;
     }


    console.log("Loading replay data from last game played.");
    loadedReplayData = currentReplayRecording; // Use the existing recording data

    // Update the info display
    replayFilenameSpan.textContent = "Last Played Game";
    replaySongnameSpan.textContent = loadedReplayData.audioFileName || 'Unknown';
    const duration = loadedReplayData.duration || 0;
    replayDurationSpan.textContent = duration.toFixed(2);

    // Reset file input visually
    replayUpload.value = null;

    // Update overlay state
    showOverlay("Replay Ready"); // This will show replay info, buttons, and disable settings
}

function resetGameState() {
    console.log("Resetting game state...");

    gameRunning = false;
    isReplaying = false; // Ensure replay mode is off by default
    replayFrameIndex = 0;
    lastReplayFrameTime = 0;
    replayStartTime = 0;
    // Don't clear loadedReplayData here, startGame will handle it
    // Don't clear currentReplayRecording or lastGameReplayAvailable here, new game start handles it

    playerHealth = MAX_HEALTH; // Reset to potentially modified MAX_HEALTH
    startTime = 0;
    lastFrameTime = 0; 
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
    currentBulletPattern = enabledPatternNames.length > 0 ? enabledPatternNames[0] : 'randomSpread';
    spiralAngle = 0;
    wallDirection = Math.random() > 0.5 ? 1 : -1;

    cameraShakeDuration = 0;
    cameraShakeIntensity = 0;
    cameraShakeStartTime = 0;
    camera.position.copy(originalCameraPos);

    Object.keys(keys).forEach(key => keys[key] = false);
    mousePosition.set(0, 0);

    // Reset audio player position
    if (audioPlayer) {
        audioPlayer.currentTime = 0;
        console.log("Audio player time reset to 0 in resetGameState.");
    } else {
        console.warn("Audio player not found during resetGameState.");
    }

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    updateHealthVisuals();
}

function startGame(startInReplayMode = false) {
    isReplaying = startInReplayMode;
    lastGameReplayAvailable = false; // Assume a new game/replay invalidates the *previous* one until finalized

    if (isReplaying) {
        if (!loadedReplayData) {
            console.error("Attempted to start replay, but no replay data loaded.");
            alert("No replay data loaded. Please load a replay file or the last game replay first.");
            showOverlay(); // Show default overlay
            return;
        }
        // Check audio for the specific replay being loaded
        if (!audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA || (loadedReplayData.audioFileName !== 'Unknown' && originalAudioFileName !== loadedReplayData.audioFileName)) {
            console.error("Audio not ready for replay or mismatch.");
             alert(`Audio for the selected replay (${loadedReplayData.audioFileName || 'Unknown'}) is not loaded or doesn't match. Please upload the correct audio file: ${loadedReplayData.audioFileName || 'Unknown'}`);
             // Go back to the replay ready state without starting
             loadedReplayData.replayFileName = loadedReplayData.replayFileName || 'Loaded Replay'; // Ensure name exists
             showOverlay("Replay Ready");
             return;
        }
        console.log("Starting replay for:", loadedReplayData.replayFileName);
        // Apply settings from replay file (for visual consistency if needed)
        applySettingsFromReplay(loadedReplayData.initialSettings);
        MAX_HEALTH = loadedReplayData.initialSettings.MAX_HEALTH || 100; // Use health from replay
        currentReplayRecording = null; // Ensure we don't record during replay
        saveReplayButton.style.display = 'none';
        loadLastReplayButton.disabled = true; // Disable load last game during replay

    } else { // Starting a new game
         if (!audioPlayer.src || audioPlayer.readyState < audioPlayer.HAVE_METADATA) {
            console.error("Audio not ready.");
            if (overlayMessage) overlayMessage.textContent = "Audio not loaded. Please upload a file.";
            showOverlay();
            return;
        }
        // ... existing audio context checks ...

        readAndApplySettings(); // Read settings from UI
        if (enabledPatternNames.length === 0) {
            // ... error handling ...
            return;
        }
        console.log("Starting new game with control scheme:", controlScheme);
        initializeReplayRecording(); // Start recording (this sets lastGameReplayAvailable = false)
        loadedReplayData = null; // Clear any previously loaded replay
        loadLastReplayButton.disabled = true; // Disable during new game
        saveReplayButton.style.display = 'none'; // Hide save button during new game
    }

    setSettingsEnabled(false); // Disable settings during game/replay
    overlay.style.display = 'none';
    gameContainer.style.display = 'block';
    onWindowResize();

    resetGameState(); // Reset core game variables AFTER deciding mode
    playerHealth = MAX_HEALTH; // Ensure health is correct based on mode

    gameRunning = true;
    startTime = performance.now();
    replayStartTime = startTime; // Also track start for replay timing
    lastRegenTime = startTime;
    replayFrameIndex = 0; // Start replay from beginning
    lastReplayFrameTime = 0;

    if (audioPlayer) {
        audioPlayer.currentTime = 0;
        console.log("Ensuring audio starts from 0 before play().");
    }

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

// --- Health and Visuals ---

function updateHealthVisuals() {
    if (!gameContainer || !playerHealthDisplay) return;

    // Update health text
    playerHealthDisplay.textContent = Math.max(0, Math.round(playerHealth)).toString();

    // Calculate health percentage (ensure health doesn't go below 0 for calculation)
    const healthPercentage = Math.max(0, playerHealth) / MAX_HEALTH;

    // Calculate vignette intensity based on health loss
    // More health loss = more intense vignette
    const healthLossFactor = 1 - healthPercentage; // 0 = full health, 1 = zero health

    // Map health loss to vignette parameters
    // Adjust these values to fine-tune the effect
    const maxBlur = 100; // Max blur in pixels at zero health
    const maxSpread = 80; // Max spread in pixels at zero health
    const maxAlpha = 0.75; // Max opacity at zero health

    const currentBlur = (maxBlur * healthLossFactor).toFixed(1);
    const currentSpread = (maxSpread * healthLossFactor).toFixed(1);
    const currentAlpha = (maxAlpha * healthLossFactor).toFixed(2);

    // Apply styles via CSS variables
    gameContainer.style.setProperty('--vignette-blur', `${currentBlur}px`);
    gameContainer.style.setProperty('--vignette-spread', `${currentSpread}px`);
    gameContainer.style.setProperty('--vignette-alpha', currentAlpha);

     // Optional: Change player color briefly on hit
     if (player && player.userData.hitTimer > 0) {
         player.material.color.set(PLAYER_COLOR_HIT);
         player.userData.hitTimer -= 16; // Decrease timer (assuming ~60fps)
     } else if (player && player.material.color.getHex() !== PLAYER_COLOR_NORMAL) {
         player.material.color.set(PLAYER_COLOR_NORMAL);
     }
}

function applySettingsFromReplay(settings) {
    if (!settings) return;
    console.log("Applying settings from replay data:", settings);

    // Update internal game variables (used during the replay)
    setting_baseDifficulty = settings.baseDifficulty ?? 1.0;
    setting_bulletDensity = settings.bulletDensity ?? 1.0;
    setting_patternComplexity = settings.patternComplexity ?? 1.0;
    setting_startHealth = settings.startHealth ?? 100;
    setting_regenMultiplier = settings.regenMultiplier ?? 1.0;
    controlScheme = settings.controlScheme ?? 'wasd'; // Control scheme might not matter much for replay itself
    enabledPatternNames = settings.enabledPatterns ?? ['randomSpread']; // Use patterns from replay
    MAX_HEALTH = settings.MAX_HEALTH ?? 100; // CRUCIAL: Use MAX_HEALTH from replay

    // Optionally update UI display elements (though they are disabled)
    difficultySlider.value = setting_baseDifficulty;
    difficultyValueSpan.textContent = setting_baseDifficulty.toFixed(1);
    bulletDensitySlider.value = setting_bulletDensity;
    bulletDensityValueSpan.textContent = setting_bulletDensity.toFixed(1);
    patternComplexitySlider.value = setting_patternComplexity;
    patternComplexityValueSpan.textContent = setting_patternComplexity.toFixed(1);
    startHealthSlider.value = setting_startHealth;
    startHealthValueSpan.textContent = setting_startHealth;
    regenRateSlider.value = setting_regenMultiplier;
    regenRateValueSpan.textContent = setting_regenMultiplier.toFixed(1);

    controlSchemeRadios.forEach(radio => {
        radio.checked = radio.value === controlScheme;
    });

    availablePatterns.forEach(pattern => {
         const checkbox = document.getElementById(`pattern-${pattern.name}`);
         const isEnabledInReplay = enabledPatternNames.includes(pattern.name);
         pattern.enabled = isEnabledInReplay; // Update internal state
         if(checkbox) checkbox.checked = isEnabledInReplay; // Update UI state
    });
}

// --- Game Loop ---
function gameLoop(currentTime) {
    if (!gameRunning && !isReplaying) {
        console.log("Game loop called but game not running/replaying.");
        return;
    }

    animationFrameId = requestAnimationFrame(gameLoop);
    const deltaTime = (currentTime - lastFrameTime) / 1000; // Time in seconds
    lastFrameTime = currentTime;

    // Avoid large deltaTime steps if tab was inactive
    if (deltaTime > 0.5) {
        console.warn("Large deltaTime detected, skipping frame:", deltaTime);
        return;
    }

    const elapsedTime = (currentTime - startTime) / 1000; // Elapsed game time in seconds

    // --- Replay Update ---
    if (isReplaying) {
        updateReplay(currentTime);
    } else {
    // --- Live Game Update ---
        // Record frame *before* updates if recording
        if (currentReplayRecording) {
            recordReplayFrame(elapsedTime);
        }

        // Update based on controls/audio
        updatePlayer(deltaTime);
        updateBoss(deltaTime, elapsedTime);
        updateBullets(deltaTime, elapsedTime); // Pass elapsed time for difficulty scaling
        updateCamera(deltaTime);
        updateLighting(deltaTime, elapsedTime);

        // Check collisions
        checkCollisions();

        // Update health regeneration
        updateRegeneration(currentTime);

        // Update UI
        timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
        // Intensity display updated in updateLighting/updateBoss where it's calculated
        // updateHealthVisuals(); // Call every frame might be overkill, call on change instead
    }

    // Always render
    renderer.render(scene, camera);
}

// --- Update Functions ---

function updatePlayer(deltaTime) {
    if (!player || isReplaying) return; // Don't update player based on input during replay

    const moveSpeed = 5;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const minX = -frustumWidth / 2 + PLAYER_RADIUS;
    const maxX = frustumWidth / 2 - PLAYER_RADIUS;
    const minY = camera.bottom + PLAYER_RADIUS;
    const maxY = camera.top - PLAYER_RADIUS;

    if (controlScheme === 'wasd') {
        let moveX = 0;
        let moveY = 0;

        if (keys['a'] || keys['arrowleft']) moveX -= 1;
        if (keys['d'] || keys['arrowright']) moveX += 1;
        if (keys['w'] || keys['arrowup']) moveY += 1;
        if (keys['s'] || keys['arrowdown']) moveY -= 1;

        // Normalize diagonal movement
        const length = Math.sqrt(moveX * moveX + moveY * moveY);
        if (length > 0) {
            moveX = (moveX / length) * moveSpeed * deltaTime;
            moveY = (moveY / length) * moveSpeed * deltaTime;
        }

        player.position.x += moveX;
        player.position.y += moveY;

    } else if (controlScheme === 'mouse') {
        // Smoothly interpolate player position towards the mouse target world position
        const lerpFactor = Math.min(1, deltaTime * 10); // Adjust 10 for faster/slower follow
        player.position.lerp(mouseTargetWorldPosition, lerpFactor);
    }

    // Clamp player position to screen bounds
    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));

     // Update player visuals (like hit effect cooldown) - Moved inside updateHealthVisuals
     // updateHealthVisuals(); // Call here if needed every frame, but better on change
}

function updateBoss(deltaTime, elapsedTime) {
    if (!boss) return;

     // Get intensity (using a placeholder or simplified version if getAudioIntensity isn't fully reliable yet)
    const { smoothedIntensity, smoothedBass, smoothedMid, smoothedHigh } = getAudioIntensity();
    const normalizedIntensity = Math.min(1, smoothedIntensity / 150); // Normalize intensity (adjust 150 as needed)

    // --- Movement ---
    // Smooth horizontal oscillation based on time and maybe intensity
    const oscillationSpeed = 0.5 + normalizedIntensity * 0.5; // Faster oscillation with higher intensity
    const oscillationRange = 3 + normalizedIntensity * 2; // Wider range with higher intensity
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const maxBossX = frustumWidth / 2 - boss.geometry.parameters.radius * boss.scale.x - 0.5; // Adjust bounds based on boss size

    boss.position.x = Math.sin(elapsedTime * oscillationSpeed) * Math.min(maxBossX, oscillationRange);
    boss.position.y = camera.top - 1.5 - Math.sin(elapsedTime * oscillationSpeed * 1.5 + Math.PI / 4) * 0.2; // Slight vertical bob

    // --- Rotation ---
    // Rotate based on time and maybe bass hits
    boss.rotation.x += deltaTime * (0.2 + smoothedBass * 0.01);
    boss.rotation.y += deltaTime * (0.3 + smoothedMid * 0.01);
    boss.rotation.z = Math.sin(elapsedTime * 1.5) * 0.1; // Gentle wobble

    // --- Pulsating Scale ---
    // Pulsate scale based on overall intensity
    const baseScale = 1.0;
    const pulseAmount = 0.15 * normalizedIntensity; // Scale pulse intensity with audio intensity
    const scaleFactor = baseScale + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + normalizedIntensity)) * pulseAmount;
    boss.scale.setScalar(scaleFactor);

    // --- Emissive Intensity ---
    // Make the boss glow more with higher intensity
    boss.material.emissiveIntensity = 0.1 + normalizedIntensity * 0.6 + Math.max(0, Math.sin(elapsedTime * 8) * 0.1 * smoothedHigh); // Base glow + intensity + high freq flicker

    // --- Color Shift (Subtle) ---
    // Slightly shift color towards white/yellow on high intensity
    const baseColor = BOSS_COLOR_BASE;
    const highIntensityColor = new THREE.Color(0xffcccc); // A lighter red/pinkish
    boss.material.color.lerpColors(baseColor, highIntensityColor, normalizedIntensity * 0.5); // Blend based on intensity
    boss.material.emissive.copy(boss.material.color); // Match emissive to base color

    // Update point light attached to boss
    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(boss.position.z + 2); // Keep light slightly in front
        bossLight.intensity = 0.5 + normalizedIntensity * 1.5 + Math.max(0, Math.sin(elapsedTime*5 + smoothedBass*5) * 0.5); // More intense light overall
        bossLight.color.copy(boss.material.color).lerp(new THREE.Color(0xffffff), 0.2); // Light color slightly whiter than boss
    }

     // Update intensity display
     if (intensityDisplay) {
        intensityDisplay.textContent = `${smoothedIntensity.toFixed(2)} (B:${smoothedBass.toFixed(1)} M:${smoothedMid.toFixed(1)} H:${smoothedHigh.toFixed(1)})`;
    }
}

function updateBullets(deltaTime, elapsedTime) {
     if (isReplaying) return; // Don't spawn new bullets during replay

    const { smoothedIntensity, smoothedBass, smoothedMid, smoothedHigh } = getAudioIntensity();
    const timeSinceStart = elapsedTime;

    // Difficulty Scaling: Increases over time, maxing out at MAX_DIFFICULTY_TIME
    const timeFactor = Math.min(1, timeSinceStart / MAX_DIFFICULTY_TIME);
    // Use a power scale to make difficulty increase faster initially or later
    difficultyFactor = Math.pow(timeFactor, DIFFICULTY_POWER_SCALE);

    // --- Pattern Switching ---
    const timeSincePatternChange = performance.now() - lastPatternChangeTime;
    // Base change interval + influenced by complexity setting
    const basePatternChangeInterval = 8000; // milliseconds (8 seconds base)
    const complexityFactor = (2.0 - setting_patternComplexity); // Higher complexity = shorter interval
    const patternChangeInterval = basePatternChangeInterval * complexityFactor * (1 - difficultyFactor * 0.3); // Interval shortens slightly as difficulty increases
    const intensityThresholdForChange = 50; // Don't change patterns during very quiet parts

    if (timeSincePatternChange > Math.max(3000, patternChangeInterval) && smoothedIntensity > intensityThresholdForChange) { // Min 3 seconds between changes
        changeBulletPattern(smoothedIntensity, difficultyFactor);
        lastPatternChangeTime = performance.now();
        console.log(`Changed pattern to: ${currentBulletPattern} at ${elapsedTime.toFixed(2)}s (Difficulty: ${difficultyFactor.toFixed(2)})`);
    }

    // --- Bullet Spawning ---
    const timeSinceLastSpawn = performance.now() - lastBulletSpawnTime;
    // Base spawn rate + difficulty + density setting + current intensity
    const baseSpawnInterval = 150; // milliseconds (lower = more frequent)
    const densityFactor = (2.0 - setting_bulletDensity); // Higher density = shorter interval
    const spawnInterval = baseSpawnInterval * densityFactor / (1 + difficultyFactor * 2 + smoothedIntensity * 0.01); // Gets much faster with difficulty/intensity

    if (timeSinceLastSpawn > Math.max(25, spawnInterval)) { // Max spawn rate capped (e.g., ~40fps)
        executeBulletPattern(smoothedIntensity, smoothedBass, smoothedMid, smoothedHigh, difficultyFactor);
        lastBulletSpawnTime = performance.now();
    }

    // --- Update Existing Bullets ---
    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        bullet.position.addScaledVector(bullet.userData.velocity, deltaTime);
        bullet.userData.lifetime -= deltaTime;

        // Update shader time uniform if it exists
        if (bullet.material.uniforms && bullet.material.uniforms.time) {
            bullet.material.uniforms.time.value += deltaTime;
        }

        // Remove bullets that are off-screen or expired
        const aspect = renderer.domElement.width / renderer.domElement.height;
        const frustumHeight = camera.top - camera.bottom;
        const frustumWidth = frustumHeight * aspect;
        const offScreenMargin = 2.0; // Allow bullets to go slightly off-screen before removing

        if (bullet.userData.lifetime <= 0 ||
            bullet.position.x < -frustumWidth / 2 - offScreenMargin || bullet.position.x > frustumWidth / 2 + offScreenMargin ||
            bullet.position.y < camera.bottom - offScreenMargin || bullet.position.y > camera.top + offScreenMargin)
         {
            scene.remove(bullet);
             if (bullet.geometry) bullet.geometry.dispose();
             if (bullet.material) bullet.material.dispose();
             // Dispose shader uniforms if applicable
              if (bullet.material.uniforms) {
                 Object.values(bullet.material.uniforms).forEach(uniform => {
                     if (uniform.value && typeof uniform.value.dispose === 'function') {
                         uniform.value.dispose();
                     }
                 });
             }
            bullets.splice(i, 1);
        }
    }
}

function checkCollisions() {
    if (!player || bullets.length === 0 || isReplaying) return;

    const playerWorldPos = player.position;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        const distanceSq = playerWorldPos.distanceToSquared(bullet.position);
        const collisionRadiusSq = Math.pow(PLAYER_RADIUS + bullet.userData.radius, 2);

        if (distanceSq < collisionRadiusSq) {
            // Collision detected
            scene.remove(bullet);
            if (bullet.geometry) bullet.geometry.dispose();
            if (bullet.material) bullet.material.dispose();
             // Dispose shader uniforms if applicable
              if (bullet.material.uniforms) {
                 Object.values(bullet.material.uniforms).forEach(uniform => {
                     if (uniform.value && typeof uniform.value.dispose === 'function') {
                         uniform.value.dispose();
                     }
                 });
             }
            bullets.splice(i, 1);

            // Apply damage (can be adjusted based on bullet type later)
            const damage = 10; // Example base damage
            playerHealth -= damage;
            console.log(`Hit! Health: ${playerHealth}`);

            // Trigger camera shake
            triggerCameraShake(0.15, 150); // Intensity 0.15, Duration 150ms

            // Trigger player hit visual effect
            player.userData.hitTimer = PLAYER_HIT_DURATION; // Set timer for visual effect

            // Update health display and vignette
            updateHealthVisuals();


            // Check for game over
            if (playerHealth <= 0) {
                stopGame("Game Over");
                break; // Stop checking collisions after game over
            }
        }
    }
}

function updateRegeneration(currentTime) {
     if (isReplaying || setting_regenMultiplier <= 0) return; // No regen during replay or if multiplier is 0

    const timeSinceLastRegen = currentTime - lastRegenTime;
    const regenInterval = PLAYER_REGEN_INTERVAL / setting_regenMultiplier; // Faster regen with higher multiplier

    if (playerHealth < MAX_HEALTH && timeSinceLastRegen >= regenInterval) {
        playerHealth += PLAYER_REGEN_RATE;
        playerHealth = Math.min(playerHealth, MAX_HEALTH); // Cap at max health
        lastRegenTime = currentTime; // Reset timer
        console.log(`Regen! Health: ${playerHealth}`);
        updateHealthVisuals(); // Update display and vignette
    }
}

// --- Replay Update Logic ---
function updateReplay(currentTime) {
    if (!loadedReplayData || !player || !boss) return;

    const replayElapsedTime = (currentTime - replayStartTime) / 1000;

    // Find the current frame based on elapsed time
    while (replayFrameIndex < loadedReplayData.frames.length - 1 &&
           loadedReplayData.frames[replayFrameIndex + 1].time <= replayElapsedTime) {
        replayFrameIndex++;
    }

    // Find the target frame (next frame) for interpolation
    const currentFrame = loadedReplayData.frames[replayFrameIndex];
    const nextFrame = loadedReplayData.frames[Math.min(replayFrameIndex + 1, loadedReplayData.frames.length - 1)];

    if (!currentFrame) {
        console.warn("Replay ended or current frame invalid.");
        stopGame("Replay Finished"); // Or handle differently
        return;
    }

    // Calculate interpolation factor (alpha) between current and next frame
    let alpha = 0;
    if (nextFrame && currentFrame.time < nextFrame.time) {
        alpha = (replayElapsedTime - currentFrame.time) / (nextFrame.time - currentFrame.time);
        alpha = Math.max(0, Math.min(1, alpha)); // Clamp alpha between 0 and 1
    } else if (replayElapsedTime >= currentFrame.time) {
        alpha = 1; // If it's the last frame or times are the same, snap to current/next
    }

    // Interpolate player position
    if (currentFrame.playerPos && nextFrame.playerPos) {
        player.position.x = THREE.MathUtils.lerp(currentFrame.playerPos.x, nextFrame.playerPos.x, alpha);
        player.position.y = THREE.MathUtils.lerp(currentFrame.playerPos.y, nextFrame.playerPos.y, alpha);
    } else if (currentFrame.playerPos) {
         player.position.x = currentFrame.playerPos.x; // Snap if no next frame pos
         player.position.y = currentFrame.playerPos.y;
    }

    // Interpolate boss position (if recorded - might need to add this to recording)
    // For now, just run the normal boss update logic based on replay time for visual consistency
    updateBoss(0, replayElapsedTime); // Update boss visuals based on replay time (deltaTime 0)

    // Update health directly from frame data (or interpolate if desired)
    playerHealth = currentFrame.health !== undefined ? currentFrame.health : playerHealth;
    updateHealthVisuals(); // Update display and vignette based on replay health

    // Update UI based on replay time
    timeSurvivedDisplay.textContent = replayElapsedTime.toFixed(2);
     // Update intensity display based on *current* audio analysis during replay for visual effects
     const { smoothedIntensity } = getAudioIntensity();
     if (intensityDisplay) intensityDisplay.textContent = smoothedIntensity.toFixed(2);

    // Stop replay if we've reached or passed the recorded duration
    if (loadedReplayData.duration && replayElapsedTime >= loadedReplayData.duration) {
        console.log("Replay duration reached.");
        // Snap to final frame state before stopping
        const finalFrame = loadedReplayData.frames[loadedReplayData.frames.length - 1];
        if (finalFrame) {
            if(finalFrame.playerPos) player.position.set(finalFrame.playerPos.x, finalFrame.playerPos.y, player.position.z);
            playerHealth = finalFrame.health !== undefined ? finalFrame.health : playerHealth;
            updateHealthVisuals();
        }
        stopGame("Replay Finished");
    } else if (replayFrameIndex >= loadedReplayData.frames.length - 1 && alpha >= 1) {
         // Also stop if we've processed the last frame and interpolation is complete
         console.log("Reached end of replay frames.");
         stopGame("Replay Finished");
    }
}

function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    const wasRunning = gameRunning;
    const wasReplaying = isReplaying; // Capture if we were replaying before stopping

    if (!wasRunning && !wasReplaying) { // Check if it wasn't running OR replaying
        console.log("stopGame called but game/replay already stopped.");
        // Ensure overlay is shown correctly even if called multiple times
        const lastRecordedTime = currentReplayRecording?.duration?.toFixed(2) ?? null;
        const loadedReplayTime = loadedReplayData?.duration?.toFixed(2) ?? null;
        showOverlay(reason, loadedReplayTime ?? lastRecordedTime); // Show overlay with appropriate time
        return;
    }

    gameRunning = false;
    // isReplaying = false; // Set isReplaying to false later in the function

    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    if (audioPlayer) {
        if (!audioPlayer.paused) {
            audioPlayer.pause();
            // Don't reset currentTime here, allow it to stay where it stopped
            // audioPlayer.currentTime = 0; // REMOVED - reset happens in startGame/resetGameState
            console.log("Audio paused in stopGame.");
        }
    } else {
        console.warn("Audio player not found during stopGame.");
    }

    let finalTime = null;
    if (!wasReplaying && wasRunning && startTime) { // If it was a live game
        finalTime = ((performance.now() - startTime) / 1000).toFixed(2);
        finalizeReplayRecording(); // Finalize and potentially enable save/load last buttons
    } else if (wasReplaying && loadedReplayData) { // If it was a replay
         finalTime = loadedReplayData.duration?.toFixed(2) ?? ((performance.now() - replayStartTime) / 1000).toFixed(2);
         reason = reason === "Game Over" ? "Replay Finished" : reason; // Adjust reason if it was a replay
    }

    // Show overlay - This function now handles showing/enabling the replay buttons based on lastGameReplayAvailable
     showOverlay(reason, finalTime);

    isReplaying = false; // Ensure replay mode is definitely off after stopping and showing overlay

    // Reset visual stats
    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    updateHealthVisuals(); // Reset vignette etc.
}

init(); // Initialize the application