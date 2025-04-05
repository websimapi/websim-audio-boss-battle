import * as THREE from 'three';

// --- Game Setup ---
const canvas = document.getElementById('game-canvas');
const audioUpload = document.getElementById('audio-upload');
const startButton = document.getElementById('start-button');
const audioPlayer = document.getElementById('audio-player');
const timeSurvivedDisplay = document.getElementById('time-survived');
const intensityDisplay = document.getElementById('intensity');

let scene, camera, renderer;
let player, boss;
let bullets = [];
let audioContext, analyser, source, dataArray;
let gameRunning = false;
let startTime;
let animationFrameId;
let playerHealth = 100; // Example health

const keys = {};

// --- Initialization ---
function init() {
    // Scene
    scene = new THREE.Scene();

    // Camera (Orthographic for 2D effect)
    const aspect = canvas.clientWidth / canvas.clientHeight;
    const frustumSize = 10;
    camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2,
        frustumSize * aspect / 2,
        frustumSize / 2,
        frustumSize / -2,
        1,
        1000
    );
    camera.position.z = 5;

    // Renderer
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    renderer.setClearColor(0x1a1a1a); // Dark background

    // Player (simple cube for now)
    const playerGeometry = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const playerMaterial = new THREE.MeshBasicMaterial({ color: 0x00ff00 }); // Green player
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.position.y = -frustumSize / 2 + 1; // Start near bottom center
    scene.add(player);

    // Boss (simple larger cube for now)
    const bossGeometry = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    const bossMaterial = new THREE.MeshBasicMaterial({ color: 0xff0000 }); // Red boss
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.position.y = frustumSize / 2 - 1.5; // Start near top center
    scene.add(boss);

    // Handle Resize
    window.addEventListener('resize', onWindowResize, false);
    onWindowResize(); // Initial call

    // Event Listeners
    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
    document.addEventListener('keydown', (event) => { keys[event.key.toLowerCase()] = true; });
    document.addEventListener('keyup', (event) => { keys[event.key.toLowerCase()] = false; });
}

function onWindowResize() {
    const aspect = canvas.clientWidth / canvas.clientHeight;
    const frustumSize = 10;
    camera.left = frustumSize * aspect / -2;
    camera.right = frustumSize * aspect / 2;
    camera.top = frustumSize / 2;
    camera.bottom = frustumSize / -2;
    camera.updateProjectionMatrix();
    renderer.setSize(canvas.clientWidth, canvas.clientHeight);
}

// --- Audio Handling ---
function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;
        setupAudioContext();
        startButton.disabled = false;
        console.log("Audio loaded:", file.name);
    }
}

function setupAudioContext() {
    if (audioContext) {
        audioContext.close(); // Close previous context if exists
    }
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    source = audioContext.createMediaElementSource(audioPlayer);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256; // Smaller size for faster analysis, adjust as needed
    const bufferLength = analyser.frequencyBinCount;
    dataArray = new Uint8Array(bufferLength);

    source.connect(analyser);
    analyser.connect(audioContext.destination);
    console.log("AudioContext setup complete.");
}


// --- Game Logic ---
function startGame() {
    if (!audioContext || !source) {
        console.error("Audio not ready.");
        alert("Please upload an audio file first.");
        return;
    }
    // Ensure AudioContext is resumed after user interaction
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }

    console.log("Starting game...");
    gameRunning = true;
    startTime = Date.now();
    playerHealth = 100; // Reset health
    bullets = []; // Clear previous bullets
    player.position.set(0, -camera.top + 1, 0); // Reset player position
    startButton.disabled = true;
    audioUpload.disabled = true; // Prevent changing audio mid-game
    audioPlayer.play();
    gameLoop();
}

function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    gameRunning = false;
    cancelAnimationFrame(animationFrameId);
    audioPlayer.pause();
    audioPlayer.currentTime = 0; // Reset audio
    startButton.disabled = false;
    audioUpload.disabled = false;
    alert(`${reason}! You survived for ${((Date.now() - startTime) / 1000).toFixed(2)} seconds.`);
    // Reset stats display
    timeSurvivedDisplay.textContent = '0.00';
    intensityDisplay.textContent = '0';
}

function gameLoop() {
    if (!gameRunning) return;

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = Date.now();
    const elapsedTime = (currentTime - startTime) / 1000;
    timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);

    // Audio Analysis
    analyser.getByteFrequencyData(dataArray);
    const averageFrequency = dataArray.reduce((sum, value) => sum + value, 0) / dataArray.length;
    const intensity = Math.max(0, Math.min(1, (averageFrequency - 50) / 100)); // Normalize intensity (adjust thresholds 50 and 100)
    intensityDisplay.textContent = intensity.toFixed(2);

    // Update Game Elements based on Audio
    updatePlayer();
    updateBoss(intensity, elapsedTime);
    updateBullets(intensity, elapsedTime);
    checkCollisions();
    updateEnvironment(intensity);

    renderer.render(scene, camera);

    if (playerHealth <= 0) {
        stopGame("Player defeated");
    }
}

function updatePlayer() {
    const speed = 0.1;
    const halfWidth = (camera.right - camera.left) / 2 - 0.25; // Player half size
    const halfHeight = (camera.top - camera.bottom) / 2 - 0.25;

    if (keys['arrowleft'] || keys['a']) player.position.x -= speed;
    if (keys['arrowright'] || keys['d']) player.position.x += speed;
    if (keys['arrowup'] || keys['w']) player.position.y += speed;
    if (keys['arrowdown'] || keys['s']) player.position.y -= speed;

    // Clamp player position within bounds
    player.position.x = Math.max(-halfWidth, Math.min(halfWidth, player.position.x));
    player.position.y = Math.max(-halfHeight, Math.min(halfHeight, player.position.y));
}

function updateBoss(intensity, elapsedTime) {
    // Simple boss movement based on time/intensity
    boss.position.x = Math.sin(elapsedTime * (0.5 + intensity * 1.5)) * ((camera.right - camera.left) / 3);
    // Scale boss slightly with intensity
    const scale = 1 + intensity * 0.5;
    boss.scale.set(scale, scale, scale);
    boss.material.color.setHSL(0, 1, 0.5 + intensity * 0.2); // Change color based on intensity
}


function spawnBullet(intensity) {
    const bulletGeometry = new THREE.SphereGeometry(0.1 + intensity * 0.1, 8, 8); // Size varies
    const bulletMaterial = new THREE.MeshBasicMaterial({ color: 0xffa500 }); // Orange bullets
    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

    // Spawn near the boss
    bullet.position.copy(boss.position);
    bullet.position.y -= boss.scale.y * 0.75; // Start below the boss center

    // Calculate direction towards player (with some randomness/spread)
    const direction = new THREE.Vector3().subVectors(player.position, bullet.position).normalize();
    const spreadAngle = (Math.random() - 0.5) * Math.PI / 4 * (1 + intensity); // Wider spread with intensity
    direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);

    bullet.userData = {
        velocity: direction.multiplyScalar(0.05 + intensity * 0.15) // Speed varies
    };

    bullets.push(bullet);
    scene.add(bullet);
}

let lastBulletSpawnTime = 0;
function updateBullets(intensity, elapsedTime) {
    // Spawn bullets based on intensity and time
    const spawnRate = 0.5 - intensity * 0.45; // Faster spawn rate with intensity (seconds)
    if (elapsedTime - lastBulletSpawnTime > spawnRate && bullets.length < 100 + intensity * 200) { // Limit max bullets
         // Add more complex patterns based on intensity/time
        const bulletsToSpawn = Math.floor(1 + intensity * 5); // Spawn more bullets at once when intense
        for (let i = 0; i < bulletsToSpawn; i++) {
             spawnBullet(intensity);
        }
        lastBulletSpawnTime = elapsedTime;
    }


    // Move and remove bullets
    const halfWidth = (camera.right - camera.left) / 2;
    const halfHeight = (camera.top - camera.bottom) / 2;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        bullet.position.add(bullet.userData.velocity);

        // Remove bullets that go off-screen
        if (Math.abs(bullet.position.x) > halfWidth + 1 || Math.abs(bullet.position.y) > halfHeight + 1) {
            scene.remove(bullet);
            bullet.geometry.dispose();
            bullet.material.dispose();
            bullets.splice(i, 1);
        }
    }
}

function checkCollisions() {
    const playerBox = new THREE.Box3().setFromObject(player);

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        const bulletBox = new THREE.Box3().setFromObject(bullet);

        if (playerBox.intersectsBox(bulletBox)) {
            // Collision detected!
            playerHealth -= 5; // Reduce health
            console.log("Hit! Health:", playerHealth);
            scene.remove(bullet);
            bullet.geometry.dispose();
            bullet.material.dispose();
            bullets.splice(i, 1);

            // Simple hit feedback (e.g., flash player color)
            player.material.color.set(0xffffff); // Flash white
            setTimeout(() => {
                player.material.color.set(0x00ff00); // Return to green
            }, 100);

            if (playerHealth <= 0) {
                return; // Stop checking further collisions if player is dead
            }
        }
    }
}

function updateEnvironment(intensity) {
    // Change background color slightly based on intensity
    const bgColorIntensity = Math.min(0.3 + intensity * 0.5, 0.8); // More intense color shift
     const hue = 0.6 + intensity * 0.2; // Shift hue slightly (blue towards purple/red)
    renderer.setClearColor(new THREE.Color().setHSL(hue, 0.5, bgColorIntensity * 0.3)); // Dimmer background overall


    // Maybe add particle effects or background distortions later
}


// --- Start ---
init();
`````` index.html
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Audio Boss Battle</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>
    <div id="overlay">
        <h1>Audio Boss Battle</h1>
        <p>Upload an audio file and survive the bullet hell!</p>
        <label for="audio-upload" class="button">Upload Audio</label>
        <input type="file" id="audio-upload" accept="audio/*" style="display: none;">
        <button id="start-button" disabled>Start Game</button>
        <p id="loading-message" style="display: none;">Loading audio...</p>
    </div>
    <div id="game-container" style="display: none;">
        <canvas id="game-canvas"></canvas>
        <!-- Stats moved to top right for better visibility -->
        <div id="stats">
            <p>Time: <span id="time-survived">0.00</span>s</p>
            <p>Intensity: <span id="intensity">0.00</span></p>
            <p>Health: <span id="player-health">100</span></p>
        </div>
    </div>
    <audio id="audio-player" style="display: none;"></audio>

    <script type="importmap">
        {
            "imports": {
                "three": "https://cdn.jsdelivr.net/npm/three@0.163.0/build/three.module.js"
            }
        }
    </script>
    <script type="module" src="script.js"></script>
</body>
</html>

import * as THREE from 'three';

// --- Game Setup ---
const canvas = document.getElementById('game-canvas');
const audioUpload = document.getElementById('audio-upload');
const startButton = document.getElementById('start-button');
const audioPlayer = document.getElementById('audio-player');
const timeSurvivedDisplay = document.getElementById('time-survived');
const intensityDisplay = document.getElementById('intensity');
const playerHealthDisplay = document.getElementById('player-health'); // Added health display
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
let playerHealth = 100; // Starting health
const MAX_HEALTH = 100;

const keys = {};

// Player visual constants
const PLAYER_COLOR_NORMAL = 0x00ff00;
const PLAYER_COLOR_HIT = 0xffffff;
const PLAYER_HIT_DURATION = 150; // ms

// Boss visual constants
const BOSS_COLOR_BASE = new THREE.Color(0xff0000); // Red base
const BOSS_PULSATE_SPEED = 2;

// Bullet visual constants
const BULLET_COLOR_LOW = new THREE.Color(0xffa500); // Orange
const BULLET_COLOR_HIGH = new THREE.Color(0xff4500); // Red-Orange

// --- Initialization ---
function init() {
    // Scene
    scene = new THREE.Scene();

    // Camera (Orthographic for 2D effect)
    const aspect = canvas.clientWidth / canvas.clientHeight;
    const frustumSize = 12; // Slightly larger view
    camera = new THREE.OrthographicCamera(
        frustumSize * aspect / -2,
        frustumSize * aspect / 2,
        frustumSize / 2,
        frustumSize / -2,
        0.1, // Adjusted near plane
        1000
    );
    camera.position.z = 10; // Further back to see more

    // Renderer
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); // alpha true for potential bg effects
    renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    renderer.setClearColor(0x000000, 0); // Transparent background initially

    // Player (Triangle Ship)
    const playerShape = new THREE.Shape();
    playerShape.moveTo(0, 0.3);
    playerShape.lineTo(-0.25, -0.2);
    playerShape.lineTo(0.25, -0.2);
    playerShape.closePath();
    const playerGeometry = new THREE.ShapeGeometry(playerShape);
    const playerMaterial = new THREE.MeshBasicMaterial({ color: PLAYER_COLOR_NORMAL, side: THREE.DoubleSide });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.position.y = -camera.top + 1; // Start near bottom center
    scene.add(player);

    // Boss (More interesting shape - maybe a pulsating sphere/shape)
    const bossGeometry = new THREE.IcosahedronGeometry(0.8, 1); // More complex shape
    const bossMaterial = new THREE.MeshBasicMaterial({ color: BOSS_COLOR_BASE, wireframe: true });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.position.y = camera.top - 1.5; // Start near top center
    scene.add(boss);

    // Handle Resize
    window.addEventListener('resize', onWindowResize, false);
    onWindowResize(); // Initial call

    // Event Listeners
    audioUpload.addEventListener('change', handleAudioUpload);
    startButton.addEventListener('click', startGame);
    document.addEventListener('keydown', (event) => { keys[event.key.toLowerCase()] = true; });
    document.addEventListener('keyup', (event) => { keys[event.key.toLowerCase()] = false; });
}

function onWindowResize() {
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
}

// --- Audio Handling ---
function handleAudioUpload(event) {
    const file = event.target.files[0];
    if (file) {
        loadingMessage.style.display = 'block';
        startButton.disabled = true;
        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;

        // Wait for audio metadata to load before setting up context
        audioPlayer.onloadedmetadata = () => {
            setupAudioContext();
            startButton.disabled = false;
            loadingMessage.style.display = 'none';
            console.log("Audio loaded:", file.name);
        };
        audioPlayer.onerror = () => {
            alert("Error loading audio file.");
            loadingMessage.style.display = 'none';
            startButton.disabled = true;
             // Reset input field
            audioUpload.value = null;
        }

    }
}

function setupAudioContext() {
    if (audioContext) {
        audioContext.close().catch(e => console.error("Error closing previous AudioContext:", e));
    }
    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        source = audioContext.createMediaElementSource(audioPlayer);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 512; // More resolution
        analyser.smoothingTimeConstant = 0.7; // Smoother transitions
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        source.connect(analyser);
        analyser.connect(audioContext.destination);
        console.log("AudioContext setup complete.");
    } catch (e) {
        console.error("Error setting up AudioContext:", e);
        alert("Could not initialize audio processing. Please try a different browser or audio file.");
        startButton.disabled = true;
    }
}


// --- Game Logic ---
function startGame() {
    if (!audioContext || !source || audioPlayer.readyState < 2) { // Check readyState
        console.error("Audio not ready or context failed.");
        alert("Audio is not ready. Please wait or try uploading again.");
        return;
    }
    // Ensure AudioContext is resumed after user interaction
    if (audioContext.state === 'suspended') {
        audioContext.resume().catch(e => console.error("Error resuming AudioContext:", e));
    }

    console.log("Starting game...");
    overlay.style.display = 'none'; // Hide overlay
    gameContainer.style.display = 'block'; // Show game
    onWindowResize(); // Ensure canvas size is correct after display change

    gameRunning = true;
    startTime = Date.now();
    playerHealth = MAX_HEALTH; // Reset health
    playerHealthDisplay.textContent = playerHealth; // Update display
    bullets.forEach(bullet => scene.remove(bullet)); // Clear existing bullet meshes
    bullets = []; // Clear bullet array
    player.position.set(0, -camera.top + 1, 0); // Reset player position
    player.material.color.set(PLAYER_COLOR_NORMAL); // Ensure player color is reset

    // Reset boss
    boss.position.set(0, camera.top - 1.5, 0);
    boss.scale.set(1, 1, 1);

    // No need to disable buttons here as overlay hides them
    audioPlayer.currentTime = 0; // Ensure audio starts from beginning
    audioPlayer.play().catch(e => {
        console.error("Error playing audio:", e);
        alert("Could not start audio playback.");
        stopGame("Audio Playback Error");
    });
    lastBulletSpawnTime = 0; // Reset bullet spawn timer
    lastPatternChangeTime = 0; // Reset pattern change timer
    currentBulletPattern = 'randomSpread'; // Reset bullet pattern


    if (animationFrameId) cancelAnimationFrame(animationFrameId); // Cancel previous loop if any
    gameLoop();
}

function stopGame(reason = "Game Over") {
    console.log(`Stopping game: ${reason}`);
    gameRunning = false;
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    if (audioPlayer) {
        audioPlayer.pause();
        // Don't reset currentTime immediately, let user restart if they want
    }
    // Re-enable controls by showing the overlay
    overlay.style.display = 'flex'; // Or 'block', depending on overlay CSS
    overlay.style.flexDirection = 'column'; // Adjust if needed
    overlay.style.justifyContent = 'center';
    overlay.style.alignItems = 'center';
    gameContainer.style.display = 'none'; // Hide game

    // Add final score to overlay message (optional)
    const finalTime = ((Date.now() - startTime) / 1000).toFixed(2);
    const gameOverMessage = overlay.querySelector('p'); // Get the paragraph in the overlay
    if (gameOverMessage) {
        gameOverMessage.textContent = `${reason}! You survived for ${finalTime} seconds. Upload new audio or try again!`;
    }


    // Reset stats display for next game
    timeSurvivedDisplay.textContent = '0.00';
    intensityDisplay.textContent = '0.00';
    playerHealthDisplay.textContent = MAX_HEALTH; // Reset health display
}

// --- Audio Analysis Helper ---
function getAudioIntensity() {
    if (!analyser) return { average: 0, bass: 0, treble: 0, overallIntensity: 0 };

    analyser.getByteFrequencyData(dataArray);

    const bufferLength = analyser.frequencyBinCount;
    const bassEndIndex = Math.floor(bufferLength * 0.15); // ~0-15% for bass
    const trebleStartIndex = Math.floor(bufferLength * 0.6); // ~60%+ for treble

    let bassSum = 0;
    for (let i = 0; i < bassEndIndex; i++) {
        bassSum += dataArray[i];
    }
    const bassAverage = bassEndIndex > 0 ? bassSum / bassEndIndex : 0;

    let trebleSum = 0;
    for (let i = trebleStartIndex; i < bufferLength; i++) {
        trebleSum += dataArray[i];
    }
    const trebleAverage = (bufferLength - trebleStartIndex) > 0 ? trebleSum / (bufferLength - trebleStartIndex) : 0;


    let overallSum = 0;
    for (let i = 0; i < bufferLength; i++) {
        overallSum += dataArray[i];
    }
    const overallAverage = bufferLength > 0 ? overallSum / bufferLength : 0;

    // Normalize values (0-1 range roughly). Max byte value is 255.
    // These normalization factors might need tuning based on typical music levels.
    const normalizedBass = Math.min(1, bassAverage / 150);
    const normalizedTreble = Math.min(1, trebleAverage / 100);
    const normalizedOverall = Math.min(1, overallAverage / 120);

     // Combine factors for a single intensity value, weighted towards bass for impact
    const overallIntensity = Math.min(1, (normalizedBass * 0.6 + normalizedTreble * 0.2 + normalizedOverall * 0.2));


    return {
        average: normalizedOverall,
        bass: normalizedBass,
        treble: normalizedTreble,
        overallIntensity: overallIntensity // This will be used for most difficulty scaling
    };
}


function gameLoop() {
    if (!gameRunning) return;

    animationFrameId = requestAnimationFrame(gameLoop);

    const currentTime = Date.now();
    const elapsedTime = (currentTime - startTime) / 1000;
    timeSurvivedDisplay.textContent = elapsedTime.toFixed(2);

    // Audio Analysis
    const audioData = getAudioIntensity();
    const intensity = audioData.overallIntensity; // Use the combined intensity measure
    intensityDisplay.textContent = intensity.toFixed(2);

    // Update Game Elements based on Audio
    updatePlayer();
    updateBoss(audioData, elapsedTime);
    updateBullets(audioData, elapsedTime); // Pass full audio data
    checkCollisions();
    updateEnvironment(audioData); // Pass full audio data

    renderer.render(scene, camera);

    if (playerHealth <= 0 && gameRunning) { // Ensure gameRunning check to prevent multiple calls
        stopGame("Player defeated");
    }

    // Check if audio finished playing
     if (audioPlayer.ended && gameRunning) {
        stopGame("Song Finished");
    }
}

function updatePlayer() {
    const speed = 0.15; // Slightly faster player
    const playerSize = 0.3; // Estimated size for boundary check
    const halfWidth = camera.right - playerSize;
    const halfHeight = camera.top - playerSize;


    if (keys['arrowleft'] || keys['a']) player.position.x -= speed;
    if (keys['arrowright'] || keys['d']) player.position.x += speed;
    if (keys['arrowup'] || keys['w']) player.position.y += speed;
    if (keys['arrowdown'] || keys['s']) player.position.y -= speed;

    // Clamp player position within bounds
    player.position.x = Math.max(-halfWidth, Math.min(halfWidth, player.position.x));
    player.position.y = Math.max(-halfHeight, Math.min(halfHeight, player.position.y));
}

function updateBoss(audioData, elapsedTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;

    // Movement based on time and average intensity
    boss.position.x = Math.sin(elapsedTime * (0.4 + audioData.average * 1.2)) * (camera.right * 0.6);

    // Pulsating scale based on bass
    const baseScale = 1.0;
    const pulseAmount = bass * 0.5; // Bass makes it pulse bigger
    const scale = baseScale + Math.sin(elapsedTime * BOSS_PULSATE_SPEED) * pulseAmount;
    boss.scale.set(scale, scale, scale);

    // Color changes based on treble/intensity
     const baseHue = 0; // Red
     const hueShift = audioData.treble * 0.1; // Treble shifts towards orange/yellow
     const saturation = 1;
     const lightness = 0.5 + intensity * 0.2; // Gets brighter with overall intensity
     boss.material.color.setHSL(baseHue + hueShift, saturation, lightness);

    // Rotation
    boss.rotation.x += 0.005 + intensity * 0.01;
    boss.rotation.y += 0.008 + intensity * 0.015;
}

// --- Bullet Spawning and Patterns ---
let lastBulletSpawnTime = 0;
let lastPatternChangeTime = 0;
let currentBulletPattern = 'randomSpread'; // Initial pattern
const patternDuration = 10; // Change pattern every 10 seconds (or based on song structure later)

function spawnBullet(audioData, spawnConfig) {
    const intensity = audioData.overallIntensity;

    // Bullet appearance based on intensity
    const bulletSize = 0.1 + intensity * 0.15;
    const bulletColor = BULLET_COLOR_LOW.clone().lerp(BULLET_COLOR_HIGH, intensity); // Interpolate color

    const bulletGeometry = new THREE.SphereGeometry(bulletSize, 8, 8);
    const bulletMaterial = new THREE.MeshBasicMaterial({ color: bulletColor });
    const bullet = new THREE.Mesh(bulletGeometry, bulletMaterial);

    // Position relative to boss
    bullet.position.copy(boss.position);
    bullet.position.x += spawnConfig.offsetX || 0;
    bullet.position.y += spawnConfig.offsetY || (-boss.scale.y * 0.75); // Default below boss

    // Direction and Speed based on config and intensity
    let direction;
    if (spawnConfig.targetPlayer) {
        direction = new THREE.Vector3().subVectors(player.position, bullet.position).normalize();
    } else {
        direction = spawnConfig.direction ? spawnConfig.direction.clone() : new THREE.Vector3(0, -1, 0); // Default down
    }

    // Apply spread if defined
    if (spawnConfig.spread) {
         const spreadAngle = (Math.random() - 0.5) * spawnConfig.spread * (1 + intensity);
         direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spreadAngle);
    }
     // Apply fixed angle offset if defined (for spirals, arcs)
    if (spawnConfig.angleOffset) {
         direction.applyAxisAngle(new THREE.Vector3(0, 0, 1), spawnConfig.angleOffset);
    }


    const baseSpeed = 0.05;
    const speedVariation = intensity * 0.15; // More intense = faster bullets
    const finalSpeed = baseSpeed + speedVariation + (spawnConfig.speedBonus || 0);

    bullet.userData = {
        velocity: direction.multiplyScalar(finalSpeed),
        spawnTime: performance.now(), // Store spawn time for potential effects
        damage: 5 + Math.floor(intensity * 10) // Damage scales slightly
    };

    bullets.push(bullet);
    scene.add(bullet);
}

function updateBullets(audioData, elapsedTime) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const timeSinceLastSpawn = elapsedTime - lastBulletSpawnTime;

    // --- Pattern Switching ---
    if (elapsedTime - lastPatternChangeTime > patternDuration) {
        const patterns = ['randomSpread', 'targetedStream', 'spiralOut', 'wallSweep'];
        // Bias towards more intense patterns when music is intense
        let nextPatternIndex;
        if (intensity > 0.7) {
            // Higher chance for harder patterns
            const hardPatterns = ['spiralOut', 'wallSweep', 'targetedStream'];
            nextPatternIndex = Math.floor(Math.random() * hardPatterns.length);
            currentBulletPattern = hardPatterns[nextPatternIndex];
        } else {
             nextPatternIndex = Math.floor(Math.random() * patterns.length);
             currentBulletPattern = patterns[nextPatternIndex];
        }

        console.log("Switching pattern to:", currentBulletPattern);
        lastPatternChangeTime = elapsedTime;
        // Reset potentially pattern-specific state here if needed
        spiralAngle = 0;
        wallDirection = 1;
    }


    // --- Bullet Spawning Logic ---
    // Base spawn rate decreases (more bullets) with intensity
    const baseSpawnInterval = 0.4; // seconds
    const intensityFactor = 1.0 - Math.min(0.9, intensity * 0.9); // Don't let interval become zero
    const dynamicSpawnInterval = baseSpawnInterval * intensityFactor;

    if (timeSinceLastSpawn > dynamicSpawnInterval && bullets.length < 200 + intensity * 300) { // Dynamic bullet limit
        executeBulletPattern(currentBulletPattern, audioData, elapsedTime);
        lastBulletSpawnTime = elapsedTime;
    }

    // --- Move and Remove Bullets ---
    const halfWidth = camera.right + 1; // Allow bullets to go slightly off screen before removal
    const halfHeight = camera.top + 1;

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        bullet.position.add(bullet.userData.velocity);

        // Simple gravity effect (optional)
        // bullet.userData.velocity.y -= 0.001;

        // Remove bullets that go way off-screen
        if (Math.abs(bullet.position.x) > halfWidth || Math.abs(bullet.position.y) > halfHeight) {
            scene.remove(bullet);
            bullet.geometry.dispose();
            bullet.material.dispose();
            bullets.splice(i, 1);
        }
    }
}

// --- Bullet Pattern Implementations ---
let spiralAngle = 0; // State for spiral pattern
let wallDirection = 1; // State for wall sweep

function executeBulletPattern(patternName, audioData, elapsedTime) {
    const intensity = audioData.overallIntensity;
    const bulletsToSpawn = Math.floor(1 + intensity * (patternName === 'spiralOut' ? 3 : 5)); // Spawn more for intense patterns

    switch (patternName) {
        case 'randomSpread':
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, { targetPlayer: true, spread: Math.PI / 3 }); // Spread towards player
            }
            break;

        case 'targetedStream':
             // Spawn a tighter stream aimed at player, more bullets with intensity
             const numStreams = 1 + Math.floor(intensity * 2);
             for(let i = 0; i < numStreams; i++) {
                 spawnBullet(audioData, { targetPlayer: true, spread: Math.PI / 12, speedBonus: 0.02 }); // Tighter spread, slightly faster
             }
            break;

        case 'spiralOut':
            const spiralSpeed = 0.1 + intensity * 0.2;
            const bulletsPerSpiralStep = 2 + Math.floor(intensity * 4);
            for (let i = 0; i < bulletsPerSpiralStep; i++) {
                const angle = spiralAngle + (i * (Math.PI * 2 / bulletsPerSpiralStep));
                const direction = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
                 spawnBullet(audioData, { direction: direction, speedBonus: 0.01, offsetY: 0 }); // Spawn from boss center for spiral
            }
            spiralAngle += spiralSpeed;
            break;

        case 'wallSweep':
            const wallBullets = 5 + Math.floor(intensity * 10);
            const wallWidth = camera.right * 1.5; // Width of the wall
            for(let i = 0; i < wallBullets; i++) {
                const offsetX = -wallWidth/2 + (i / (wallBullets - 1)) * wallWidth;
                 // Alternate direction slightly based on bass hits maybe?
                const direction = new THREE.Vector3(wallDirection * (audioData.bass * 0.2 - 0.1), -1, 0).normalize(); // Slight horizontal push based on direction/bass
                spawnBullet(audioData, { offsetX: offsetX, offsetY: -0.5, direction: direction, speedBonus: -0.01}); // Start slightly lower, slower
            }
             // Basic sweep back and forth - could be linked to time or song sections
            if(Math.random() < 0.05) { // Randomly change direction occasionally
                 wallDirection *= -1;
            }
            break;

        default: // Fallback to random spread
            for (let i = 0; i < bulletsToSpawn; i++) {
                spawnBullet(audioData, { targetPlayer: true, spread: Math.PI / 3 });
            }
            break;
    }

}


function checkCollisions() {
    // Use bounding sphere for potentially better (though less accurate) performance
    const playerRadius = 0.25; // Approximate radius of the player ship
    const playerWorldPos = player.position; // Already in world space

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        const bulletRadius = bullet.geometry.parameters.radius;
        const bulletWorldPos = bullet.position;

        const distanceSq = playerWorldPos.distanceToSquared(bulletWorldPos);
        const radiiSumSq = (playerRadius + bulletRadius) * (playerRadius + bulletRadius);

        if (distanceSq < radiiSumSq) {
            // Collision detected!
            const damage = bullet.userData.damage || 5; // Use damage from bullet data
            playerHealth -= damage;
            playerHealth = Math.max(0, playerHealth); // Clamp health at 0
            playerHealthDisplay.textContent = playerHealth; // Update health display

            console.log(`Hit! Damage: ${damage}, Health: ${playerHealth}`);

            // Remove bullet
            scene.remove(bullet);
            bullet.geometry.dispose();
            bullet.material.dispose();
            bullets.splice(i, 1);

            // Player hit feedback
            player.material.color.set(PLAYER_COLOR_HIT); // Flash white
            setTimeout(() => {
                 // Check if still alive before reverting color
                 if (gameRunning) {
                    player.material.color.set(PLAYER_COLOR_NORMAL); // Return to green
                 }
            }, PLAYER_HIT_DURATION);

            // Camera shake effect on hit (optional)
            shakeCamera(0.1, 100);


            // No need to check further if health is 0, gameLoop will handle stopping
            if (playerHealth <= 0) {
                return;
            }
        }
    }
}


// --- Environment Effects ---

let cameraShakeIntensity = 0;
let cameraShakeDuration = 0;
let cameraShakeStartTime = 0;
const originalCameraPos = new THREE.Vector3(); // Store original position if needed, though orthographic doesn't move much

function shakeCamera(intensity, duration) {
    cameraShakeIntensity = intensity;
    cameraShakeDuration = duration;
    cameraShakeStartTime = performance.now();
     // Assuming orthographic camera doesn't move, we apply shake by offsetting projection? No, offset position slightly.
     originalCameraPos.copy(camera.position); // Store original Z mostly
}

function updateEnvironment(audioData) {
    const intensity = audioData.overallIntensity;
    const bass = audioData.bass;
    const treble = audioData.treble;

    // --- Background Color Pulsing ---
    // Base color set by intensity, pulsing effect added by bass
    const baseHue = 0.6 + intensity * 0.2; // Shift hue (blue towards purple/red)
    const baseLightness = 0.05 + intensity * 0.1; // Base darkness/brightness
    const pulseLightness = bass * 0.1; // Bass makes it pulse brighter
    const currentLightness = baseLightness + pulseLightness * (0.5 + Math.sin(performance.now() * 0.01) * 0.5); // Smooth pulse

    const bgColor = new THREE.Color().setHSL(baseHue, 0.6, currentLightness);
    // Set background color on the container for non-canvas background
    gameContainer.style.backgroundColor = bgColor.getStyle();


    // --- Camera Shake Update ---
    if (cameraShakeDuration > 0) {
        const elapsed = performance.now() - cameraShakeStartTime;
        if (elapsed < cameraShakeDuration) {
            const shakeAmount = cameraShakeIntensity * (1 - elapsed / cameraShakeDuration); // Decrease shake over time
            camera.position.x = originalCameraPos.x + (Math.random() - 0.5) * shakeAmount;
            camera.position.y = originalCameraPos.y + (Math.random() - 0.5) * shakeAmount;
        } else {
            cameraShakeDuration = 0;
            camera.position.copy(originalCameraPos); // Reset position
        }
    }

    // --- Potential Future Effects ---
    // - Particle system reacting to treble?
    // - Screen distortion/warp effects based on bass drops?
    // - Rotating background elements?
}


// --- Start ---
init();
// Don't start game loop immediately, wait for user interaction

