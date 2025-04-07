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
let lastFrameTime = 0; // Moved global to track time between frames
let animationFrameId;
let playerHealth = 100;
const MAX_HEALTH = 100;
let controlScheme = 'wasd'; // Default control scheme
let mousePosition = new THREE.Vector2(); // Store mouse position relative to canvas
let mouseTargetWorldPosition = new THREE.Vector3(); // Store target world position for mouse control
let ambientLight, bossLight; // Added lights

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
let lastRegenTime = 0; // Track time for health regeneration
let difficultyFactor = 0; // Added difficulty factor based on time

// --- Constants ---
const PLAYER_RADIUS = 0.15;
const PLAYER_COLOR_NORMAL = 0x00ff00;
const PLAYER_COLOR_HIT = 0xffffff;
const PLAYER_HIT_DURATION = 150;

const BOSS_COLOR_BASE = new THREE.Color(0xff0000);
const BOSS_PULSATE_SPEED = 2;

const BULLET_COLOR_LOW = new THREE.Color(0xffa500); // Not currently used, color is dynamic
const BULLET_COLOR_HIGH = new THREE.Color(0xff4500); // Not currently used, color is dynamic

const PLAYER_REGEN_RATE = 1; // HP per tick
const PLAYER_REGEN_INTERVAL = 5000; // ms (5 seconds)

const MAX_DIFFICULTY_TIME = 240; // Increase time to reach max difficulty (was 180)
const DIFFICULTY_POWER_SCALE = 1.2; // Make difficulty scale slightly non-linearly (value > 1 = slower start, faster end)

const keys = {};

// --- Shader Code (will be loaded externally in a real app) ---
// NOTE: For simplicity in this environment, shaders are included as strings.
// In a production setup, these would be in separate .vert and .frag files.

const bulletVertexShader = `
varying vec2 vUv;
void main() {
    vUv = uv; // Pass UV coordinates to fragment shader
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const bulletFragmentShader = `
uniform vec3 u_color;
uniform float u_time;
uniform float u_intensity; // Overall audio intensity (0-1)
uniform float u_bass;      // Normalized bass intensity (0-1)
uniform float u_treble;    // Normalized treble intensity (0-1)

varying vec2 vUv; // UV coordinates from vertex shader

// Psuedo-random number generator from UV and time
float random(vec2 st) {
    return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
}

// Noise function based on pseudo-random numbers
float noise(vec2 st) {
    vec2 i = floor(st);
    vec2 f = fract(st);

    float a = random(i);
    float b = random(i + vec2(1.0, 0.0));
    float c = random(i + vec2(0.0, 1.0));
    float d = random(i + vec2(1.0, 1.0));

    vec2 u = f * f * (3.0 - 2.0 * f); // Smoothstep interpolation
    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}


void main() {
    // Calculate distance from the center (0.5, 0.5) in UV space
    float dist = distance(vUv, vec2(0.5));

    // --- Soft Edge ---
    // Make edge slightly softer
    float edgeFactor = 1.0 - smoothstep(0.42, 0.5, dist);
    if (edgeFactor < 0.001) discard; // Discard fully transparent pixels

    // --- Core Glow / Pulse ---
    // Pulse speed driven by bass, intensity adds complexity
    float pulseSpeed = 4.0 + u_bass * 12.0 + u_intensity * 4.0;
    // Pulse magnitude driven by bass
    float pulseMagnitude = 0.1 + u_bass * 0.3;
    // Use pow for stronger effect near center, mix sin/cos for variation
    float pulse = pow(max(0.0, 1.0 - dist * 2.0), 2.5) * pulseMagnitude * (0.6 + sin(u_time * pulseSpeed) * 0.4 + cos(u_time * pulseSpeed * 0.7) * 0.1);

    // --- Internal Noise/Texture ---
    // Noise frequency based on treble, movement based on time
    float noiseFreq = 5.0 + u_treble * 15.0;
    float noiseSpeed = 0.5 + u_intensity * 1.0;
    float noiseVal = noise(vUv * noiseFreq + vec2(u_time * noiseSpeed, -u_time * noiseSpeed * 0.5));
    // Modulate noise intensity by distance from center (stronger inside) and overall intensity
    float noiseIntensity = pow(max(0.0, 1.0 - dist * 1.5), 2.0) * (0.1 + u_intensity * 0.25) * (0.5 + u_bass * 0.5); // Bass makes noise brighter
    vec3 noiseColor = vec3(noiseVal * noiseIntensity);

    // --- Final Color Calculation ---
    // Start with the base color (passed in, derived from frequency analysis)
    vec3 finalColor = u_color;
    // Add the core pulse glow (make it additive, shifting towards white/brighter)
    finalColor += vec3(pulse * 1.8);
    // Add the noise texture (can subtly tint it based on the base color or keep it white-ish)
    finalColor += noiseColor * vec3(1.1, 1.1, 1.2); // Slightly bluish noise tint

    // Apply the soft edge and control overall opacity
    // Opacity increases with intensity but has a minimum
    float opacity = edgeFactor * (0.65 + u_intensity * 0.35);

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
    originalCameraPos.copy(camera.position); // Store initial camera position

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setSize(gameContainer.clientWidth, gameContainer.clientHeight);

    // --- Lighting Setup ---
    ambientLight = new THREE.AmbientLight(0x404060, 1); // Soft ambient light
    scene.add(ambientLight);

    bossLight = new THREE.PointLight(0xff8080, 0, 20, 1.5); // Start dim, will pulse
    scene.add(bossLight);

    // --- Player Setup ---
    const playerGeometry = new THREE.CircleGeometry(PLAYER_RADIUS, 16); 
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    scene.add(player);

    // --- Boss Setup ---
    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1);
    // Use MeshStandardMaterial for lighting effects
    const bossMaterial = new THREE.MeshStandardMaterial({
        color: BOSS_COLOR_BASE,
        wireframe: false, // Wireframe doesn't work well with standard lighting
        metalness: 0.3,
        roughness: 0.6,
        emissive: BOSS_COLOR_BASE,
        emissiveIntensity: 0.2
    });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    scene.add(boss);

    window.addEventListener('resize', onWindowResize, false);
    onWindowResize(); // Call once initially

    // Set initial target position for mouse control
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
        const mousePositionX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const mousePositionY = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        // Store NDC for potential future use, but don't directly use for movement target
        mousePosition.x = mousePositionX;
        mousePosition.y = mousePositionY;

        // Calculate world position target
        const targetPosNDC = new THREE.Vector3(mousePosition.x, mousePosition.y, 0.5); // Use 0.5 for z when unprojecting
        targetPosNDC.unproject(camera);

        // Clamp the target position to playable bounds
        const aspect = renderer.domElement.width / renderer.domElement.height;
        const frustumHeight = camera.top - camera.bottom;
        const frustumWidth = frustumHeight * aspect;
        const minX = -frustumWidth / 2 + PLAYER_RADIUS;
        const maxX = frustumWidth / 2 - PLAYER_RADIUS;
        const minY = camera.bottom + PLAYER_RADIUS;
        const maxY = camera.top - PLAYER_RADIUS;

        mouseTargetWorldPosition.x = Math.max(minX, Math.min(maxX, targetPosNDC.x));
        mouseTargetWorldPosition.y = Math.max(minY, Math.min(maxY, targetPosNDC.y));
        mouseTargetWorldPosition.z = player.position.z; // Keep player's z
    }
}

function handleMouseLeave() {
    // No longer reset the target position. The player will continue towards
    // the last known valid mouseTargetWorldPosition (which is clamped to the edge).
    // console.log("Mouse left container, target remains:", mouseTargetWorldPosition);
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

function resetGameState() {
    console.log("Resetting game state...");

    gameRunning = false; 
    playerHealth = MAX_HEALTH;
    startTime = 0;
    lastFrameTime = 0;
    lastRegenTime = 0; // Reset regen timer
    difficultyFactor = 0; // Reset difficulty

    bullets.forEach(bullet => {
        // Ensure uniforms are disposed if they exist (especially textures)
        if (bullet.material.uniforms) {
            Object.values(bullet.material.uniforms).forEach(uniform => {
                 // Check if the uniform value has a dispose method (like textures)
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
        // Reset mouse target position to player start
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
        bossLight.intensity = 0; // Reset light intensity
        if (boss) bossLight.position.copy(boss.position).setZ(2); // Move light near boss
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
    updateHealthVisuals(); // Reset health visuals

    if (audioPlayer) {
        if (!audioPlayer.paused) audioPlayer.pause();
        audioPlayer.currentTime = 0;
    }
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

    gameRunning = true; 
    startTime = performance.now(); 
    lastRegenTime = startTime; // Start regen timer baseline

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
            overlayMessage.textContent = `${reason}. Upload audio, choose controls, and click Start.`;
        }
    }

    controlSchemeRadios.forEach(radio => radio.disabled = false);

    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = '0.00';
    if (intensityDisplay) intensityDisplay.textContent = '0.00';
    if (playerHealthDisplay) playerHealthDisplay.textContent = MAX_HEALTH.toString();
    updateHealthVisuals(); // Reset visuals on game stop
}

function getAudioIntensity() {
    if (!analyser || !dataArray || !gameRunning || !audioContext) {
        return { average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0 };
    }

    analyser.getByteFrequencyData(dataArray);

    const bufferLength = analyser.frequencyBinCount; // e.g., 512 if fftSize is 1024
    const sampleRate = audioContext.sampleRate || 44100;
    const binWidth = sampleRate / analyser.fftSize;

    // Define frequency band ranges (adjust as needed)
    const bassEndHz = 250;
    const lowMidEndHz = 1000;
    const highMidEndHz = 4000;
    const trebleStartHz = 4000; // Keep treble definition consistent

    // Calculate indices based on frequencies
    const bassEndIndex = Math.min(bufferLength - 1, Math.max(1, Math.floor(bassEndHz / binWidth)));
    const lowMidStartIndex = bassEndIndex;
    const lowMidEndIndex = Math.min(bufferLength - 1, Math.floor(lowMidEndHz / binWidth));
    const highMidStartIndex = lowMidEndIndex;
    const highMidEndIndex = Math.min(bufferLength - 1, Math.floor(highMidEndHz / binWidth));
    const trebleStartIndex = highMidEndIndex; // Use highMidEndIndex as the start

    let bassSum = 0, lowMidSum = 0, highMidSum = 0, trebleSum = 0, overallSum = 0;

    // Bass (0 to bassEndIndex)
    for (let i = 0; i < bassEndIndex; i++) {
        bassSum += dataArray[i];
    }
    const bassAverage = bassEndIndex > 0 ? bassSum / bassEndIndex : 0;

    // Low Mid (bassEndIndex to lowMidEndIndex)
    const lowMidBinCount = lowMidEndIndex - lowMidStartIndex;
    for (let i = lowMidStartIndex; i < lowMidEndIndex; i++) {
        lowMidSum += dataArray[i];
    }
    const lowMidAverage = lowMidBinCount > 0 ? lowMidSum / lowMidBinCount : 0;

    // High Mid (lowMidEndIndex to highMidEndIndex)
    const highMidBinCount = highMidEndIndex - highMidStartIndex;
    for (let i = highMidStartIndex; i < highMidEndIndex; i++) {
        highMidSum += dataArray[i];
    }
    const highMidAverage = highMidBinCount > 0 ? highMidSum / highMidBinCount : 0;

    // Treble (highMidEndIndex/trebleStartIndex to end)
    const trebleBinCount = bufferLength - trebleStartIndex;
    for (let i = trebleStartIndex; i < bufferLength; i++) {
        trebleSum += dataArray[i];
    }
    const trebleAverage = trebleBinCount > 0 ? trebleSum / trebleBinCount : 0;

    // Overall Average (using all bins)
    for (let i = 0; i < bufferLength; i++) {
        overallSum += dataArray[i];
    }
    const overallAverage = bufferLength > 0 ? overallSum / bufferLength : 0;

    // --- Normalization ---
    // These values might need adjustment based on testing with different audio/fftSize
    const NORM_BASS = 190; // Slightly higher expected max due to more bins potentially
    const NORM_LOW_MID = 170;
    const NORM_HIGH_MID = 160;
    const NORM_TREBLE = 150;
    const NORM_OVERALL = 150; // Adjusted overall normalizer

    // Apply normalization (clamp between 0 and 1)
    const normalizedBass = Math.min(1, Math.max(0, bassAverage / NORM_BASS));
    const normalizedLowMid = Math.min(1, Math.max(0, lowMidAverage / NORM_LOW_MID));
    const normalizedHighMid = Math.min(1, Math.max(0, highMidAverage / NORM_HIGH_MID));
    const normalizedTreble = Math.min(1, Math.max(0, trebleAverage / NORM_TREBLE));
    const normalizedOverall = Math.min(1, Math.max(0, overallAverage / NORM_OVERALL));

    // --- Calculate Overall Intensity (Weighted combination) ---
    // Give more weight to bass and low-mids for "impact", less to high treble
    const overallIntensity = Math.min(1, Math.max(0,
        normalizedBass * 0.40 +
        normalizedLowMid * 0.30 +
        normalizedHighMid * 0.15 +
        normalizedTreble * 0.05 + // Reduced treble weight
        normalizedOverall * 0.10 // Some weight from overall average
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

let smoothedIntensity = 0; // Add variables for smoothed audio data
let smoothedBass = 0;
let smoothedTreble = 0;
let smoothedLowMid = 0; // Add for new bands
let smoothedHighMid = 0; // Add for new bands

function gameLoop(timestamp) {
    if (!gameRunning) return;

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = performance.now();
    const deltaTime = lastFrameTime > 0 ? (currentTime - lastFrameTime) / 1000 : 0;
    lastFrameTime = currentTime; 

    const elapsedTime = startTime ? (currentTime - startTime) / 1000 : 0;

    // Calculate difficulty factor - uses power scale for non-linear increase
    difficultyFactor = Math.min(1.0, Math.pow(elapsedTime / MAX_DIFFICULTY_TIME, DIFFICULTY_POWER_SCALE));
    // Ensure difficulty doesn't jump abruptly if elapsedTime somehow exceeds MAX_DIFFICULTY_TIME significantly
    difficultyFactor = Math.max(0, Math.min(1, difficultyFactor));


    const audioDataRaw = getAudioIntensity();
    const smoothingFactor = Math.min(1.0, deltaTime * 15); // Adjust smoothing speed (higher = faster)
    smoothedIntensity = THREE.MathUtils.lerp(smoothedIntensity, audioDataRaw.overallIntensity, smoothingFactor);
    smoothedBass = THREE.MathUtils.lerp(smoothedBass, audioDataRaw.bass, smoothingFactor);
    smoothedTreble = THREE.MathUtils.lerp(smoothedTreble, audioDataRaw.treble, smoothingFactor);
    smoothedLowMid = THREE.MathUtils.lerp(smoothedLowMid, audioDataRaw.lowMid, smoothingFactor);
    smoothedHighMid = THREE.MathUtils.lerp(smoothedHighMid, audioDataRaw.highMid, smoothingFactor);

    // Use smoothed data for updates where appropriate (e.g., visuals, maybe some mechanics)
    const audioData = {
        ...audioDataRaw, // Keep raw data for things needing quick response (like bullet spawn triggers)
        // Add smoothed versions
        smoothedIntensity: smoothedIntensity,
        smoothedBass: smoothedBass,
        smoothedTreble: smoothedTreble,
        smoothedLowMid: smoothedLowMid,
        smoothedHighMid: smoothedHighMid
    };

    // Use raw intensity for display, it reflects the current moment better
    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = audioDataRaw.overallIntensity.toFixed(2);

    updatePlayer(deltaTime);
    // Pass smoothed data to boss for smoother visual updates
    updateBoss(audioData, elapsedTime, deltaTime);
    // Pass raw data to bullets for potentially more responsive spawning, but smoothed for visuals maybe?
    // Let's pass the combined object, functions can choose raw or smoothed.
    updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor);
    checkCollisions();
    // Pass smoothed data to environment for smoother background/light transitions
    updateEnvironment(audioData, elapsedTime, deltaTime);
    handleRegeneration(currentTime); // Add health regeneration check
    updateHealthVisuals(); // Update health visuals every frame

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

function updatePlayer(deltaTime) {
    if (!player) return;

    // Reduced base speed slightly for easier dodging at the start
    const baseSpeed = 7.5;
    const playerRadius = PLAYER_RADIUS; 

    // Calculate boundaries (needed for both modes, keep calculation here)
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
        // Lerp towards the pre-calculated and clamped mouseTargetWorldPosition
        const lerpFactor = Math.min(1, deltaTime * 15); 
        player.position.lerp(mouseTargetWorldPosition, lerpFactor);
    }

    // Final clamp to ensure player stays within bounds, regardless of control scheme or lerping artifacts
    player.position.x = Math.max(minX, Math.min(maxX, player.position.x));
    player.position.y = Math.max(minY, Math.min(maxY, player.position.y));
}

function updateBoss(audioData, elapsedTime, deltaTime) {
    if (!boss) return;

    // Use SMOOTHED audio data for smoother visual transitions
    const intensity = audioData.smoothedIntensity;
    const bass = audioData.smoothedBass;
    const average = audioData.average; // Use raw average? Or smooth this too? Let's smooth it slightly.
    const smoothedAverage = THREE.MathUtils.lerp(boss.userData.lastAvg || 0, audioData.average, deltaTime * 5);
    boss.userData.lastAvg = smoothedAverage;
    const treble = audioData.smoothedTreble;
    const lowMid = audioData.smoothedLowMid; // Use new band

    // --- Movement ---
    // Smoother sway using smoothed intensity and average
    const swaySpeed = 0.35 + intensity * 1.2 + Math.pow(difficultyFactor, 1.5) * 0.4;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    // Sway range influenced by smoothed average and low-mid frequencies
    const maxSway = (frustumWidth / 2) * (0.30 + smoothedAverage * 0.3 + lowMid * 0.25);
    // Use lerp for boss position for extra smoothness
    const targetX = Math.sin(elapsedTime * swaySpeed) * maxSway;
    boss.position.x = THREE.MathUtils.lerp(boss.position.x, targetX, deltaTime * 8); // Smooth horizontal movement
    boss.position.y = camera.top - 1.5;

    // --- Scale ---
    // Base scale pulses with smoothed bass
    const baseScale = 0.85; // Slightly smaller base
    const pulseAmount = bass * 0.65; // More impact from bass
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + bass)) * 0.5);
    const currentScale = boss.scale.x;
    // Use a moderate lerp for scale - fast enough to react, smooth enough to not jitter
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, 10 * deltaTime); // Slightly slower lerp
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();

    // --- Material & Lighting ---
    // Color shifts subtly with treble/low-mid balance and intensity
    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(
        (treble - lowMid) * 0.08, // Treble makes it slightly more pink/purple, lowMid more orange/yellow
        0,
        intensity * 0.15 // Intensity makes it slightly lighter
    );
    // Slower color lerp for smoother transitions
    boss.material.color.lerp(targetColor, 4 * deltaTime);

    // Emissive pulsing strongly with bass, colored by bass/low-mid
    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xffaa00), bass * 0.8 + lowMid * 0.2);
    boss.material.emissive.lerp(targetEmissiveColor, 8 * deltaTime); // Slightly slower lerp
    boss.material.emissiveIntensity = 0.05 + bass * 0.7 + intensity * 0.2; // Adjusted weights

    // Point light pulsing near the boss (using smoothed data)
    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2);
        // Light intensity driven mainly by bass and overall intensity
        const targetLightIntensity = (bass * 3.0 + intensity * 1.0) * (1.0 + difficultyFactor * 0.3);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, 8 * deltaTime); // Smoother lerp
        bossLight.color.lerp(targetEmissiveColor, 4 * deltaTime); // Match emissive color smoothly
    }

    // --- Rotation ---
    // Rotation speed based on smoothed intensity and difficulty
    const rotSpeedFactor = 0.4 + intensity * 1.8 + difficultyFactor * 0.6; // Adjusted weights
    boss.rotation.x = (boss.rotation.x + (0.006 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
    boss.rotation.y = (boss.rotation.y + (0.009 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
}

function spawnBullet(audioData, spawnConfig, difficultyFactor) { 
    if (!boss) return;

    // Use raw data for immediate reaction, but maybe smoothed for visuals?
    // Let's use raw for size/damage/speed calculations for now.
    const intensity = audioData.overallIntensity;
    const averageVolume = audioData.average;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid;
    const highMid = audioData.highMid;
    const treble = audioData.treble;

    const minBulletSizeBase = 0.06; // Slightly larger min base
    const maxBulletSizeBase = 0.32;
    const sizeDifficultyBonus = difficultyFactor * 0.03;
    const minBulletSize = minBulletSizeBase + sizeDifficultyBonus;
    const maxBulletSize = maxBulletSizeBase + sizeDifficultyBonus * 1.5;

    // Size influenced more by low-mids and bass now
    const bulletSize = THREE.MathUtils.lerp(minBulletSize, maxBulletSize,
        bass * 0.4 + lowMid * 0.4 + intensity * 0.2 // Weighted size calculation
    );

    // Color HSL based on frequency balance
    const hueVariance = 0.18; // Max hue shift range
    // Bass shifts towards red/orange (decrease H), Treble shifts towards blue/purple (increase H)
    const hue = 0.0 + (treble - bass) * hueVariance;
     // Saturation increases with mid-range energy
    const saturation = 0.75 + (lowMid + highMid) * 0.25;
    // Lightness increases with overall intensity/average
    const lightness = 0.5 + averageVolume * 0.15 + intensity * 0.1;
    const bulletColor = new THREE.Color().setHSL(
        (hue + 1.0) % 1.0, // Ensure hue wraps around correctly
        Math.min(1.0, saturation),
        Math.min(1.0, lightness)
    );

    // --- Use ShaderMaterial ---
    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 16);
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 },
            // Pass multiple audio components to the shader
            u_intensity: { value: intensity },
            u_bass: { value: bass },
            u_treble: { value: treble }
        },
        vertexShader: bulletVertexShader,
        fragmentShader: bulletFragmentShader,
        transparent: true,
        side: THREE.DoubleSide
    });

    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);
    bullet.userData.radius = bulletSize; // Keep radius for collision

    // ... (rest of position and direction logic remains largely the same) ...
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
            // Inaccuracy slightly increased by treble, reduced by difficulty a bit less?
            const inaccuracy = (intensity * 0.6 + treble * 0.4) * Math.pow(difficultyFactor, 1.3) * (Math.PI / 9) * (Math.random() - 0.5);
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracy);
        } else {
            direction = new THREE.Vector3(0, -1, 0);
        }
    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

    if (spawnConfig.spread) {
        const spreadFactor = Math.max(0.3, 1.0 - difficultyFactor * 0.3);
        // Spread influenced by high-mid frequencies too
        const spreadAngle = (Math.random() - 0.5) * spawnConfig.spread * spreadFactor * (1 + intensity * 0.3 + highMid * 0.3);
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
    }
    if (spawnConfig.angleOffset) {
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
    }

    // --- Speed ---
    const baseSpeed = 2.8; // Slightly faster base
    // Speed variation from intensity and maybe high frequencies
    const speedVariation = intensity * 2.5 + highMid * 1.0; // High mids add speed
    const difficultySpeedBonus = difficultyFactor * 2.8; // Slightly higher max bonus
    const finalSpeed = baseSpeed + speedVariation + difficultySpeedBonus + (spawnConfig.speedBonus || 0);

    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        // Damage based on intensity and low-frequency energy
        damage: 5 + Math.floor(intensity * 5 + bass * 5 + lowMid * 3) + Math.floor(difficultyFactor * 4)
    };

    bullets.push(bullet);
    scene.add(bullet);
}

function updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor) { 
    // Use RAW audio data for triggering and immediate pattern decisions
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const lowMid = audioData.lowMid; // Use new bands
    const highMid = audioData.highMid;
    const treble = audioData.treble;
    const timeSinceLastSpawn = elapsedTime - (lastBulletSpawnTime || 0);
    const currentTime = performance.now() / 1000; // Get time for shader

    // --- Pattern Change Logic ---
    // Slightly shorter base interval, faster changes with difficulty
    const patternChangeInterval = Math.max(6, 13 - difficultyFactor * 6); // Was 7, 15 - df*5
    if (elapsedTime - (lastPatternChangeTime || 0) > patternChangeInterval) {
        const patterns = ['randomSpread', 'targetedStream', 'spiralOut', 'wallSweep', 'bassPulse', 'midBurst']; // Added 'midBurst'
        const hardPatterns = ['spiralOut', 'wallSweep'];
        const mediumPatterns = ['targetedStream', 'midBurst']; // Added 'midBurst'
        const easyPatterns = ['randomSpread'];

        let availablePatterns = [...easyPatterns];
        // Adjust thresholds for introducing patterns
        if (elapsedTime > 15 || difficultyFactor > 0.08) {
            availablePatterns.push(...mediumPatterns);
        }
        if (elapsedTime > 40 || difficultyFactor > 0.25) {
            availablePatterns.push(...hardPatterns);
             if (bass > 0.55) availablePatterns.push('bassPulse'); // Slightly easier bass pulse trigger
        }
        if (elapsedTime > 75 || difficultyFactor > 0.5) {
            availablePatterns.push(...hardPatterns);
            availablePatterns.push(...mediumPatterns);
            if (bass > 0.5) availablePatterns.push('bassPulse');
        }

        // Bias towards harder/specific patterns based on audio features & difficulty
        const intensityBias = Math.random() < (intensity * 0.45 + difficultyFactor * 0.35); // Slightly stronger bias
        let nextPattern;

        // Selection logic with new patterns/bands
        if (intensityBias && (lowMid > 0.6 || highMid > 0.5) && availablePatterns.includes('midBurst') && Math.random() > (0.6 - difficultyFactor * 0.3)) {
             nextPattern = 'midBurst'; // Prioritize mid burst if mids are high
        } else if (intensityBias && availablePatterns.includes('spiralOut') && difficultyFactor > 0.5 && Math.random() > 0.4) {
            nextPattern = 'spiralOut';
        } else if (intensityBias && availablePatterns.includes('wallSweep') && difficultyFactor > 0.4 && Math.random() > 0.4) {
            nextPattern = 'wallSweep';
        } else if (bass > 0.7 && availablePatterns.includes('bassPulse') && Math.random() > (0.65 - difficultyFactor * 0.35)) {
             nextPattern = 'bassPulse'; // Slightly easier trigger
        } else if (availablePatterns.includes('targetedStream') && (difficultyFactor > 0.15 || intensity > 0.45) && Math.random() > 0.45) { // Easier trigger
             nextPattern = 'targetedStream';
        } else {
             if (availablePatterns.includes('randomSpread')) {
                 nextPattern = 'randomSpread';
             } else {
                let choicePool = availablePatterns.filter(p => p !== currentBulletPattern);
                if (choicePool.length === 0) choicePool = availablePatterns;
                nextPattern = choicePool[Math.floor(Math.random() * choicePool.length)];
             }
        }

        if (nextPattern && nextPattern !== currentBulletPattern) {
            currentBulletPattern = nextPattern;
            console.log(`Time: ${elapsedTime.toFixed(1)}s, Difficulty: ${difficultyFactor.toFixed(2)}, Intensity: ${intensity.toFixed(2)}, Pattern: ${currentBulletPattern}`);
            lastPatternChangeTime = elapsedTime;
            if (currentBulletPattern === 'spiralOut') spiralAngle = 0;
            if (currentBulletPattern === 'wallSweep') wallDirection = Math.random() > 0.5 ? 1 : -1;
            if (currentBulletPattern === 'midBurst') { /* Reset burst state if needed */ }
        }
    }

    // --- Spawn Interval ---
    const maxSpawnIntervalBase = 0.65; // Slightly shorter base max
    const minSpawnIntervalBase = 0.07; // Slightly shorter base min
    const difficultySpawnMultiplier = 1.0 - difficultyFactor * 0.65; // Slightly more aggressive reduction
    const maxSpawnInterval = maxSpawnIntervalBase * difficultySpawnMultiplier;
    const minSpawnInterval = minSpawnIntervalBase * Math.max(0.55, difficultySpawnMultiplier); // Adjust min floor

    // Dynamic interval based on overall intensity (power curve for more sensitivity)
    const dynamicSpawnInterval = Math.max(minSpawnInterval, maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, 1.8));

    // --- Spawn Trigger ---
    let shouldSpawn = false;
    if (timeSinceLastSpawn >= dynamicSpawnInterval) {
        shouldSpawn = true;
    }
    // Bass pulse trigger condition adjusted slightly
    if (currentBulletPattern === 'bassPulse' && bass > 0.7 && Math.random() > (0.65 - difficultyFactor * 0.4)) {
        shouldSpawn = true;
    }
     // Mid burst trigger based on mid frequencies (needs a time check too)
    if (currentBulletPattern === 'midBurst' && (lowMid > 0.65 || highMid > 0.55) && timeSinceLastSpawn > 0.1 && Math.random() > (0.5 - difficultyFactor * 0.3)) { // Add min time spacing
         shouldSpawn = true;
     }

    // --- Spawn Execution ---
    const MAX_BULLETS = 350 + difficultyFactor * 180; // Slightly increased max bullets
    if (shouldSpawn && bullets.length < MAX_BULLETS) {
        // Pass the raw audio data object here
        executeBulletPattern(currentBulletPattern, audioData, elapsedTime, difficultyFactor);
        lastBulletSpawnTime = elapsedTime;
    }

    // --- Bullet Update & Removal ---
    // ... (removal logic remains the same) ...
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

        // --- Update Shader Uniforms ---
        if (bullet.material instanceof THREE.ShaderMaterial) {
            bullet.material.uniforms.u_time.value = currentTime;
            // Update audio uniforms - use raw values for shader dynamism
            bullet.material.uniforms.u_intensity.value = intensity;
            bullet.material.uniforms.u_bass.value = bass;
            bullet.material.uniforms.u_treble.value = treble;
            // Could potentially pass smoothed values if raw is too jittery in the shader
        }

        // ... (removal check remains the same) ...
        if (bullet.position.x > removeX || bullet.position.x < -removeX ||
            bullet.position.y > removeY || bullet.position.y < removeYneg) {
            // ... (dispose logic remains the same) ...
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

function executeBulletPattern(patternName, audioData, elapsedTime, difficultyFactor) {
    // Use RAW audio data for pattern execution logic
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

    const difficultyMultiplier = 1.0 + difficultyFactor * 1.2; // Slightly increased effect
    const intensityMultiplier = 1.0 + intensity * 1.0; // Stronger intensity impact

    switch (patternName) {
        case 'randomSpread':
            // Bullets influenced by overall intensity and maybe some treble for variation
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2) * difficultyMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.4 // Slightly wider spread
                }, difficultyFactor);
            }
            break;

        case 'targetedStream':
             // Fewer bullets base, more focused
            bulletsToSpawn = Math.floor((1 + intensity * 1.5) * difficultyMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            // Spread tightens with intensity and difficulty
            const streamSpread = Math.PI / (7 + intensity * 8 + difficultyFactor * 5);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: true,
                    spread: streamSpread,
                    // Speed bonus from high-mids and intensity
                    speedBonus: (0.4 + intensity * 0.6 + highMid * 0.5) * (1.0 + difficultyFactor * 0.4)
                }, difficultyFactor);
            }
            break;

        case 'spiralOut':
            // Spiral speed increases with intensity and high frequencies
            const spiralSpeed = (0.1 + intensity * 0.25 + highMid * 0.1 + treble * 0.1 + difficultyFactor * 0.15) * Math.PI * 2 / 60;
             // More bullets with intensity
            bulletsToSpawn = Math.floor((1 + Math.floor(intensity * 2.5)) * difficultyMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: -0.8, // Slightly faster base speed for spirals
                    offsetY: spiralOffsetY,
                    offsetX: 0
                }, difficultyFactor);
            }
            // Use raw deltaTime here for accurate angle update based on frame time
            spiralAngle += spiralSpeed * (deltaTime * 60);
            if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2;
            break;

        case 'wallSweep':
            // More bullets with intensity and low-mids
            bulletsToSpawn = Math.floor((4 + Math.floor(intensity * 6 + lowMid * 4)) * difficultyMultiplier);
            bulletsToSpawn = Math.max(3, bulletsToSpawn);
            const wallWidth = frustumWidth * 0.9; // Wider wall
            const wallOffsetY = -0.5 * boss.scale.y;
            // Slightly faster wall base speed
            const wallSpeedBonus = -1.0 + difficultyFactor * 0.4;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1);
                const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                // Stronger horizontal push with difficulty
                const direction = new THREE.Vector3(wallDirection * (0.08 + difficultyFactor * 0.15), -1, 0).normalize();
                spawnBullet(audioData, {
                    offsetX: offsetX,
                    offsetY: wallOffsetY,
                    direction: direction,
                    speedBonus: wallSpeedBonus
                }, difficultyFactor);
            }
            // Slightly higher chance to switch direction
            if (Math.random() < (0.03 + difficultyFactor * 0.05)) {
                wallDirection *= -1;
            }
            break;

        case 'bassPulse':
            if (bass < 0.68) break; // Slightly adjusted threshold
            // More bullets with bass strength
            bulletsToSpawn = Math.floor((4 + Math.floor(bass * 9)) * difficultyMultiplier);
            bulletsToSpawn = Math.max(4, bulletsToSpawn);
            // Stronger speed bonus from bass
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
            // Stronger shake from bass pulse
            shakeCamera((bass * 0.15 + difficultyFactor * 0.06), 130);
            break;

        // New Pattern: Burst based on mid-range frequencies
        case 'midBurst':
             if (lowMid < 0.5 && highMid < 0.4) break; // Require some mid energy
             // Number of bullets based on mid energy
             bulletsToSpawn = Math.floor((2 + Math.floor(lowMid * 4 + highMid * 3)) * difficultyMultiplier);
             bulletsToSpawn = Math.max(2, bulletsToSpawn);
             const burstSpread = Math.PI / (2.5 + difficultyFactor * 2); // Moderate spread
             const burstSpeedBonus = 0.2 + lowMid * 0.5 + highMid * 0.3; // Moderate speed bonus
             const burstOffsetY = -boss.geometry.boundingSphere.radius * 0.5 * boss.scale.y; // Spawn slightly lower

             // Spawn in a fan shape downwards
             for(let i = 0; i < bulletsToSpawn; i++) {
                 const angleOffset = (i / (bulletsToSpawn -1) - 0.5) * burstSpread; // Centered spread
                 spawnBullet(audioData, {
                     targetPlayer: false, // Not strictly targeted, but generally downwards
                     direction: new THREE.Vector3(0, -1, 0), // Base direction down
                     angleOffset: angleOffset, // Apply spread angle
                     offsetY: burstOffsetY,
                     speedBonus: burstSpeedBonus
                 }, difficultyFactor);
             }
             // Maybe a small camera nudge?
             shakeCamera((lowMid * 0.03 + highMid * 0.02), 80);
             break;

        default: // Fallback (use adjusted randomSpread logic)
            bulletsToSpawn = Math.floor((1 + intensity * 3 + treble * 2) * difficultyMultiplier);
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
    updateHealthVisuals(); // Update visual effect based on new health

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
        // Use setTimeout to ensure any immediate visual updates (like hit flash) occur
        // before the game stops and the overlay appears.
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
    if (!gameRunning || playerHealth <= 0 || playerHealth >= MAX_HEALTH) {
        // No regeneration if game not running, player dead, or already at max health
        return;
    }

    if (currentTime - lastRegenTime >= PLAYER_REGEN_INTERVAL) {
        playerHealth = Math.min(MAX_HEALTH, playerHealth + PLAYER_REGEN_RATE);
        playerHealthDisplay.textContent = playerHealth;
        lastRegenTime = currentTime; // Reset the timer
        updateHealthVisuals(); // Update visuals after health changes
        console.log(`Regenerated ${PLAYER_REGEN_RATE} HP. Current: ${playerHealth}`);
    }
}

function updateHealthVisuals() {
    if (!gameContainer) return;

    const healthRatio = Math.max(0, Math.min(1, playerHealth / MAX_HEALTH));
    const effectIntensity = 1 - healthRatio; // 0 = full health, 1 = zero health

    // Adjust these multipliers to control the effect strength
    const maxBlur = 60; // Max blur pixels at zero health
    const maxSpread = 50; // Max spread pixels at zero health
    const maxAlpha = 0.6; // Max alpha (opacity) at zero health

    const blur = effectIntensity * maxBlur;
    const spread = effectIntensity * maxSpread;
    const alpha = effectIntensity * maxAlpha;

    gameContainer.style.setProperty('--vignette-blur', `${blur.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-spread', `${spread.toFixed(1)}px`);
    gameContainer.style.setProperty('--vignette-alpha', alpha.toFixed(2));
}

function updateEnvironment(audioData, elapsedTime, deltaTime) {
    // Use SMOOTHED audio data for background/lighting for smoother transitions
    const intensity = audioData.smoothedIntensity;
    const bass = audioData.smoothedBass;
    const lowMid = audioData.smoothedLowMid;
    const highMid = audioData.smoothedHighMid;
    const treble = audioData.smoothedTreble;
    const time = performance.now();

    // Background Color Pulse
    const baseHue = 0.6; // Blue/Purple base
    // Hue shifts based on treble vs bass/low-mid balance
    const hueShift = (treble * 1.2 - bass * 0.8 - lowMid * 0.4) * 0.1;
    const baseLightness = 0.02 + difficultyFactor * 0.03; // Slightly brighter over time
    // Pulse brightness with overall intensity, bass, and a bit of mid-range energy
    const pulseLightness = (intensity * 0.06 + bass * 0.08 + lowMid * 0.03 + highMid * 0.02) * (1 + Math.sin(time * 0.006 * (1 + bass * 1.5 + lowMid * 0.5)));
    const targetLightness = Math.min(0.35, baseLightness + pulseLightness); // Cap max lightness slightly higher

    const currentColorStr = gameContainer.style.backgroundColor;
    // Handle initial state or cases where background wasn't set yet
    const currentColor = new THREE.Color(currentColorStr && CSS.supports('color', currentColorStr) ? currentColorStr : '#020204');
    // Target color with dynamic hue and lightness
    const targetColor = new THREE.Color().setHSL(
        (baseHue + hueShift + 1.0) % 1.0, // Ensure hue wraps
        0.75, // Keep saturation relatively high
        targetLightness
    );
    // Faster lerp for background responsiveness, but not instant
    currentColor.lerp(targetColor, 10 * deltaTime);
    gameContainer.style.backgroundColor = currentColor.getStyle();

    // Ambient Light subtle changes (using smoothed data)
    if (ambientLight) {
         const targetAmbientIntensity = 0.7 + intensity * 0.5 + difficultyFactor * 0.25; // Adjusted weights
         ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, targetAmbientIntensity, 3 * deltaTime); // Slightly faster lerp
         // Ambient color subtly shifts with frequency balance
         const ambientTargetColor = new THREE.Color(0x404060)
            .lerp(new THREE.Color(0x554070), treble * 0.6) // More purple with treble
            .lerp(new THREE.Color(0x405560), lowMid * 0.4) // More cyan/green with low-mid
            .lerp(new THREE.Color(0x604050), bass * 0.3); // More red/warm with bass
         ambientLight.color.lerp(ambientTargetColor, 3 * deltaTime); // Slightly faster lerp
    }
}

init();