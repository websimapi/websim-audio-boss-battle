import * as THREE from 'three';

// --- DOM Elements ---
const overlay = document.getElementById('overlay');
const controlsDiv = document.getElementById('controls');
const audioUpload = document.getElementById('audio-upload');
const startButton = document.getElementById('start-button');
const loadingMessage = document.getElementById('loading-message');
const gameContainer = document.getElementById('game-container');
const gameCanvas = document.getElementById('game-canvas');
const statsDiv = document.getElementById('stats');
const playerHealthSpan = document.getElementById('player-health');
const timeSurvivedSpan = document.getElementById('time-survived');
const intensitySpan = document.getElementById('intensity');
const jumpStatusSpan = document.getElementById('jump-status');
const audioPlayer = document.getElementById('audio-player');
const controlSchemeRadios = document.querySelectorAll('input[name="control-scheme"]');

// --- Game State ---
let gameState = 'menu'; // 'menu', 'loading', 'playing', 'gameover'
let audioContext;
let analyser;
let dataArray;
let source;
let audioLoaded = false;
let startTime = 0;
let elapsedTime = 0;
let playerHealth = 100;
let currentControlScheme = 'wasd'; // 'wasd' or 'mouse'
let isJumping = false;
let jumpStartTime = 0;
const JUMP_DURATION = 3000; // 3 seconds
const JUMP_COOLDOWN = 8000; // 8 seconds
let lastJumpEndTime = -JUMP_COOLDOWN; // Allow immediate first jump

// --- Three.js Variables ---
let scene, camera, renderer;
let player, boss;
const bullets = [];
let playerTargetPosition = new THREE.Vector3(); // For mouse control
const keysPressed = {}; // For WASD control
let mousePosition = { x: 0, y: 0 }; // Normalized mouse position (-1 to 1)
let isMouseInside = true; // Track if mouse is inside the canvas

// --- Constants ---
const PLAYER_SIZE = 0.5;
const PLAYER_SPEED = 0.15;
const BOSS_SIZE = 2;
const BULLET_BASE_SPEED = 0.08;
const BULLET_SPAWN_RATE_FACTOR = 50; // Lower is faster spawn
const INTENSITY_THRESHOLD = 140; // Value above which bullets spawn more rapidly
const MAX_BULLETS = 150;
const DAMAGE_PER_BULLET = 10;
const DAMAGE_PER_BOSS_COLLISION = 15; // Higher damage for boss collision
const COLLISION_COOLDOWN = 500; // 0.5 seconds invulnerability after hit
let lastHitTime = 0;
const PLAYER_JUMP_HEIGHT = 1.5;
const PLAYER_SHADOW_SIZE = PLAYER_SIZE * 0.8;

// --- Initialization ---
function initThree() {
    scene = new THREE.Scene();

    // Camera setup
    const aspect = gameCanvas.clientWidth / gameCanvas.clientHeight;
    camera = new THREE.PerspectiveCamera(75, aspect, 0.1, 1000);
    camera.position.z = 15;

    // Renderer setup
    renderer = new THREE.WebGLRenderer({ canvas: gameCanvas, antialias: true });
    renderer.setSize(gameCanvas.clientWidth, gameCanvas.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(5, 10, 7.5);
    directionalLight.castShadow = true; // Enable shadow casting
    scene.add(directionalLight);

    // Player setup
    const playerGeometry = new THREE.SphereGeometry(PLAYER_SIZE, 32, 16);
    const playerMaterial = new THREE.MeshPhongMaterial({ color: 0x00ff00 });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.position.y = -5; // Start position
    player.castShadow = true;
    player.receiveShadow = false; // Player shouldn't receive its own shadow significantly
    scene.add(player);
    playerTargetPosition.copy(player.position); // Initialize target position

    // Player shadow setup
    const shadowGeometry = new THREE.CircleGeometry(PLAYER_SHADOW_SIZE, 32);
    const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4 });
    player.shadowMesh = new THREE.Mesh(shadowGeometry, shadowMaterial);
    player.shadowMesh.rotation.x = -Math.PI / 2; // Rotate to be flat on the ground
    player.shadowMesh.position.y = -7; // Position slightly below the player's base y
    player.shadowMesh.visible = false; // Initially hidden
    scene.add(player.shadowMesh);

    // Boss setup
    const bossGeometry = new THREE.IcosahedronGeometry(BOSS_SIZE, 1); // More complex shape
    const bossMaterial = new THREE.MeshPhongMaterial({ color: 0xff0000, flatShading: true });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.position.y = 5; // Positioned above the player
    boss.castShadow = true;
    boss.receiveShadow = false;
    scene.add(boss);

    // Ground plane (for shadows)
    const planeGeometry = new THREE.PlaneGeometry(40, 40);
    const planeMaterial = new THREE.ShadowMaterial({ opacity: 0.3 }); // Material to receive shadows
    const plane = new THREE.Mesh(planeGeometry, planeMaterial);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = -7.1; // Slightly below player shadow
    plane.receiveShadow = true;
    scene.add(plane);

    // Set shadow properties for the light
    directionalLight.shadow.mapSize.width = 1024;
    directionalLight.shadow.mapSize.height = 1024;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 50;

    // Initial resize
    handleResize();
}

function initAudio(audioBuffer) {
    if (audioContext) {
        audioContext.close(); // Close previous context if exists
    }
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256; // Smaller FFT size for faster analysis

    const bufferLength = analyser.frequencyBinCount;
    dataArray = new Uint8Array(bufferLength);

    source = audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(analyser);
    analyser.connect(audioContext.destination); // Connect analyser to output

    audioLoaded = true;
    startButton.disabled = false;
    loadingMessage.style.display = 'none';
    overlay.querySelector('p').textContent = 'Audio loaded. Ready to start!';
    console.log("Audio initialized");
}

// --- Game Loop ---
function animate() {
    if (gameState !== 'playing') return;

    const currentTime = performance.now();
    elapsedTime = (currentTime - startTime) / 1000; // Time in seconds
    timeSurvivedSpan.textContent = elapsedTime.toFixed(2);

    // Audio Analysis
    analyser.getByteFrequencyData(dataArray);
    const intensity = calculateIntensity(dataArray);
    intensitySpan.textContent = intensity.toFixed(2);

    // Update Boss appearance/behavior based on intensity
    const bossScale = 1 + intensity / 500; // Scale boss slightly with intensity
    boss.scale.set(bossScale, bossScale, bossScale);
    boss.rotation.x += 0.01 + intensity / 10000;
    boss.rotation.y += 0.015 + intensity / 12000;
    // Move boss side to side slowly
    boss.position.x = Math.sin(currentTime * 0.0005) * 5;

    // Player Movement
    updatePlayerPosition(currentTime);

    // Player Jump Logic
    handleJump(currentTime);

    // Bullet Spawning
    maybeSpawnBullet(intensity, currentTime);

    // Update Bullets
    updateBullets();

    // Collision Detection
    checkCollisions(currentTime);

    // Check Game Over
    if (playerHealth <= 0) {
        gameOver();
        return; // Stop the loop for this frame
    }

    // Render Scene
    renderer.render(scene, camera);

    requestAnimationFrame(animate);
}

// --- Game Logic ---
function startGame() {
    console.log("Starting game...");
    if (!audioLoaded || !source) {
        console.error("Audio not ready or source is invalid.");
        return;
    }

    // Reset game state
    playerHealth = 100;
    elapsedTime = 0;
    bullets.forEach(bullet => scene.remove(bullet.mesh)); // Remove existing bullet meshes
    bullets.length = 0; // Clear bullets array
    player.position.set(0, -5, 0); // Reset player position
    playerTargetPosition.copy(player.position);
    lastHitTime = 0; // Reset invulnerability timer
    isJumping = false;
    lastJumpEndTime = -JUMP_COOLDOWN; // Reset jump cooldown
    updateJumpStatusUI(); // Update UI immediately
    gameState = 'playing';

    // Reset and start audio
    if (source.buffer) { // Check if buffer exists before trying to start
        // Re-create source node if it has already been played
        if (source.playbackState === source.PLAYING_STATE || source.playbackState === source.FINISHED_STATE) {
            const buffer = source.buffer; // Keep the buffer
             if (audioContext) { // Disconnect old source if context exists
                source.disconnect();
            }
             source = audioContext.createBufferSource();
             source.buffer = buffer;
             source.connect(analyser);
        }
         try {
            // Ensure context is running (important after user interaction)
            if (audioContext.state === 'suspended') {
                audioContext.resume();
            }
            source.start(0);
            console.log("Audio started");
         } catch (error) {
             console.error("Error starting audio:", error);
             gameOver("Error starting audio."); // Go to game over if audio fails
             return;
         }

    } else {
        console.error("Audio buffer is missing.");
        gameOver("Audio error.");
        return;
    }

    startTime = performance.now();

    // Hide overlay, show game
    overlay.style.display = 'none';
    gameContainer.style.display = 'block';
    statsDiv.style.display = 'block'; // Ensure stats are visible

    // Start animation loop
    animate();
}

function gameOver(message = "Game Over!") {
    console.log("Game Over");
    gameState = 'gameover';

    // Stop audio safely
     if (source && source.buffer && source.playbackState === source.PLAYING_STATE) {
        try {
            source.stop();
            console.log("Audio stopped.");
        } catch (e) {
            console.warn("Audio source likely already stopped:", e);
        }
    }

    // Show overlay with final stats
    overlay.style.display = 'flex';
    gameContainer.style.display = 'none';
    statsDiv.style.display = 'none'; // Hide stats in game over screen
    overlay.querySelector('h2').textContent = message;
    overlay.querySelector('p').textContent = `You survived for ${elapsedTime.toFixed(2)} seconds. Play again?`;
    startButton.textContent = 'Restart Game';
    startButton.disabled = !audioLoaded; // Re-enable if audio is loaded
    controlsDiv.style.display = 'flex'; // Show controls again
}

function calculateIntensity(dataArray) {
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i];
    }
    // Normalize intensity (average value) - scale as needed for gameplay
    return (sum / dataArray.length);
}

function updatePlayerPosition(currentTime) {
    const moveVector = new THREE.Vector3(0, 0, 0);
    if (currentControlScheme === 'wasd') {
        if (keysPressed['w'] || keysPressed['ArrowUp']) moveVector.y += 1;
        if (keysPressed['s'] || keysPressed['ArrowDown']) moveVector.y -= 1;
        if (keysPressed['a'] || keysPressed['ArrowLeft']) moveVector.x -= 1;
        if (keysPressed['d'] || keysPressed['ArrowRight']) moveVector.x += 1;

        if (moveVector.lengthSq() > 0) {
            moveVector.normalize().multiplyScalar(PLAYER_SPEED);
            playerTargetPosition.add(moveVector);
        }
         // Use LERP for smoother WASD movement towards target
        player.position.lerp(playerTargetPosition, 0.2);

    } else { // 'mouse' control
        // Calculate target position based on normalized mouse coordinates
        const vector = new THREE.Vector3(mousePosition.x, mousePosition.y, 0.5);
        vector.unproject(camera);
        const dir = vector.sub(camera.position).normalize();
        const distance = -camera.position.z / dir.z;
        playerTargetPosition = camera.position.clone().add(dir.multiplyScalar(distance));

         // Clamp target position if mouse is outside canvas
        if (!isMouseInside) {
            const bounds = getCameraVisibleBounds();
             playerTargetPosition.x = THREE.MathUtils.clamp(playerTargetPosition.x, bounds.min.x + PLAYER_SIZE, bounds.max.x - PLAYER_SIZE);
             playerTargetPosition.y = THREE.MathUtils.clamp(playerTargetPosition.y, bounds.min.y + PLAYER_SIZE, bounds.max.y - PLAYER_SIZE);
        }

        // Lerp (linear interpolation) towards the target position for smooth following
        player.position.lerp(playerTargetPosition, 0.1);
    }

     // Keep player within bounds regardless of control scheme
    const bounds = getCameraVisibleBounds();
    player.position.x = THREE.MathUtils.clamp(player.position.x, bounds.min.x + PLAYER_SIZE, bounds.max.x - PLAYER_SIZE);
    player.position.y = THREE.MathUtils.clamp(player.position.y, bounds.min.y + PLAYER_SIZE, bounds.max.y - PLAYER_SIZE);

    // Keep target position in sync if using WASD and hitting boundary
    if(currentControlScheme === 'wasd'){
         playerTargetPosition.x = player.position.x;
         playerTargetPosition.y = player.position.y;
    }

    // Update shadow position based on player's XZ, keeping Y fixed
    if (player.shadowMesh) {
        player.shadowMesh.position.x = player.position.x;
        player.shadowMesh.position.z = player.position.z; // In case player moves in Z
    }
}

function handleJump(currentTime) {
    const jumpCooldownRemaining = (lastJumpEndTime + JUMP_COOLDOWN - currentTime) / 1000;

    if (isJumping) {
        const jumpElapsedTime = currentTime - jumpStartTime;
        if (jumpElapsedTime >= JUMP_DURATION) {
            // End jump
            isJumping = false;
            lastJumpEndTime = currentTime;
            player.position.y = -5; // Return to base Y level
            player.shadowMesh.visible = false; // Hide shadow
             updateJumpStatusUI();
        } else {
            // Parabolic jump motion (simple version)
            const jumpProgress = jumpElapsedTime / JUMP_DURATION;
            player.position.y = -5 + Math.sin(jumpProgress * Math.PI) * PLAYER_JUMP_HEIGHT;
             // Update shadow position and scale
             player.shadowMesh.position.y = -7; // Keep shadow on the ground plane
             const shadowScale = PLAYER_SHADOW_SIZE * (1 - Math.sin(jumpProgress * Math.PI) * 0.5); // Shadow shrinks slightly at peak
             player.shadowMesh.scale.set(shadowScale, shadowScale, 1);
             player.shadowMesh.material.opacity = 0.4 * (1 - Math.sin(jumpProgress * Math.PI) * 0.5); // Fade slightly
            jumpStatusSpan.textContent = `Jumping (${((JUMP_DURATION - jumpElapsedTime)/1000).toFixed(1)}s)`;
        }
    } else {
        // Update cooldown display if needed
        if (jumpCooldownRemaining > 0) {
            updateJumpStatusUI(jumpCooldownRemaining);
        } else {
            updateJumpStatusUI(); // Ready
        }
    }
}

function attemptJump(currentTime) {
     if (gameState !== 'playing') return;
     const timeSinceLastJumpEnd = currentTime - lastJumpEndTime;
     if (!isJumping && timeSinceLastJumpEnd >= JUMP_COOLDOWN) {
         isJumping = true;
         jumpStartTime = currentTime;
         player.shadowMesh.visible = true; // Show shadow
         player.shadowMesh.scale.set(PLAYER_SHADOW_SIZE, PLAYER_SHADOW_SIZE, 1); // Reset shadow scale
         player.shadowMesh.material.opacity = 0.4; // Reset shadow opacity
         updateJumpStatusUI(); // Update UI to "Jumping"
     }
 }

 function updateJumpStatusUI(cooldownRemaining = 0) {
     if (isJumping) {
         // Handled within handleJump loop
     } else if (cooldownRemaining > 0) {
         jumpStatusSpan.textContent = `Cooldown (${cooldownRemaining.toFixed(1)}s)`;
         jumpStatusSpan.style.color = '#ffcc00'; // Yellowish for cooldown
     } else {
         jumpStatusSpan.textContent = 'Ready';
         jumpStatusSpan.style.color = '#00ff00'; // Green for ready
     }
 }

function maybeSpawnBullet(intensity, currentTime) {
    // Throttle bullet spawning based on intensity and time
    // Higher intensity = higher chance to spawn
    const spawnChance = intensity / BULLET_SPAWN_RATE_FACTOR; // Adjust factor for difficulty
    const volumeBasedSize = Math.max(0.1, Math.min(1.0, intensity / 150)); // Clamp size

    if (Math.random() * 255 < spawnChance && bullets.length < MAX_BULLETS) {
        const bulletGeometry = new THREE.SphereGeometry(volumeBasedSize * 0.5, 8, 6); // Size based on volume
        const bulletMaterial = new THREE.MeshPhongMaterial({
            color: 0xffa500, // Orange bullets
            emissive: 0xcc8400, // Give them a glow
        });
        const bulletMesh = new THREE.Mesh(bulletGeometry, bulletMaterial);

        // Spawn from boss position towards player's general area
        bulletMesh.position.copy(boss.position);

        const targetPosition = player.position.clone().add(
             // Add some randomness to the target
             new THREE.Vector3(
                 (Math.random() - 0.5) * 5,
                 (Math.random() - 0.5) * 3,
                  0 // Keep bullets primarily in XY plane relative to boss/player
             )
         );

        const direction = targetPosition.sub(boss.position).normalize();
        const speed = BULLET_BASE_SPEED + intensity / 2000; // Faster bullets with intensity

        const bullet = {
            mesh: bulletMesh,
            velocity: direction.multiplyScalar(speed),
            spawnTime: currentTime,
            size: volumeBasedSize // Store size for potential effects later
        };

        bullets.push(bullet);
        scene.add(bulletMesh);
    }
}

function updateBullets() {
    const bounds = getCameraVisibleBounds(2); // Check slightly outside bounds

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        bullet.mesh.position.add(bullet.velocity);

        // Remove bullets that go way off-screen
        if (bullet.mesh.position.x < bounds.min.x - 5 || bullet.mesh.position.x > bounds.max.x + 5 ||
            bullet.mesh.position.y < bounds.min.y - 5 || bullet.mesh.position.y > bounds.max.y + 5) {
            scene.remove(bullet.mesh);
            bullets.splice(i, 1);
        }
    }
}

function checkCollisions(currentTime) {
    if (currentTime - lastHitTime < COLLISION_COOLDOWN) {
        player.material.color.setHex(0xffff00); // Indicate invulnerability (yellow)
        return; // Invulnerable
    } else {
         player.material.color.setHex(0x00ff00); // Back to normal color
    }

    // Player vs Bullets
    const playerCollider = new THREE.Sphere(player.position, PLAYER_SIZE);
    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        const bulletCollider = new THREE.Sphere(bullet.mesh.position, bullet.size * 0.5); // Use bullet's actual size

        if (playerCollider.intersectsSphere(bulletCollider)) {
            console.log("Hit by bullet!");
            playerHealth -= DAMAGE_PER_BULLET;
            playerHealthSpan.textContent = Math.max(0, playerHealth); // Don't go below 0
            scene.remove(bullet.mesh); // Remove the bullet
             bullets.splice(i, 1);
             lastHitTime = currentTime; // Start cooldown
             player.material.color.setHex(0xff0000); // Flash red on hit
             // Add screen shake or other feedback here if desired
            break; // Only process one hit per frame for performance
        }
    }

     // Player vs Boss
     const bossCollider = new THREE.Sphere(boss.position, BOSS_SIZE);
     if (playerCollider.intersectsSphere(bossCollider)) {
         console.log("Hit by boss!");
         playerHealth -= DAMAGE_PER_BOSS_COLLISION;
         playerHealthSpan.textContent = Math.max(0, playerHealth);
         lastHitTime = currentTime; // Start cooldown
         player.material.color.setHex(0xff0000); // Flash red on hit
         // Maybe push player away slightly?
         const pushDirection = player.position.clone().sub(boss.position).normalize();
         player.position.add(pushDirection.multiplyScalar(0.5));
     }

}

// --- Utility Functions ---
function getCameraVisibleBounds(margin = 0) {
    const vFOV = THREE.MathUtils.degToRad(camera.fov);
    const height = 2 * Math.tan(vFOV / 2) * Math.abs(camera.position.z);
    const width = height * camera.aspect;
    return {
        min: { x: -width / 2 - margin, y: -height / 2 - margin },
        max: { x: width / 2 + margin, y: height / 2 + margin }
    };
}

function handleResize() {
    const width = gameContainer.clientWidth;
    const height = gameContainer.clientHeight;

    if (!renderer || !camera) return; // Exit if Three.js isn't initialized yet

    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
}

// --- Event Listeners ---
audioUpload.addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            loadingMessage.style.display = 'block';
            startButton.disabled = true;
            overlay.querySelector('p').textContent = 'Loading audio...';

            audioContext = new (window.AudioContext || window.webkitAudioContext)(); // Create context here for decoding
             audioContext.decodeAudioData(e.target.result)
             .then(buffer => {
                 console.log("Audio decoded successfully");
                 audioPlayer.src = URL.createObjectURL(file); // Use for potential <audio> tag, though we use Web Audio API
                 initAudio(buffer); // Initialize analyser etc. with the decoded buffer
             })
             .catch(error => {
                 console.error("Error decoding audio data:", error);
                 loadingMessage.style.display = 'none';
                 overlay.querySelector('p').textContent = 'Error loading audio. Please try a different file.';
                 startButton.disabled = true;
                 audioLoaded = false;
                  if(audioContext) audioContext.close(); // Close context on error
             });

        };
        reader.readAsArrayBuffer(file); // Read as ArrayBuffer for decodeAudioData
    }
});

startButton.addEventListener('click', () => {
    if (gameState === 'playing') return; // Prevent multiple starts
    startGame();
});

window.addEventListener('resize', handleResize);

// Control Scheme Selection
controlSchemeRadios.forEach(radio => {
    radio.addEventListener('change', (event) => {
        currentControlScheme = event.target.value;
        console.log("Control scheme changed to:", currentControlScheme);
        // Reset keys pressed if switching away from WASD
        if (currentControlScheme !== 'wasd') {
             Object.keys(keysPressed).forEach(key => keysPressed[key] = false);
        }
    });
});

// Keyboard Controls (WASD)
document.addEventListener('keydown', (event) => {
    if (currentControlScheme === 'wasd' && gameState === 'playing') {
        keysPressed[event.key.toLowerCase()] = true;
    }
     // Jump Action (Spacebar)
    if (event.code === 'Space' && gameState === 'playing') {
         event.preventDefault(); // Prevent page scroll if space is pressed
         attemptJump(performance.now());
     }
});

document.addEventListener('keyup', (event) => {
    if (currentControlScheme === 'wasd' && gameState === 'playing') {
        keysPressed[event.key.toLowerCase()] = false;
    }
});

// Mouse Controls
gameCanvas.addEventListener('mousemove', (event) => {
     if (currentControlScheme !== 'mouse' || gameState !== 'playing') return;

    const rect = gameCanvas.getBoundingClientRect();
    // Calculate normalized device coordinates (-1 to +1)
    mousePosition.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mousePosition.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
     isMouseInside = true; // Mouse is inside when moving over canvas
});

gameCanvas.addEventListener('mouseleave', () => {
     if (currentControlScheme === 'mouse' && gameState === 'playing') {
         isMouseInside = false;
         console.log("Mouse left canvas");
         // Player will continue moving towards the last known edge position
         // The clamping in updatePlayerPosition handles keeping it at the edge
     }
 });

 gameCanvas.addEventListener('mouseenter', () => {
     if (currentControlScheme === 'mouse' && gameState === 'playing') {
         isMouseInside = true;
         console.log("Mouse entered canvas");
     }
 });

// --- Initial Setup ---
initThree(); // Initialize Three.js scene setup first
handleResize(); // Set initial size

// Show overlay initially
overlay.style.display = 'flex';
gameContainer.style.display = 'none';
statsDiv.style.display = 'none';