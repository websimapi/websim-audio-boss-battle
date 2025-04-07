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
let collisionParticles = [];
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
const COLLISION_PARTICLE_COUNT = 15;
const COLLISION_PARTICLE_LIFESPAN = 400;
const COLLISION_PARTICLE_SPEED = 3.5;
const COLLISION_PARTICLE_SIZE = 0.08;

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

    vec3 permute(vec3 x) { return mod(((x*34.0)+1.0)*x, 289.0); }
    float snoise(vec2 v) {
        const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
        vec2 i  = floor(v + dot(v, C.yy));
        vec2 x0 = v - i + dot(i, C.xx);
        vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
        vec4 x12 = x0.xyxy + C.xxzz;
        x12.xy -= i1;
        i = mod(i, 289.0);
        vec3 p = permute( permute( i.y + vec3(0.0, i1.y, 1.0 )) + i.x + vec3(0.0, i1.x, 1.0 ));
        vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
        m = m*m; m = m*m;
        vec3 x = 2.0 * fract(p * C.www) - 1.0;
        vec3 h = abs(x) - 0.5;
        vec3 ox = floor(x + 0.5);
        vec3 a0 = x - ox;
        m *= 1.79284291400159 - 0.85373472095314 * ( a0*a0 + h*h );
        vec3 g;
        g.x  = a0.x  * x0.x  + h.x  * x0.y;
        g.yz = a0.yz * x12.xz + h.yz * x12.yw;
        return 130.0 * dot(m, g);
    }

    float fbm(vec2 st, float timeShift) {
        float value = 0.0;
        float amplitude = 0.5;
        float frequency = 0.0;
        float baseFrequency = 1.5 + u_intensity * 2.0 + u_difficulty * 0.8;

        for (int i = 0; i < 6; i++) { 
            frequency = baseFrequency * pow(2.0, float(i));
            value += amplitude * snoise(st * frequency + vec2(timeShift * float(i) * 0.1));
            amplitude *= 0.55; 
        }
        return value;
    }

    float swirlPattern(vec2 st, float time, float intensity) {
        vec2 center = vec2(0.5, 0.5);
        vec2 diff = st - center;
        float angle = atan(diff.y, diff.x);
        float dist = length(diff);
        float swirlFactor = 2.0 + intensity * 5.0; 
        float timeFactor = 0.2 + intensity * 0.4;
        angle += time * timeFactor + dist * swirlFactor;
        return sin(angle * 6.0 + dist * 10.0) * 0.5 + 0.5; 
    }

    void main() {
        vec2 st = vUv; 
        vec2 aspectCorrectedSt = st * vec2(u_resolution.x / u_resolution.y, 1.0);

        float timeScaled = u_time * (0.1 + u_bass * 0.3 + u_intensity * 0.1);

        float baseNoise = fbm(aspectCorrectedSt * 0.8, timeScaled * 0.5) * 0.6;

        float midNoiseFreq = 2.5 + u_lowMid * 3.0 + u_highMid * 2.0;
        float midNoise = snoise(aspectCorrectedSt * midNoiseFreq + timeScaled * 0.8 + baseNoise * 0.3) * (0.3 + u_intensity * 0.2);

        float swirl = swirlPattern(st, u_time * 0.1, u_treble * 0.5 + u_intensity * 0.5) * (0.15 + u_treble * 0.3);

        float combinedNoise = baseNoise + midNoise + swirl;

        float hueBase = 0.65 + u_difficulty * 0.1; 
        float hueShiftTreble = u_treble * 0.12;
        float hueShiftBass = -u_bass * 0.20;
        float noiseHueShift = combinedNoise * 0.1; 
        float finalHue = mod(hueBase + hueShiftTreble + hueShiftBass + noiseHueShift, 1.0);

        float saturation = 0.7 + u_intensity * 0.25 + u_lowMid * 0.1 - abs(combinedNoise) * 0.1; 
        saturation = clamp(saturation, 0.5, 0.95);

        float lightnessNoiseMod = abs(midNoise) * 0.15 + baseNoise * 0.05;
        float lightnessPulse = pow(u_bass, 2.0) * 0.12 + pow(u_intensity, 1.8) * 0.08;
        float baseLightness = 0.08 + u_difficulty * 0.05 + abs(sin(u_time * 0.3)) * 0.02; 
        float finalLightness = clamp(baseLightness + lightnessNoiseMod + lightnessPulse, 0.05, 0.5);

        vec3 hslToRgb(float h, float s, float l) {
            h = mod(h, 1.0);
            vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
            return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
        }

        vec3 color = hslToRgb(finalHue, saturation, finalLightness);

        float grainAmount = (random(st + fract(u_time)) - 0.5) * (0.05 + u_intensity * 0.05);
        color += grainAmount;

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

    ambientLight = new THREE.AmbientLight(0x505070, 0.8); 
    scene.add(ambientLight);

    bossLight = new THREE.PointLight(0xff9090, 0, 25, 1.8); 
    scene.add(bossLight);

    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 24); 
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.renderOrder = 1;
    scene.add(player);

    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 4); 
    const bossMaterial = new THREE.MeshStandardMaterial({
        color: BOSS_COLOR_BASE,
        wireframe: false,
        metalness: 0.4, 
        roughness: 0.45, 
        emissive: BOSS_COLOR_BASE,
        emissiveIntensity: 0.25, 
        flatShading: false 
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

    updateHealthVisuals();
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
    setting_startHealth = parseInt(startHealthSlider.value);
    MAX_HEALTH = setting_startHealth;
    playerHealth = MAX_HEALTH; // Use the setting value

    startTime = 0;
    lastFrameTime = 0;
    lastRegenTime = 0;
    difficultyFactor = 0;

    bullets.forEach(bullet => {
        if (bullet.parent) scene.remove(bullet);
        if (bullet.geometry) bullet.geometry.dispose();
        if (bullet.material) {
             if (bullet.material.uniforms) {
                Object.values(bullet.material.uniforms).forEach(uniform => {
                    if (uniform.value && typeof uniform.value.dispose === 'function') {
                        uniform.value.dispose();
                    }
                });
            }
            bullet.material.dispose();
        }
    });
    bullets = [];

    collisionParticles.forEach(particleSystem => {
        if (particleSystem.parent) scene.remove(particleSystem);
        if (particleSystem.geometry) particleSystem.geometry.dispose();
        if (particleSystem.material) particleSystem.material.dispose();
    });
    collisionParticles = [];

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
        boss.material.emissiveIntensity = 0.25;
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

    readAndApplySettings(); // Reads MAX_HEALTH from slider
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
    onWindowResize(); // Resize before resetting state that depends on bounds

    resetGameState(); // Resets health to MAX_HEALTH and calls updateHealthVisuals

    gameRunning = true;
    startTime = performance.now();
    lastRegenTime = startTime; // Start regen timer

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
    updateCollisionParticles(currentTime, deltaTime); 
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
    // existing updatePlayer code...
}

function updateBoss(audioData, elapsedTime, deltaTime) {
    // existing updateBoss code...
}

function updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor) {
    // existing updateBullets code...
}

function updateCollisionParticles(currentTime, deltaTime) {
    // existing updateCollisionParticles code...
}

function checkCollisions() {
    // existing checkCollisions code...
}

function updateEnvironment(audioData, elapsedTime, deltaTime) {
    if (backgroundMaterial && backgroundMaterial.uniforms) {
        backgroundMaterial.uniforms.u_time.value = elapsedTime;
        backgroundMaterial.uniforms.u_intensity.value = audioData.smoothedIntensity || 0;
        backgroundMaterial.uniforms.u_bass.value = audioData.smoothedBass || 0;
        backgroundMaterial.uniforms.u_treble.value = audioData.smoothedTreble || 0;
        backgroundMaterial.uniforms.u_lowMid.value = audioData.smoothedLowMid || 0;
        backgroundMaterial.uniforms.u_highMid.value = audioData.smoothedHighMid || 0;
        backgroundMaterial.uniforms.u_difficulty.value = difficultyFactor || 0;
    }

    // Update boss light based on intensity
    if (bossLight) {
        const targetIntensity = (0.5 + (audioData.smoothedIntensity || 0) * 2.5 + (audioData.smoothedBass || 0) * 1.5) * (0.7 + difficultyFactor * 0.3);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetIntensity, deltaTime * 5); // Smooth transition
        bossLight.color.setHSL(
            (0 + (audioData.smoothedTreble || 0) * 0.1) % 1.0, // Hue shifts slightly with treble (red base)
            0.7 + (audioData.smoothedIntensity || 0) * 0.3, // Saturation increases with intensity
            0.5 + (audioData.smoothedBass || 0) * 0.2 // Lightness pulses with bass
        );
    }

     // Update ambient light slightly based on overall mood/difficulty
    if (ambientLight) {
        const targetAmbientIntensity = 0.8 + difficultyFactor * 0.3 + (audioData.smoothedIntensity || 0) * 0.2;
        ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, targetAmbientIntensity, deltaTime * 2);
    }
}

function applyDamage(amount, source) {
    if (!player || playerHealth <= 0 || !gameRunning) return; // Add gameRunning check

    playerHealth -= amount;
    playerHealth = Math.max(0, playerHealth);
    if (playerHealthDisplay) playerHealthDisplay.textContent = Math.ceil(playerHealth).toString(); // Show rounded up health

    console.log(`Hit! Source: ${source}, Damage: ${amount}, Health Left: ${playerHealth}`);
    updateHealthVisuals(); // Update vignette on damage

    player.material.color.set(PLAYER_COLOR_HIT);
    // Ensure timeout doesn't run if game stops before it finishes
    if (player.userData.hitTimeout) clearTimeout(player.userData.hitTimeout);
    player.userData.hitTimeout = setTimeout(() => {
        if (gameRunning && player && player.material && playerHealth > 0) {
            player.material.color.set(PLAYER_COLOR_NORMAL);
        }
        player.userData.hitTimeout = null;
    }, PLAYER_HIT_DURATION);

    if (source === 'bullet') {
        createCollisionParticles(player.position, new THREE.Color(0xffaaaa)); // Reddish particles for bullet hit
    } else if (source === 'boss') {
         createCollisionParticles(player.position, new THREE.Color(0xff5555)); // More intense red for boss hit
    }

    const shakeIntensity = (source === 'boss') ? 0.15 : 0.08; // Slightly less shake for bullets
    const shakeDuration = (source === 'boss') ? 150 : 100; // Shorter shake for bullets
    shakeCamera(shakeIntensity, shakeDuration);

    if (playerHealth <= 0 && gameRunning) {
        console.log("Player health reached zero, scheduling stopGame.");
        // Delay slightly to allow hit effects/particles to show
        setTimeout(() => {
            if (gameRunning) { // Double-check game is still meant to be running
                 stopGame("Player defeated");
            }
        }, 100); // Small delay before game over screen
    }
}

function handleRegeneration(currentTime) {
    if (!gameRunning || playerHealth <= 0 || playerHealth >= MAX_HEALTH || setting_regenMultiplier <= 0) {
        return;
    }

    const regenInterval = PLAYER_REGEN_INTERVAL / setting_regenMultiplier; // Adjust interval based on multiplier
    if (regenInterval <= 0) return; // Prevent division by zero or infinite loops if multiplier is weird

    if (currentTime - lastRegenTime > regenInterval) {
        const amountToRegen = PLAYER_REGEN_RATE; // Base rate is 1 HP
        playerHealth = Math.min(MAX_HEALTH, playerHealth + amountToRegen);
        if (playerHealthDisplay) playerHealthDisplay.textContent = Math.ceil(playerHealth).toString();
        updateHealthVisuals(); // Update vignette as health changes
        lastRegenTime = currentTime;
         // console.log(`Regenerated ${amountToRegen} HP. Current: ${playerHealth}`);
    }
}

function updateHealthVisuals() {
    if (!gameContainer) return; // Make sure the container exists

    const healthPercent = playerHealth / MAX_HEALTH;

    // Update the vignette effect
    // Low health (0%) -> high effect, High health (100%) -> low/no effect
    const effectIntensity = 1.0 - healthPercent; // Inverted percentage

    // Adjust these values to fine-tune the effect
    const maxBlur = 80; // Max blur in pixels when health is 0
    const maxSpread = 60; // Max spread in pixels when health is 0
    const maxAlpha = 0.65; // Max opacity (0 to 1) when health is 0

    const currentBlur = (maxBlur * effectIntensity * effectIntensity).toFixed(1); // Use squared intensity for faster onset
    const currentSpread = (maxSpread * effectIntensity).toFixed(1);
    const currentAlpha = (maxAlpha * effectIntensity).toFixed(2);

    gameContainer.style.setProperty('--vignette-blur', `${currentBlur}px`);
    gameContainer.style.setProperty('--vignette-spread', `${currentSpread}px`);
    gameContainer.style.setProperty('--vignette-alpha', currentAlpha);

    // Optional: Update player color slightly based on health (subtle)
    if (player && player.material && player.material.color.getHex() !== PLAYER_COLOR_HIT) { // Only if not currently flashing white
        // Lerp color slightly towards red as health drops? Or maybe just keep it green.
        // Example: Lerp towards yellow/orange
        // const baseColor = new THREE.Color(PLAYER_COLOR_NORMAL);
        // const lowHealthColor = new THREE.Color(0xffaa00); // Yellowish-orange
        // player.material.color.copy(baseColor).lerp(lowHealthColor, effectIntensity * 0.5); // Subtle shift
    }
}

init();