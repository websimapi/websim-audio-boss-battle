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

varying vec2 vUv; // UV coordinates from vertex shader

void main() {
    // Calculate distance from the center (0.5, 0.5) in UV space
    float dist = distance(vUv, vec2(0.5));

    // --- Soft Edge ---
    // Smoothstep creates a soft transition. Adjust the values (0.4, 0.5)
    // to control the edge sharpness and size. Closer values = sharper edge.
    // 0.5 is the exact edge of the circle in UV space.
    float edgeFactor = 1.0 - smoothstep(0.45, 0.5, dist);
    if (edgeFactor < 0.01) discard; // Discard fully transparent pixels

    // --- Center Glow / Pulse ---
    // Create a pulsing effect stronger at the center, driven by time and intensity
    // The pow(1.0 - dist, ...) makes the effect stronger near the center.
    // sin(u_time * ...) creates the pulsing.
    float pulseSpeed = 5.0 + u_intensity * 10.0; // Pulse faster with intensity
    float pulse = pow(1.0 - dist, 2.0) * (0.1 + u_intensity * 0.2) * (0.5 + sin(u_time * pulseSpeed) * 0.5);

    // --- Final Color Calculation ---
    // Start with the base color
    vec3 finalColor = u_color;
    // Add the pulse glow (make it slightly brighter/whiter)
    finalColor += vec3(pulse * 1.5); // Additive pulse makes it brighter

    // Apply the soft edge and control overall opacity
    float opacity = edgeFactor * (0.7 + u_intensity * 0.3); // Bullets slightly more opaque with intensity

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


    const audioData = getAudioIntensity();
    const intensity = audioData.overallIntensity;
    if (timeSurvivedDisplay) timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);
    if (intensityDisplay) intensityDisplay.textContent = intensity.toFixed(2);

    updatePlayer(deltaTime);
    updateBoss(audioData, elapsedTime, deltaTime);
    updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor); 
    checkCollisions();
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

    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const average = audioData.average;
    const treble = audioData.treble;

    // --- Movement ---
    // Reduced impact of difficulty factor on sway speed, especially early on
    const swaySpeed = 0.4 + intensity * 1.0 + Math.pow(difficultyFactor, 1.5) * 0.4; // Slower ramp-up
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const maxSway = (frustumWidth / 2) * (0.35 + average * 0.4); // Slightly reduced base sway
    boss.position.x = Math.sin(elapsedTime * swaySpeed) * maxSway;
    boss.position.y = camera.top - 1.5; // Ensure boss stays at top

    // --- Scale ---
    const baseScale = 0.9;
    const pulseAmount = bass * 0.6;
    const targetScale = baseScale + pulseAmount * (0.5 + Math.sin(elapsedTime * BOSS_PULSATE_SPEED * (1 + bass)) * 0.5);
    const currentScale = boss.scale.x;
    // Slightly faster lerp means quicker reaction to audio
    const lerpedScale = THREE.MathUtils.lerp(currentScale, targetScale, 12 * deltaTime);
    boss.scale.set(lerpedScale, lerpedScale, lerpedScale);

    if (!boss.geometry.boundingSphere) boss.geometry.computeBoundingSphere();

    // --- Material & Lighting ---
    // Base color changes less dramatically now, focus is on emissive/light
    const targetColor = BOSS_COLOR_BASE.clone().offsetHSL(treble * 0.05, 0, intensity * 0.1);
    boss.material.color.lerp(targetColor, 5 * deltaTime);

    // Emissive pulsing with bass
    const targetEmissiveColor = new THREE.Color(0xff0000).lerp(new THREE.Color(0xff8800), bass);
    boss.material.emissive.lerp(targetEmissiveColor, 10 * deltaTime);
    boss.material.emissiveIntensity = 0.1 + bass * 0.6 + intensity * 0.2;

    // Point light pulsing near the boss
    if (bossLight) {
        bossLight.position.copy(boss.position).setZ(2); // Keep light near boss
        // Reduced impact of difficulty on light intensity
        const targetLightIntensity = (bass * 2.5 + intensity * 1.0) * (1.0 + difficultyFactor * 0.3);
        bossLight.intensity = THREE.MathUtils.lerp(bossLight.intensity, targetLightIntensity, 10 * deltaTime);
        bossLight.color.lerp(targetEmissiveColor, 5 * deltaTime); // Match emissive color
    }

    // --- Rotation ---
    // Reduced impact of difficulty on rotation speed
    const rotSpeedFactor = 0.5 + intensity * 1.5 + difficultyFactor * 0.6; // Was 0.8
    boss.rotation.x = (boss.rotation.x + (0.005 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
    boss.rotation.y = (boss.rotation.y + (0.008 * rotSpeedFactor * deltaTime * 60)) % (Math.PI * 2);
}

function spawnBullet(audioData, spawnConfig, difficultyFactor) { 
    if (!boss) return;

    const intensity = audioData.overallIntensity;
    const averageVolume = audioData.average;
    const bass = audioData.bass;
    const treble = audioData.treble;

    const minBulletSizeBase = 0.05; // Slightly smaller min base size
    const maxBulletSizeBase = 0.30; // Slightly smaller max base size
    // Reduced difficulty impact on size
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

    // --- Use ShaderMaterial ---
    const bulletGeometry = new THREE.CircleGeometry(bulletSize, 16); // More segments for smoother circle
    const bulletMaterial = new THREE.ShaderMaterial({
        uniforms: {
            u_color: { value: bulletColor },
            u_time: { value: performance.now() / 1000 }, // Pass current time
            u_intensity: { value: intensity } // Pass current intensity
        },
        vertexShader: bulletVertexShader,
        fragmentShader: bulletFragmentShader,
        transparent: true, // Needed for opacity and soft edges in shader
        side: THREE.DoubleSide // Important for circles sometimes
    });

    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);
    bullet.userData.radius = bulletSize; // Keep radius for collision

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
            // Reduced inaccuracy multiplier, more difficulty scaling needed for high inaccuracy
            const inaccuracy = intensity * Math.pow(difficultyFactor, 1.5) * (Math.PI / 10) * (Math.random() - 0.5);
            direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), inaccuracy);
        } else {
            direction = new THREE.Vector3(0, -1, 0);
        }
    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone().normalize() : new THREE.Vector3(0, -1, 0);
    }

    if (spawnConfig.spread) {
        // Reduced base spread, less tightening from difficulty
        const spreadFactor = Math.max(0.3, 1.0 - difficultyFactor * 0.3);
        const spreadAngle = (Math.random() - 0.5) * spawnConfig.spread * spreadFactor * (1 + intensity * 0.5);
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
    }
    if (spawnConfig.angleOffset) {
        direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
    }

    // --- Speed ---
    const baseSpeed = 2.5; // Reduced base speed
    const speedVariation = intensity * 3.0; // Reduced intensity variation impact
    // Speed increases more slowly with difficultyFactor initially due to power scale
    const difficultySpeedBonus = difficultyFactor * 2.5; // Reduced max bonus
    const finalSpeed = baseSpeed + speedVariation + difficultySpeedBonus + (spawnConfig.speedBonus || 0);

    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(),
        // Reduced base damage, slightly less scaling
        damage: 4 + Math.floor(intensity * 8) + Math.floor(difficultyFactor * 4)
    };

    bullets.push(bullet);
    scene.add(bullet);
}

function updateBullets(audioData, elapsedTime, deltaTime, difficultyFactor) { 
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const timeSinceLastSpawn = elapsedTime - (lastBulletSpawnTime || 0);
    const currentTime = performance.now() / 1000; // Get time for shader

    // --- Pattern Change Logic ---
    // Longer base interval, less reduction from difficulty
    const patternChangeInterval = Math.max(7, 15 - difficultyFactor * 5);
    if (elapsedTime - (lastPatternChangeTime || 0) > patternChangeInterval) {
        const patterns = ['randomSpread', 'targetedStream', 'spiralOut', 'wallSweep', 'bassPulse'];
        // Introduce harder patterns later and less frequently initially
        const hardPatterns = ['spiralOut', 'wallSweep'];
        const mediumPatterns = ['targetedStream'];
        const easyPatterns = ['randomSpread'];

        let availablePatterns = [...easyPatterns];
        if (elapsedTime > 20 || difficultyFactor > 0.1) {
             availablePatterns.push(...mediumPatterns);
        }
        if (elapsedTime > 50 || difficultyFactor > 0.3) {
            availablePatterns.push(...hardPatterns);
            if (bass > 0.6) availablePatterns.push('bassPulse');
        }
         if (elapsedTime > 90 || difficultyFactor > 0.6) {
             // Make harder patterns more likely
             availablePatterns.push(...hardPatterns);
             availablePatterns.push(...mediumPatterns); // Increase chance of medium too
             if (bass > 0.5) availablePatterns.push('bassPulse');
        }

        // Bias towards harder patterns based on intensity and difficulty (reduced bias)
        const intensityBias = Math.random() < (intensity * 0.4 + difficultyFactor * 0.3);
        let nextPattern;

        // Slightly simplified selection logic biased towards easier patterns early on
        if (intensityBias && availablePatterns.includes('spiralOut') && difficultyFactor > 0.5) {
            nextPattern = 'spiralOut';
        } else if (intensityBias && availablePatterns.includes('wallSweep') && difficultyFactor > 0.4) {
            nextPattern = 'wallSweep';
        } else if (bass > 0.7 && availablePatterns.includes('bassPulse') && Math.random() > (0.7 - difficultyFactor * 0.3)) {
             nextPattern = 'bassPulse';
        } else if (availablePatterns.includes('targetedStream') && (difficultyFactor > 0.2 || intensity > 0.5) && Math.random() > 0.5) {
             nextPattern = 'targetedStream';
        } else {
             // Default to random spread if available, otherwise pick from others
             if (availablePatterns.includes('randomSpread')) {
                 nextPattern = 'randomSpread';
             } else {
                let choicePool = availablePatterns.filter(p => p !== currentBulletPattern); // Try not to repeat immediately
                if (choicePool.length === 0) choicePool = availablePatterns;
                nextPattern = choicePool[Math.floor(Math.random() * choicePool.length)];
             }
        }

        if (nextPattern && nextPattern !== currentBulletPattern) {
            currentBulletPattern = nextPattern;
            console.log(`Time: ${elapsedTime.toFixed(1)}s, Difficulty: ${difficultyFactor.toFixed(2)}, Switching pattern to: ${currentBulletPattern}`);
            lastPatternChangeTime = elapsedTime;
            if (currentBulletPattern === 'spiralOut') spiralAngle = 0;
            if (currentBulletPattern === 'wallSweep') wallDirection = Math.random() > 0.5 ? 1 : -1;
        }
    }

    // --- Spawn Interval ---
    const maxSpawnIntervalBase = 0.7; // Increased base max interval (slower start)
    const minSpawnIntervalBase = 0.08; // Increased base min interval
    // Less aggressive reduction from difficulty
    const difficultySpawnMultiplier = 1.0 - difficultyFactor * 0.6; // Was 0.7
    const maxSpawnInterval = maxSpawnIntervalBase * difficultySpawnMultiplier;
    const minSpawnInterval = minSpawnIntervalBase * Math.max(0.6, difficultySpawnMultiplier); // Ensure min doesn't go too low

    const dynamicSpawnInterval = Math.max(minSpawnInterval, maxSpawnInterval - (maxSpawnInterval - minSpawnInterval) * Math.pow(intensity, 1.5));

    // --- Spawn Trigger ---
    let shouldSpawn = false;
    if (timeSinceLastSpawn >= dynamicSpawnInterval) {
        shouldSpawn = true;
    }
    // Bass pulse triggers less easily, requires higher difficulty or bass
    if (currentBulletPattern === 'bassPulse' && bass > 0.75 && Math.random() > (0.7 - difficultyFactor * 0.4)) {
        shouldSpawn = true;
    }

    // --- Spawn Execution ---
    const MAX_BULLETS = 300 + difficultyFactor * 150; // Reduced max bullets (was 400 + df*200)
    if (shouldSpawn && bullets.length < MAX_BULLETS) {
        executeBulletPattern(currentBulletPattern, audioData, elapsedTime, difficultyFactor);
        lastBulletSpawnTime = elapsedTime;
    }

    // --- Bullet Update & Removal ---
    const removalMargin = 2;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;
    const removeX = frustumWidth / 2 + removalMargin;
    const removeY = camera.top + removalMargin;
    const removeYneg = camera.bottom - removalMargin;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        if (!bullet || !bullet.userData) continue; // Ensure bullet and userData exist

        bullet.position.x += bullet.userData.velocity.x * deltaTime;
        bullet.position.y += bullet.userData.velocity.y * deltaTime;

        // --- Update Shader Uniforms ---
        if (bullet.material instanceof THREE.ShaderMaterial) {
            bullet.material.uniforms.u_time.value = currentTime;
            bullet.material.uniforms.u_intensity.value = intensity; // Update intensity if needed
        }

        if (bullet.position.x > removeX || bullet.position.x < -removeX ||
            bullet.position.y > removeY || bullet.position.y < removeYneg) {
            // Ensure uniforms are disposed if they exist (especially textures)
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
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    let bulletsToSpawn = 1;
    const aspect = renderer.domElement.width / renderer.domElement.height;
    const frustumHeight = camera.top - camera.bottom;
    const frustumWidth = frustumHeight * aspect;

    if (!boss || !boss.geometry.boundingSphere) return;

    // Base values modified by intensity and difficulty
    // Reduced difficulty multiplier for fewer bullets overall, especially early
    const difficultyMultiplier = 1.0 + difficultyFactor * 1.0; // Was 1.5
    const intensityMultiplier = 1.0 + intensity * 0.8; // Slightly reduced intensity impact

    switch (patternName) {
        case 'randomSpread':
             // Fewer bullets base, less scaling
            bulletsToSpawn = Math.floor((1 + intensity * 4) * difficultyMultiplier);
             bulletsToSpawn = Math.max(1, bulletsToSpawn); // Ensure at least one
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.5 // Slightly tighter random spread
                }, difficultyFactor);
            }
            break;

        case 'targetedStream':
            bulletsToSpawn = Math.floor((1 + intensity * 2) * difficultyMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            // Wider base spread, less tightening from difficulty
            const streamSpread = Math.PI / (6 + (1 - intensity) * 10 + difficultyFactor * 3);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: true,
                    spread: streamSpread,
                     // Less speed bonus
                    speedBonus: (0.3 + intensity * 0.8) * (1.0 + difficultyFactor * 0.3)
                }, difficultyFactor);
            }
            break;

        case 'spiralOut':
            // Slower base spiral, less speed increase
            const spiralSpeed = (0.1 + intensity * 0.2 + difficultyFactor * 0.15) * Math.PI * 2 / 60;
            bulletsToSpawn = Math.floor((1 + Math.floor(intensity * 2)) * difficultyMultiplier);
            bulletsToSpawn = Math.max(1, bulletsToSpawn);
            const spiralOffsetY = -boss.geometry.boundingSphere.radius * 0.2 * boss.scale.y;
            for (let i = 0; i < bulletsToSpawn; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsToSpawn));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                spawnBullet(audioData, {
                    direction: direction,
                    speedBonus: -1.0, // Slower base speed for spirals
                    offsetY: spiralOffsetY,
                    offsetX: 0
                }, difficultyFactor);
            }
            spiralAngle += spiralSpeed * (deltaTime * 60);
            if (spiralAngle > Math.PI * 2) spiralAngle -= Math.PI * 2;
            break;

        case 'wallSweep':
             // Fewer bullets base
            bulletsToSpawn = Math.floor((4 + Math.floor(intensity * 8)) * difficultyMultiplier);
            bulletsToSpawn = Math.max(3, bulletsToSpawn); // Ensure minimum wall density
            const wallWidth = frustumWidth * 0.85; // Slightly narrower wall
            const wallOffsetY = -0.5 * boss.scale.y;
            const wallSpeedBonus = -1.2 + difficultyFactor * 0.3; // Slower base wall speed
            for (let i = 0; i < bulletsToSpawn; i++) {
                const fraction = (bulletsToSpawn <= 1) ? 0.5 : i / (bulletsToSpawn - 1);
                const offsetX = (-wallWidth / 2 + fraction * wallWidth);
                // Less horizontal push initially
                const direction = new THREE.Vector3(wallDirection * (0.05 + difficultyFactor * 0.1), -1, 0).normalize();
                spawnBullet(audioData, {
                    offsetX: offsetX,
                    offsetY: wallOffsetY,
                    direction: direction,
                    speedBonus: wallSpeedBonus
                }, difficultyFactor);
            }
            // Lower chance to switch direction
            if (Math.random() < (0.02 + difficultyFactor * 0.04)) {
                wallDirection *= -1;
            }
            break;

        case 'bassPulse':
            if (bass < 0.65) break; // Higher threshold
            // Fewer bullets base, less scaling
            bulletsToSpawn = Math.floor((3 + Math.floor(bass * 7)) * difficultyMultiplier);
             bulletsToSpawn = Math.max(3, bulletsToSpawn);
            // Less speed bonus
            const pulseSpeedBonus = (0.5 + bass * 1.5) * (1.0 + difficultyFactor * 0.5);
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
             // Weaker base shake
            shakeCamera((bass * 0.1 + difficultyFactor * 0.05), 120); // Shorter duration too
            break;

        default: // Fallback (use adjusted randomSpread logic)
            bulletsToSpawn = Math.floor((1 + intensity * 4) * difficultyMultiplier);
             bulletsToSpawn = Math.max(1, bulletsToSpawn);
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, {
                    targetPlayer: false,
                    direction: new THREE.Vector3(Math.random() - 0.5, -1, 0),
                    spread: Math.PI / 1.5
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
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const treble = audioData.treble; // Use treble too
    const time = performance.now(); 

    // Background Color Pulse
    const baseHue = 0.6; // Blue/Purple base
    // Shift hue based on treble vs bass balance
    const hueShift = (bass - treble) * 0.1; // More bass -> greener, more treble -> pinker
    const baseLightness = 0.02 + difficultyFactor * 0.02; // Slightly brighter over time
    // Pulse brightness with overall intensity and bass
    const pulseLightness = (intensity * 0.08 + bass * 0.1) * (1 + Math.sin(time * 0.005 * (1 + bass * 2)));
    const targetLightness = Math.min(0.3, baseLightness + pulseLightness); // Cap max lightness

    const currentColor = new THREE.Color(gameContainer.style.backgroundColor || '#000000');
    const targetColor = new THREE.Color().setHSL(baseHue + hueShift, 0.7, targetLightness);
    currentColor.lerp(targetColor, 8 * deltaTime); // Faster lerp for background
    gameContainer.style.backgroundColor = currentColor.getStyle();

    // Ambient Light subtle changes
    if (ambientLight) {
         const targetAmbientIntensity = 0.8 + intensity * 0.4 + difficultyFactor * 0.2;
         ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, targetAmbientIntensity, 2 * deltaTime);
         // Subtle color shift in ambient light
         const ambientTargetColor = new THREE.Color(0x404060).lerp(new THREE.Color(0x504070), treble*0.5).lerp(new THREE.Color(0x405060), bass*0.5);
         ambientLight.color.lerp(ambientTargetColor, 2*deltaTime);
    }
}

init();