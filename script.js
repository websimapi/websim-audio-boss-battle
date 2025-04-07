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
let startTime;
let lastFrameTime = 0;
let animationFrameId;
let playerHealth = 100;
let MAX_HEALTH = 100;
let controlScheme = 'wasd';
let mousePosition = new THREE.Vector2();
let mouseTargetWorldPosition = new THREE.Vector3();
let ambientLight, bossLight;
let backgroundPlane, backgroundMaterial;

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

// --- Background Shader Code ---
const backgroundVertexShader = `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
    }
`;

const backgroundFragmentShader = `
    uniform vec2 u_resolution;
    uniform float u_time;
    uniform float u_intensity;
    uniform float u_bass;
    uniform float u_treble;
    uniform float u_lowMid;
    uniform float u_highMid;
    uniform float u_difficulty;

    varying vec2 vUv;

    float random(vec2 st) {
        return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
    }

    float noise(vec2 st) {
        vec2 i = floor(st);
        vec2 f = fract(st);

        float a = random(i);
        float b = random(i + vec2(1.0, 0.0));
        float c = random(i + vec2(0.0, 1.0));
        float d = random(i + vec2(1.0, 1.0));

        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }

    float fbm(vec2 st) {
        float value = 0.0;
        float amplitude = 0.6;
        float frequency = 0.0;

        float baseFrequency = 1.8 + u_intensity * 1.5 + u_difficulty * 0.5;

        for (int i = 0; i < 5; i++) {
            frequency = baseFrequency * pow(2.0, float(i));
            value += amplitude * noise(st * frequency);
            amplitude *= 0.5;
        }
        return value;
    }

    void main() {
        vec2 st = vUv * vec2(u_resolution.x / u_resolution.y, 1.0);

        float timeScaled = u_time * (0.15 + u_bass * 0.3);
        vec2 q = vec2(fbm(st + vec2(0.0, timeScaled * 0.8)),
                       fbm(st + vec2(timeScaled * 0.5, -timeScaled * 0.3)));

        float warpIntensity = 0.5 + u_intensity * 1.0 + u_bass * 0.8;
        vec2 r = vec2(fbm(st + q * warpIntensity + vec2(1.7, 9.2) + timeScaled * 0.2),
                       fbm(st + q * warpIntensity + vec2(8.3, 2.8) - timeScaled * 0.3));

        float noiseValue = fbm(st + r * (0.6 + u_lowMid * 0.4));

        float hueBase = 0.6;
        float hueShiftTreble = u_treble * 0.15;
        float hueShiftBass = -u_bass * 0.18;
        float finalHue = hueBase + hueShiftTreble + hueShiftBass;

        float saturation = 0.6 + u_intensity * 0.3 + u_lowMid * 0.1;
        float lightnessNoiseMod = noiseValue * 0.25;
        float lightnessPulse = pow(u_bass, 1.8) * 0.15 + pow(u_intensity, 2.0) * 0.1;
        float baseLightness = 0.05 + u_difficulty * 0.08;
        float finalLightness = clamp(baseLightness + lightnessNoiseMod + lightnessPulse, 0.02, 0.4);

        vec3 hslToRgb(float h, float s, float l) {
            h = mod(h, 1.0);
            vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
            return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
        }

        vec3 color = hslToRgb(finalHue, saturation, finalLightness);

        gl_FragColor = vec4(color, 1.0);
    }
`;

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
    renderer.autoClear = false;

    const backgroundGeometry = new THREE.PlaneGeometry(2, 2);
    backgroundMaterial = new THREE.ShaderMaterial({
        vertexShader: backgroundVertexShader,
        fragmentShader: backgroundFragmentShader,
        uniforms: {
            u_time: { value: 0.0 },
            u_resolution: { value: new THREE.Vector2(gameContainer.clientWidth, gameContainer.clientHeight) },
            u_intensity: { value: 0.0 },
            u_bass: { value: 0.0 },
            u_treble: { value: 0.0 },
            u_lowMid: { value: 0.0 },
            u_highMid: { value: 0.0 },
            u_difficulty: { value: 0.0 }
        },
        depthWrite: false,
        depthTest: false
    });
    backgroundPlane = new THREE.Mesh(backgroundGeometry, backgroundMaterial);
    backgroundPlane.frustumCulled = false;
    backgroundPlane.renderOrder = -1;

    ambientLight = new THREE.AmbientLight(0x404060, 1);
    scene.add(ambientLight);

    bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5);
    scene.add(bossLight);

    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16);
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.renderOrder = 1;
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
    boss.renderOrder = 1;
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

    if (backgroundMaterial) {
        backgroundMaterial.uniforms.u_resolution.value.set(containerWidth, containerHeight);
    }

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
            if (pattern) pattern.enabled = true;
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
    playerHealth = MAX_HEALTH;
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
    startTime = performance.now();
    lastRegenTime = startTime;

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
    const wasRunning = gameRunning;
    if (!gameRunning && !wasRunning) {
        console.log("stopGame called but game already stopped.");
        return;
    }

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
        audioPlayer.currentTime = 0;
        console.log("Audio player time reset to 0 in stopGame.");
    } else {
        console.warn("Audio player not found during stopGame.");
    }

    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    setSettingsEnabled(true);

    if (overlayMessage) {
        if (wasRunning && startTime) {
            const finalTime = ((performance.now() - startTime) / 1000).toFixed(2);
            overlayMessage.textContent = `${reason}! You survived for ${finalTime} seconds. Upload new audio or try again!`;
        } else {
            overlayMessage.textContent = `${reason}. Upload audio, choose controls, and click Start.`;
        }
    }

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    if (playerHealthDisplay) playerHealthDisplay.textContent = MAX_HEALTH.toString();
    updateHealthVisuals();
}

function getAudioIntensity() {
    if (!analyser || !dataArray || !gameRunning || !audioContext) {
        return { average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0 };
    }

    analyser.getByteFrequencyData(dataArray);

    const bufferLength = analyser.frequencyBinCount;
    const sampleRate = audioContext.sampleRate || 44100;
    const binWidth = sampleRate / analyser.fftSize;

    const bassEndHz = 250;
    const lowMidEndHz = 1000;
    const highMidEndHz = 4000;
    const trebleStartHz = 4000;

    const bassEndIndex = Math.min(bufferLength - 1, Math.max(1, Math.floor(bassEndHz / binWidth)));
    const lowMidStartIndex = bassEndIndex;
    const lowMidEndIndex = Math.min(bufferLength - 1, Math.floor(lowMidEndHz / binWidth));
    const highMidStartIndex = lowMidEndIndex;
    const highMidEndIndex = Math.min(bufferLength - 1, Math.floor(highMidEndHz / binWidth));
    const trebleStartIndex = highMidEndIndex;

    let bassSum = 0, lowMidSum = 0, highMidSum = 0, trebleSum = 0, overallSum = 0;

    for (let i = 0; i < bassEndIndex; i++) {
        bassSum += dataArray[i];
    }
    const bassAverage = bassEndIndex > 0 ? bassSum / bassEndIndex : 0;

    for (let i = lowMidStartIndex; i < lowMidEndIndex; i++) {
        lowMidSum += dataArray[i];
    }
    const lowMidAverage = lowMidEndIndex - lowMidStartIndex > 0 ? lowMidSum / (lowMidEndIndex - lowMidStartIndex) : 0;

    for (let i = highMidStartIndex; i < highMidEndIndex; i++) {
        highMidSum += dataArray[i];
    }
    const highMidAverage = highMidEndIndex - highMidStartIndex > 0 ? highMidSum / (highMidEndIndex - highMidStartIndex) : 0;

    for (let i = trebleStartIndex; i < bufferLength; i++) {
        trebleSum += dataArray[i];
    }
    const trebleAverage = bufferLength - trebleStartIndex > 0 ? trebleSum / (bufferLength - trebleStartIndex) : 0;

    for (let i = 0; i < bufferLength; i++) {
        overallSum += dataArray[i];
    }
    const overallAverage = bufferLength > 0 ? overallSum / bufferLength : 0;

    const NORM_BASS = 190;
    const NORM_LOW_MID = 170;
    const NORM_HIGH_MID = 160;
    const NORM_TREBLE = 150;
    const NORM_OVERALL = 150;

    const normalizedBass = Math.min(1, Math.max(0, bassAverage / NORM_BASS));
    const normalizedLowMid = Math.min(1, Math.max(0, lowMidAverage / NORM_LOW_MID));
    const normalizedHighMid = Math.min(1, Math.max(0, highMidAverage / NORM_HIGH_MID));
    const normalizedTreble = Math.min(1, Math.max(0, trebleAverage / NORM_TREBLE));
    const normalizedOverall = Math.min(1, Math.max(0, overallAverage / NORM_OVERALL));

    const overallIntensity = Math.min(1, Math.max(0,
        normalizedBass * 0.40 +
        normalizedLowMid * 0.30 +
        normalizedHighMid * 0.15 +
        normalizedTreble * 0.05 +
        normalizedOverall * 0.10
    ));

    return {
        average: normalizedOverall,
        bass: normalizedBass,
        lowMid: normalizedLowMid,
        highMid: normalizedHighMid,
        treble: normalizedTreble,
        overallIntensity: overallIntensity
    };
}

let smoothedIntensity = 0;
let smoothedBass = 0;
let smoothedTreble = 0;
let smoothedLowMid = 0;
let smoothedHighMid = 0;

function gameLoop(timestamp) {
    if (!gameRunning) return;

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = performance.now();
    const deltaTime = lastFrameTime > 0 ? (currentTime - lastFrameTime) / 1000 : 0;
    lastFrameTime = currentTime;

    const elapsedTime = startTime ? (currentTime - startTime) / 1000 : 0;

    const timeDifficulty = Math.min(1.0, Math.pow(elapsedTime / MAX_DIFFICULTY_TIME, DIFFICULTY_POWER_SCALE));
    const effectiveElapsedTime = elapsedTime * setting_baseDifficulty;
    const scaledTimeDifficulty = Math.min(1.0, Math.pow(effectiveElapsedTime / MAX_DIFFICULTY_TIME, DIFFICULTY_POWER_SCALE));
    difficultyFactor = scaledTimeDifficulty;
    difficultyFactor = Math.max(0, Math.min(1.5, difficultyFactor));

    const audioDataRaw = getAudioIntensity();
    const smoothingFactor = Math.min(1.0, deltaTime * 15);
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
    if (intensityDisplay) intensityDisplay.textContent = audioDataRaw.overallIntensity.toFixed(2);

    updatePlayer(deltaTime);
    updateBoss(audioData, elapsedTime, deltaTime);
    updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor);
    checkCollisions();
    updateEnvironment(audioData, elapsedTime, deltaTime);
    handleRegeneration(currentTime);
    updateHealthVisuals();

    applyCameraShake(currentTime);

    renderer.clear();

    renderer.render(backgroundPlane, camera);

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
        (treble - lowMid) * 0.08,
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

        const rotSpeedFactor = 0.4 + intensity * 1.8 + difficultyFactor * 0.6;
        boss.rotation.x = (boss.rotation.x + (0.006 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
        boss.rotation.y = (boss.rotation.y + (0.009 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
    }
}

function spawnBullet(audioData, spawnConfig, difficultyFactor) {
    if (!boss) return;

    const { overallIntensity: intensity, bass, lowMid, highMid, treble, average } = audioData;
    let bulletsToSpawn = 1;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    if (!boss || !boss.geometry.boundingSphere) return;

    const difficultyMultiplier = 1.0 + difficultyFactor * 1.2;
    const intensityMultiplier = 1.0 + intensity * 1.0;
    const densitySpawnMultiplier = setting_bulletDensity;

    const minBulletSizeBase = 0.06;
    const maxBulletSizeBase = 0.32;
    const sizeDifficultyBonus = difficultyFactor * 0.03;
    const minBulletSize = (minBulletSizeBase + sizeDifficultyBonus) * densitySpawnMultiplier;
    const maxBulletSize = (maxBulletSizeBase + sizeDifficultyBonus * 1.5) * densitySpawnMultiplier;

    const bulletSize = THREE.MathUtils.lerp(minBulletSize, maxBulletSize,
        bass * 0.4 + lowMid * 0.4 + intensity * 0.2
    );

    const hueVariance = 0.18;
    const hue = 0.0 + (treble - bass) * hueVariance;
    const saturation = 0.75 + (lowMid + highMid) * 0.25;
    const lightness = 0.5 + average * 0.15 + intensity * 0.1;
    const bulletColor = new THREE.Color().setHSL(
        (hue + 1.0) % 1.0,
        Math.min(1.0, saturation),
        Math.min(1.0, lightness)
    );

    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 16);
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 },
            u_intensity: { value: intensity },
            u_bass: { value: bass },
            u_treble: { value: treble }
        },
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform vec3 u_color;
            uniform float u_time;
            uniform float u_intensity;
            uniform float u_bass;
            uniform float u_treble;

            varying vec2 vUv;

            float random(vec2 st) {
                return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
            }

            float noise(vec2 st) {
                vec2 i = floor(st);
                vec2 f = fract(st);

                float a = random(i);
                float b = random(i + vec2(1.0, 0.0));
                float c = random(i + vec2(0.0, 1.0));
                float d = random(i + vec2(1.0, 1.0));

                vec2 u = f * f * (3.0 - 2.0 * f);
                return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
            }

            void main() {
                float dist = distance(vUv, vec2(0.5));

                float edgeFactor = 1.0 - smoothstep(0.46, 0.5, dist);
                if (edgeFactor < 0.001) discard;

                float coreGlow = pow(1.0 - smoothstep(0.0, 0.4, dist), 3.0);

                float pulseSpeed = 4.0 + u_bass * 12.0 + u_intensity * 4.0;
                float pulseMagnitude = 0.15 + u_bass * 0.4;
                float pulse = coreGlow * pulseMagnitude * (0.6 + sin(u_time * pulseSpeed) * 0.4 + cos(u_time * pulseSpeed * 0.7) * 0.1);

                float noiseFreq = 6.0 + u_treble * 20.0;
                float noiseSpeed = 0.6 + u_intensity * 1.2;
                float noiseVal = noise(vUv * noiseFreq + vec2(u_time * noiseSpeed, -u_time * noiseSpeed * 0.5));
                float noiseIntensity = pow(max(0.0, 1.0 - dist * 1.8), 2.5) * (0.1 + u_intensity * 0.3) * (0.5 + u_bass * 0.5);
                vec3 noiseColor = vec3(noiseVal * noiseIntensity);

                vec3 finalColor = u_color * (1.0 + coreGlow * 0.3);
                finalColor += vec3(pulse * 2.0);
                finalColor += noiseColor * vec3(1.1, 1.1, 1.2);

                float opacity = edgeFactor * (0.7 + u_intensity * 0.3) * (0.8 + coreGlow * 0.2);

                gl_FragColor = vec4(finalColor, opacity);
            }
        `,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);
    bullet.userData.radius = bulletSize;
    bullet.renderOrder = 2;

    bullet.position.copy(boss.position);
    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();
    const scaledOffsetY = (spawnConfig.offsetY !== undefined ? spawnConfig.offsetY : (-boss.geometry.boundingSphere.radius * 0.9)) * boss.scale.y;
    const scaledOffsetX = (spawnConfig.offsetX || 0) * boss.scale.x;
    bullet.position.x += scaledOffsetX;
    bullet.position.y += scaledOffsetY;

    let direction;
    if (spawnConfig.targetPlayer && player) {
        direction = new THREE.Vector3().subVectors(player.position, bullet.position);
        if (direction.lengthSq() > 0) {
            direction.normalize();
            const inaccuracy = (intensity * 0.4 + treble * 0.3) * Math.pow(difficultyFactor, 1.2) * (Math.PI / 10) * (Math.random() - 0.5);
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracy);
        } else {
            direction = new THREE.Vector3(0, -1, 0);
        }
    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

    if (spawnConfig.spread) {
        const spreadFactor = Math.max(0.3, 1.0 - difficultyFactor * 0.3);
        const spreadAngle = (Math.random() - 0.5) * spawnConfig.spread * spreadFactor * (1 + intensity * 0.2 + highMid * 0.4 + treble * 0.3);
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
    }
    if (spawnConfig.angleOffset) {
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
    }

    const baseSpeed = 2.8;
    const speedVariation = intensity * 2.5 + highMid * 1.0;
    const difficultySpeedBonus = difficultyFactor * 2.8;
    const densitySpeedFactor = 1.0 + (setting_bulletDensity - 1.0) * 0.1;
    const finalSpeed = (baseSpeed + speedVariation + difficultySpeedBonus + (spawnConfig.speedBonus || 0)) * densitySpeedFactor;

    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        damage: 5 + Math.floor(intensity * 5 + bass * 5 + lowMid * 3) + Math.floor(difficultyFactor * 4)
    };

    bullets.push(bullet);
    scene.add(bullet);
}

function updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid;
    const highMid = audioData.highMid;
    const treble = audioData.treble;
    const timeSinceLastSpawn = elapsedTime - (lastBulletSpawnTime || 0);
    const currentTime = performance.now() / 1000;

    const complexityIntervalMultiplier = 1.0 / Math.max(0.5, setting_patternComplexity);
    const patternChangeIntervalBase = Math.max(5, 12 - difficultyFactor * 5);
    const patternChangeInterval = patternChangeIntervalBase * complexityIntervalMultiplier;

    if (elapsedTime - (lastPatternChangeTime || 0) > patternChangeInterval && enabledPatternNames.length > 1) {
        const effectiveDifficultyForPatterns = difficultyFactor * setting_patternComplexity;

        let possibleNextPatterns = availablePatterns.filter(p =>
            enabledPatternNames.includes(p.name) &&
            p.name !== currentBulletPattern &&
            effectiveDifficultyForPatterns >= (p.minDifficulty ?? 0) &&
            intensity >= (p.minIntensity ?? 0)
        );

        possibleNextPatterns = possibleNextPatterns.filter(p => {
            if (p.requires === 'bass') return bass > 0.65;
            if (p.requires === 'mid') return lowMid > 0.6 || highMid > 0.5;
            return true;
        });

        if (possibleNextPatterns.length > 0) {
            const nextPatternMeta = possibleNextPatterns[Math.floor(Math.random() * possibleNextPatterns.length)];
            currentBulletPattern = nextPatternMeta.name;
            console.log(`Time: ${elapsedTime.toFixed(1)}s, Diff: ${difficultyFactor.toFixed(2)}, EffPatternDiff: ${effectiveDifficultyForPatterns.toFixed(2)}, Int: ${intensity.toFixed(2)}, Pattern: ${currentBulletPattern}`);
            lastPatternChangeTime = elapsedTime;
            if (currentBulletPattern === 'spiralOut') spiralAngle = 0;
            if (currentBulletPattern === 'wallSweep') wallDirection = Math.random() > 0.5 ? 1 : -1;
            if (currentBulletPattern === 'wave') { /* reset wave state if needed */ }
        } else {
            if (enabledPatternNames.includes('randomSpread') && currentBulletPattern !== 'randomSpread') {
                currentBulletPattern = 'randomSpread';
                console.log(`Time: ${elapsedTime.toFixed(1)}s, Falling back to randomSpread`);
                lastPatternChangeTime = elapsedTime;
            } else if (enabledPatternNames.length === 1 && enabledPatternNames[0] !== currentBulletPattern) {
                currentBulletPattern = enabledPatternNames[0];
                console.log(`Time: ${elapsedTime.toFixed(1)}s, Switching to only enabled pattern: ${currentBulletPattern}`);
                lastPatternChangeTime = elapsedTime;
            }
        }
    }

    const maxSpawnIntervalBase = 0.65;
    const minSpawnIntervalBase = 0.06;
    const difficultySpawnMultiplier = 1.0 - difficultyFactor * 0.7;
    const densityIntervalMultiplier = 1.0 / Math.max(0.5, setting_bulletDensity);
    const maxSpawnInterval = maxSpawnIntervalBase * difficultySpawnMultiplier * densityIntervalMultiplier;
    const minSpawnInterval = minSpawnIntervalBase * Math.max(0.45, difficultySpawnMultiplier) * densityIntervalMultiplier;

    const dynamicSpawnInterval = Math.max(minSpawnInterval, maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, 1.6));

    let shouldSpawn = false;
    if (timeSinceLastSpawn >= dynamicSpawnInterval) {
        shouldSpawn = true;
    }
    const activePatternMeta = availablePatterns.find(p => p.name === currentBulletPattern);
    if (activePatternMeta) {
        if (activePatternMeta.requires === 'bass' && bass > 0.7 && timeSinceLastSpawn > 0.08 && Math.random() > (0.5 - difficultyFactor * 0.3)) {
            shouldSpawn = true;
        } else if (activePatternMeta.requires === 'mid' && (lowMid > 0.6 || highMid > 0.5) && timeSinceLastSpawn > 0.08 && Math.random() > (0.4 - difficultyFactor * 0.3)) {
            shouldSpawn = true;
        } else if (currentBulletPattern === 'shotgun' && intensity > 0.6 && timeSinceLastSpawn > 0.25 && Math.random() > 0.3) {
            shouldSpawn = true;
        }
    }

    const baseMaxBullets = 380;
    const difficultyMaxBulletBonus = 200;
    const MAX_BULLETS = Math.floor((baseMaxBullets + difficultyFactor * difficultyMaxBulletBonus) * setting_bulletDensity);

    if (shouldSpawn && bullets.length < MAX_BULLETS && enabledPatternNames.length > 0) {
        if (enabledPatternNames.includes(currentBulletPattern)) {
            executeBulletPattern(currentBulletPattern, audioData, elapsedTime, deltaTime, difficultyFactor);
            lastBulletSpawnTime = elapsedTime;
        } else if (enabledPatternNames.length > 0) {
            currentBulletPattern = enabledPatternNames[Math.floor(Math.random() * enabledPatternNames.length)];
            console.warn("Current pattern was disabled, switching randomly to:", currentBulletPattern);
            lastPatternChangeTime = elapsedTime;
            executeBulletPattern(currentBulletPattern, audioData, elapsedTime, deltaTime, difficultyFactor);
            lastBulletSpawnTime = elapsedTime;
        }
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
        if (!bullet || !bullet.userData) continue;

        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        if (bullet.material instanceof THREE.ShaderMaterial) {
            bullet.material.uniforms.u_time.value = currentTime;
            bullet.material.uniforms.u_intensity.value = intensity;
            bullet.material.uniforms.u_bass.value = bass;
            bullet.material.uniforms.u_treble.value = treble;
        }

        if (bullet.position.x > removeX || bullet.position.x < -removeX ||
            bullet.position.y > removeY || bullet.position.y < removeYneg) {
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
            bullets.splice(i, 1);
        }
    }
}

function executeBulletPattern(patternName, audioData, elapsedTime, deltaTime, difficultyFactor) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid;
    const highMid = audioData.highMid;
    const treble = audioData.treble;
    let bulletsToSpawn = 1;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    if (!boss || !boss.geometry.boundingSphere) return;

    const difficultyMultiplier = 1.0 + difficultyFactor * 1.3;
    const intensityMultiplier = 1.0 + intensity * 1.1;
    const densitySpawnMultiplier = setting_bulletDensity;
    const complexityMultiplier = setting_patternComplexity;

    switch (patternName) {
        case 'randomSpread':
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.4
                }, difficultyFactor);
            }
            break;

        case 'targetedStream':
            bulletsToSpawn = Math.floor((1 + intensity * 1.5) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const streamSpread = Math.PI / (6 + intensity * 7 + difficultyFactor * 4 * complexityMultiplier);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: true,
                    spread: streamSpread,
                    speedBonus: (0.4 + intensity * 0.6 + highMid * 0.5) * (1.0 + difficultyFactor * 0.4)
                }, difficultyFactor);
            }
            break;

        case 'spiralOut':
            const spiralSpeed = (0.1 + intensity * 0.25 + highMid * 0.1 + treble * 0.1 + difficultyFactor * 0.15 * complexityMultiplier) * Math.PI * 2 / 60;
            bulletsToSpawn = Math.floor((1 + Math.floor(intensity * 2.5)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: -0.8 + difficultyFactor * 0.2,
                    offsetY: spiralOffsetY,
                    offsetX: 0
                }, difficultyFactor);
            }
            spiralAngle += spiralSpeed * (deltaTime * 60);
            if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2;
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
                const driftFactor = wallDirection * (0.08 + difficultyFactor * 0.15 * complexityMultiplier);
                const direction = new THREE.Vector3(driftFactor, -1, 0).normalize();
                spawnBullet(audioData, {
                    offsetX: offsetX,
                    offsetY: wallOffsetY,
                    direction: direction,
                    speedBonus: wallSpeedBonus
                }, difficultyFactor);
            }
            if (Math.random() < (0.03 + difficultyFactor * 0.05 * complexityMultiplier)) {
                wallDirection *= -1;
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
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: pulseSpeedBonus,
                    offsetY: pulseOffsetY,
                    offsetX: 0
                }, difficultyFactor);
            }
            shakeCamera((bass * 0.15 + difficultyFactor * 0.06), 130);
            break;

        case 'midBurst':
            if (lowMid < 0.5 && highMid < 0.4) break;
            bulletsToSpawn = Math.floor((2 + Math.floor(lowMid * 4 + highMid * 3)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(2, bulletsToSpawn);
            const burstSpread = Math.PI / (2.5 + difficultyFactor * 2 * complexityMultiplier);
            const burstSpeedBonus = 0.2 + lowMid * 0.5 + highMid * 0.3;
            const burstOffsetY = -boss.geometry.boundingSphere.radius * 0.5 * boss.scale.y;

            for (let i = 0; i < bulletsToSpawn; i++) {
                const angleOffset = (i / Math.max(1, bulletsToSpawn - 1) - 0.5) * burstSpread;
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(0, -1, 0),
                    angleOffset: angleOffset,
                    offsetY: burstOffsetY,
                    speedBonus: burstSpeedBonus
                }, difficultyFactor);
            }
            shakeCamera((lowMid * 0.03 + highMid * 0.02), 80);
            break;

        case 'crossfire':
            bulletsToSpawn = Math.floor((2 + Math.floor(intensity * 3 + highMid * 3)) * difficultyMultiplier * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(2, Math.min(10, bulletsToSpawn));
            const crossOffsetY = -0.2 * boss.scale.y;
            const crossSpeedBonus = 0.3 + difficultyFactor * 0.5;
            const crossWidth = frustumWidth * (0.4 + lowMid * 0.3);
            for (let i = 0; i < bulletsToSpawn; i++) {
                const side = (i % 2 === 0) ? 1 : -1;
                const offsetX = side * crossWidth * (0.8 + Math.random() * 0.4);
                const targetX = player ? player.position.x * (0.5 + Math.random() * 0.4) : 0;
                const direction = new THREE.Vector3(targetX - offsetX, player.position.y - (boss.position.y + crossOffsetY), 0).normalize();
                spawnBullet(audioData, {
                    offsetX: offsetX,
                    offsetY: crossOffsetY,
                    direction: direction,
                    speedBonus: crossSpeedBonus
                }, difficultyFactor);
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
                const waveAngle = Math.sin(elapsedTime * waveFrequency + fraction * Math.PI * 1.5) * waveAmplitude;
                const direction = new THREE.Vector3(Math.sin(waveAngle), -Math.cos(waveAngle), 0).normalize();
                spawnBullet(audioData, {
                    offsetX: baseX,
                    offsetY: waveOffsetY,
                    direction: direction,
                    speedBonus: waveSpeedBonus
                }, difficultyFactor);
            }
            break;

        case 'shotgun':
            bulletsToSpawn = Math.floor((3 + Math.floor(bass * 4 + lowMid * 4)) * densitySpawnMultiplier * complexityMultiplier);
            bulletsToSpawn = Math.max(3, Math.min(8, bulletsToSpawn));
            const shotgunSpread = Math.PI / (8 + difficultyFactor * 4 * complexityMultiplier);
            const shotgunSpeedBonus = 1.0 + intensity * 1.0 + difficultyFactor * 0.6;
            const shotgunOffsetY = -boss.geometry.boundingSphere.radius * 0.3 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: true,
                    spread: shotgunSpread * (0.8 + Math.random() * 0.4),
                    offsetY: shotgunOffsetY,
                    speedBonus: shotgunSpeedBonus * (0.9 + Math.random() * 0.2)
                }, difficultyFactor);
            }
            shakeCamera((bass * 0.05 + lowMid * 0.03), 90);
            break;

        default:
            console.warn("Unknown pattern name:", patternName, "defaulting to randomSpread");
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2) * difficultyMultiplier * densitySpawnMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.4
                }, difficultyFactor);
            }
            break;
    }
}

function checkCollisions() {
    if (!player || !player.visible || playerHealth <= 0 || !boss || !boss.visible) return;

    const playerRadius = PLAYER_RADIUS;
    const playerCenter = player.position;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        const bulletRadius = (bullet.userData && typeof bullet.userData.radius === 'number') ? bullet.userData.radius : 0.1;
        const bulletCenter = bullet.position;

        const distanceSq = playerCenter.distanceToSquared(bulletCenter);
        const radiiSumSq = Math.pow(playerRadius + bulletRadius, 2);

        if (distanceSq <= radiiSumSq) {
            const damage = (bullet.userData && typeof bullet.userData.damage === 'number') ? bullet.userData.damage : 5;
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

    if (boss.geometry && !boss.geometry.boundingSphere) {
        boss.geometry.computeBoundingSphere();
    }
    if (boss.geometry && boss.geometry.boundingSphere) {
        const bossRadius = boss.geometry.boundingSphere.radius * boss.scale.x;
        const bossCenter = boss.position;

        const playerBossDistanceSq = playerCenter.distanceToSquared(bossCenter);
        const bossCollisionRadius = bossRadius * 0.8;
        const playerBossRadiiSumSq = Math.pow(playerRadius + bossCollisionRadius, 2);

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
    if (!player || playerHealth <= 0) return;

    playerHealth -= amount;
    playerHealth = Math.max(0, playerHealth);
    if (playerHealthDisplay) playerHealthDisplay.textContent = playerHealth;

    console.log(`Hit! Source: ${source}, Damage: ${amount}, Health Left: ${playerHealth}`);
    updateHealthVisuals();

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
    const actualRegenRate = PLAYER_REGEN_RATE * setting_regenMultiplier;

    if (!gameRunning || playerHealth <= 0 || playerHealth >= MAX_HEALTH || actualRegenRate <= 0) {
        return;
    }

    if (currentTime - lastRegenTime >= PLAYER_REGEN_INTERVAL) {
        playerHealth = Math.min(MAX_HEALTH, playerHealth + actualRegenRate);
        playerHealth = Math.round(playerHealth);
        playerHealthDisplay.textContent = playerHealth;
        lastRegenTime = currentTime;
        updateHealthVisuals();

        if (actualRegenRate > 0) {
            console.log(`Regenerated ${actualRegenRate.toFixed(1)} HP. Current: ${playerHealth}`);
        }
    }
}

function updateHealthVisuals() {
    if (!gameContainer || MAX_HEALTH <= 0) return;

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
    const intensity = audioData.smoothedIntensity;
    const bass = audioData.smoothedBass;
    const lowMid = audioData.smoothedLowMid;
    const highMid = audioData.smoothedHighMid;
    const treble = audioData.smoothedTreble;
    const time = performance.now() / 1000.0;

    if (backgroundMaterial) {
        backgroundMaterial.uniforms.u_time.value = time;
        backgroundMaterial.uniforms.u_intensity.value = intensity;
        backgroundMaterial.uniforms.u_bass.value = bass;
        backgroundMaterial.uniforms.u_treble.value = treble;
        backgroundMaterial.uniforms.u_lowMid.value = lowMid;
        backgroundMaterial.uniforms.u_highMid.value = highMid;
        backgroundMaterial.uniforms.u_difficulty.value = difficultyFactor;
    }

    if (ambientLight) {
        const targetAmbientIntensity = 0.6 + intensity * 0.4 + difficultyFactor * 0.2;
        ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, targetAmbientIntensity, 3 * deltaTime);
        const ambientTargetColor = new THREE.Color(0x404060)
            .lerp(new THREE.Color(0x556070), treble * 0.5)
            .lerp(new THREE.Color(0x605070), lowMid * 0.3)
            .lerp(new THREE.Color(0x704050), bass * 0.4);
        ambientLight.color.lerp(ambientTargetColor, 3 * deltaTime);
    }
}

init();