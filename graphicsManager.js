import * as THREE from 'three';
import * as Constants from './constants.js';
import * as State from './state.js'; // Import State to access game state
import { getCameraVisibleBounds } from './utils.js';

let scene, camera, renderer;
let player, boss;
let bullets = []; // Store bullet objects { mesh, velocity, spawnTime, size }
let playerTargetPosition = new THREE.Vector3();
let animationFrameId = null;
let gameLoopCallback = null;
let lastTimestamp = 0;

// --- Initialization ---
export function initThree(canvas) {
    if (!canvas) {
        console.error("Canvas element not provided for Three.js initialization.");
        return;
    }

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111111); // Set background color here

    // Camera setup
    const aspect = canvas.clientWidth / canvas.clientHeight;
    camera = new THREE.PerspectiveCamera(75, aspect, 0.1, 1000);
    camera.position.z = 15;

    // Renderer setup
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    renderer.setSize(canvas.clientWidth, canvas.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap; // Softer shadows

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6); // Slightly brighter ambient
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.9); // Slightly brighter directional
    directionalLight.position.set(5, 15, 10); // Higher angle
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 1024;
    directionalLight.shadow.mapSize.height = 1024;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 50;
     // Adjust shadow camera bounds if needed
     directionalLight.shadow.camera.left = -20;
     directionalLight.shadow.camera.right = 20;
     directionalLight.shadow.camera.top = 20;
     directionalLight.shadow.camera.bottom = -20;
    scene.add(directionalLight);
    // const shadowHelper = new THREE.CameraHelper( directionalLight.shadow.camera ); // DEBUG
    // scene.add( shadowHelper ); // DEBUG

    // Player setup
    const playerGeometry = new THREE.SphereGeometry(Constants.PLAYER_SIZE, 32, 16);
    // Use MeshStandardMaterial for better lighting response
    const playerMaterial = new THREE.MeshStandardMaterial({
        color: 0x00cc00, // Slightly different green
        metalness: 0.3,
        roughness: 0.6,
    });
    player = new THREE.Mesh(playerGeometry, playerMaterial);
    player.position.y = Constants.PLAYER_BASE_Y;
    player.castShadow = true;
    player.receiveShadow = false;
    scene.add(player);
    playerTargetPosition.copy(player.position); // Initialize target position

    // Player shadow setup
    const shadowGeometry = new THREE.CircleGeometry(Constants.PLAYER_SHADOW_SIZE, 32);
    const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: Constants.PLAYER_SHADOW_OPACITY });
    player.shadowMesh = new THREE.Mesh(shadowGeometry, shadowMaterial);
    player.shadowMesh.rotation.x = -Math.PI / 2; // Rotate to be flat
    player.shadowMesh.position.y = Constants.PLAYER_SHADOW_BASE_Y; // Position on the ground plane level
    player.shadowMesh.visible = false; // Initially hidden
    scene.add(player.shadowMesh);

    // Boss setup
    const bossGeometry = new THREE.IcosahedronGeometry(Constants.BOSS_SIZE, 1);
    const bossMaterial = new THREE.MeshStandardMaterial({
        color: 0xff0000,
        metalness: 0.4,
        roughness: 0.5,
        flatShading: true
     });
    boss = new THREE.Mesh(bossGeometry, bossMaterial);
    boss.position.y = Constants.BOSS_BASE_Y;
    boss.castShadow = true;
    boss.receiveShadow = false;
    scene.add(boss);

    // Ground plane (for shadows)
    const planeGeometry = new THREE.PlaneGeometry(50, 50); // Larger plane
    const planeMaterial = new THREE.ShadowMaterial({ opacity: 0.3 });
    const plane = new THREE.Mesh(planeGeometry, planeMaterial);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = Constants.PLAYER_SHADOW_BASE_Y - 0.01; // Slightly below shadow mesh y
    plane.receiveShadow = true;
    scene.add(plane);

    console.log("Three.js initialized.");
}

// --- Animation Loop ---
function animate(timestamp) {
    if (!gameLoopCallback) {
        console.warn("Animation loop running without a callback.");
        animationFrameId = requestAnimationFrame(animate); // Keep requesting? Or stop? Decide behavior.
        return;
    }

    const timeDelta = timestamp - (lastTimestamp || timestamp); // Calculate delta time in ms
    lastTimestamp = timestamp;

    // Execute the main game loop logic provided by the coordinator
    const continueLoop = gameLoopCallback(timestamp, timeDelta);

    if (continueLoop) {
        // Render the scene AFTER updates
        renderer.render(scene, camera);
        // Request next frame
        animationFrameId = requestAnimationFrame(animate);
    } else {
        // Stop the loop if callback returns false (e.g., game over)
        console.log("Animation loop stopped by callback.");
        stopAnimationLoop();
    }
}

export function startAnimationLoop(callback) {
    if (animationFrameId) {
        console.warn("Animation loop already running.");
        return; // Avoid multiple loops
    }
    console.log("Starting animation loop.");
    gameLoopCallback = callback;
    lastTimestamp = performance.now(); // Reset timestamp for delta calculation
    animationFrameId = requestAnimationFrame(animate);
}

export function stopAnimationLoop() {
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
        gameLoopCallback = null; // Clear callback
        lastTimestamp = 0;
        console.log("Animation loop stopped.");
    }
}

// --- Updates (Called by gameLoopCallback) ---
export function updateGraphics(currentTime, timeDelta, intensity, keysPressed, mousePosition, isMouseInside, controlScheme) {
    updateBoss(currentTime, intensity);
    updatePlayerPosition(timeDelta, keysPressed, mousePosition, isMouseInside, controlScheme); // Pass relevant state
    handleJump(currentTime); // Needs access to player and state
    updateBullets(timeDelta); // Pass delta time for frame-rate independence
}

function updateBoss(currentTime, intensity) {
    const bossScale = 1 + intensity / 500;
    boss.scale.set(bossScale, bossScale, bossScale);
    boss.rotation.x += (0.01 + intensity / 10000) ;
    boss.rotation.y += (0.015 + intensity / 12000);
    boss.position.x = Math.sin(currentTime * 0.0005) * 5; // Use game time for consistent movement
}

function updatePlayerPosition(timeDelta, keysPressed, mousePosition, isMouseInside, controlScheme) {
    const moveSpeed = Constants.PLAYER_SPEED ; // Adjust speed based on delta time if needed, but it's more like max speed

     // Determine target position based on control scheme
    if (controlScheme === 'wasd') {
        const moveVector = new THREE.Vector3(0, 0, 0);
        if (keysPressed['w'] || keysPressed['arrowup']) moveVector.y += 1;
        if (keysPressed['s'] || keysPressed['arrowdown']) moveVector.y -= 1;
        if (keysPressed['a'] || keysPressed['arrowleft']) moveVector.x -= 1;
        if (keysPressed['d'] || keysPressed['arrowright']) moveVector.x += 1;

        if (moveVector.lengthSq() > 0) {
             // Update target position directly based on input
             playerTargetPosition.add(moveVector.normalize().multiplyScalar(moveSpeed)); // Adjust speed application if needed
        }
         // LERP towards the target for smoother WASD movement
         player.position.lerp(playerTargetPosition, Constants.PLAYER_LERP_FACTOR_WASD);

    } else { // 'mouse' control
        const vector = new THREE.Vector3(mousePosition.x, mousePosition.y, 0.5);
        vector.unproject(camera);
        const dir = vector.sub(camera.position).normalize();
        const distance = -camera.position.z / dir.z; // Assuming player is on Z=0 plane relative to camera's view direction
        playerTargetPosition = camera.position.clone().add(dir.multiplyScalar(distance));

         // If mouse is outside, target position is clamped later by boundary check
        // Lerp towards the mouse target
        player.position.lerp(playerTargetPosition, Constants.PLAYER_LERP_FACTOR_MOUSE);
    }

    // Keep player within bounds regardless of control scheme
    const bounds = State.getCameraBounds(); // Get pre-calculated bounds from state
    player.position.x = THREE.MathUtils.clamp(player.position.x, bounds.min.x + Constants.PLAYER_SIZE, bounds.max.x - Constants.PLAYER_SIZE);
    player.position.y = THREE.MathUtils.clamp(player.position.y, bounds.min.y + Constants.PLAYER_SIZE, bounds.max.y - Constants.PLAYER_SIZE);

    // For WASD, if player hits boundary, stop target position drift
    if (controlScheme === 'wasd') {
         playerTargetPosition.x = player.position.x;
         playerTargetPosition.y = player.position.y;
    }
     // For Mouse, if mouse is outside, the lerp target (playerTargetPosition) might be outside bounds,
     // but the actual player.position is clamped here. This is the intended behavior.


    // Update shadow position (only X and Z, Y is fixed or updated in jump)
    if (player.shadowMesh && !State.isJumping()) { // Only update if not jumping
        player.shadowMesh.position.x = player.position.x;
        player.shadowMesh.position.z = player.position.z; // Keep shadow aligned in XZ plane
        player.shadowMesh.position.y = Constants.PLAYER_SHADOW_BASE_Y; // Ensure it's on the ground plane
    }
}


function handleJump(currentTime) {
    const isJumping = State.isJumping(); // Get state from State module
    const jumpStartTime = State.getJumpStartTime();

    if (isJumping) {
        const jumpElapsedTime = currentTime - jumpStartTime;
        if (jumpElapsedTime >= Constants.JUMP_DURATION) {
            // End jump
            State.setJumping(false);
            State.setLastJumpEndTime(currentTime);
            player.position.y = Constants.PLAYER_BASE_Y; // Return to base Y level
             if (player.shadowMesh) player.shadowMesh.visible = false; // Hide shadow
        } else {
            // Parabolic jump motion
            const jumpProgress = jumpElapsedTime / Constants.JUMP_DURATION;
            player.position.y = Constants.PLAYER_BASE_Y + Math.sin(jumpProgress * Math.PI) * Constants.PLAYER_JUMP_HEIGHT;

            // Update shadow position and appearance during jump
             if (player.shadowMesh) {
                 player.shadowMesh.visible = true; // Ensure visible during jump
                 player.shadowMesh.position.x = player.position.x; // Follow player X
                 player.shadowMesh.position.z = player.position.z; // Follow player Z
                 player.shadowMesh.position.y = Constants.PLAYER_SHADOW_BASE_Y; // Keep shadow on ground

                 // Shadow shrinks and fades slightly at peak
                 const scaleFactor = 1 - Math.sin(jumpProgress * Math.PI) * 0.5;
                 const shadowScale = Constants.PLAYER_SHADOW_SIZE * scaleFactor;
                 player.shadowMesh.scale.set(shadowScale, shadowScale, 1);
                 player.shadowMesh.material.opacity = Constants.PLAYER_SHADOW_OPACITY * scaleFactor;
            }
        }
    } else {
         // Ensure shadow is hidden if not jumping and not just landed
         if (player.shadowMesh && player.shadowMesh.visible) {
              player.shadowMesh.visible = false;
         }
    }
}


// --- Bullet Management ---
export function addBullet(bulletData) {
     // Create mesh based on data
     const volumeBasedSize = Math.max(Constants.BULLET_MIN_SIZE_FACTOR, Math.min(Constants.BULLET_MAX_SIZE_FACTOR, bulletData.intensity / Constants.BULLET_INTENSITY_SIZE_SCALE));
     const bulletGeometry = new THREE.SphereGeometry(volumeBasedSize * 0.5, 8, 6);
     const bulletMaterial = new THREE.MeshPhongMaterial({
         color: 0xffa500, // Orange bullets
         emissive: 0xcc8400, // Give them a glow
     });
     const bulletMesh = new THREE.Mesh(bulletGeometry, bulletMaterial);
     bulletMesh.position.copy(bulletData.position);

     const bullet = {
         mesh: bulletMesh,
         velocity: bulletData.velocity,
         spawnTime: bulletData.spawnTime,
         size: volumeBasedSize, // Store calculated size
         id: Math.random().toString(36).substring(2, 15) // Unique ID for removal
     };

     bullets.push(bullet);
     scene.add(bulletMesh);
     // console.log(`Bullet added: ${bullets.length}`); // DEBUG
}

export function removeBullet(bullet) {
    const index = bullets.findIndex(b => b.id === bullet.id);
    if (index !== -1) {
        scene.remove(bullet.mesh);
        // Dispose geometry and material to free GPU memory
        if (bullet.mesh.geometry) bullet.mesh.geometry.dispose();
        if (bullet.mesh.material) bullet.mesh.material.dispose();
        bullets.splice(index, 1);
        // console.log(`Bullet removed: ${bullets.length}`); // DEBUG
    } else {
        // console.warn("Attempted to remove bullet not found in array:", bullet.id);
        // Fallback: try removing mesh from scene anyway if it somehow still exists
        scene.remove(bullet.mesh);
         if (bullet.mesh.geometry) bullet.mesh.geometry.dispose();
        if (bullet.mesh.material) bullet.mesh.material.dispose();
    }
}


function updateBullets(timeDelta) {
    const bounds = State.getCameraBounds(); // Get current bounds
    const margin = Constants.BULLET_BOUNDS_MARGIN;
    const deltaSeconds = timeDelta / 1000; // Convert ms to seconds for velocity calculation

    for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        // Update position based on velocity and delta time
        // bullet.mesh.position.add(bullet.velocity); // Old frame-rate dependent way
        bullet.mesh.position.addScaledVector(bullet.velocity, deltaSeconds * 60); // Scale velocity by delta (assuming base speed is for 60fps)


        // Remove bullets that go way off-screen
        if (bullet.mesh.position.x < bounds.min.x - margin || bullet.mesh.position.x > bounds.max.x + margin ||
            bullet.mesh.position.y < bounds.min.y - margin || bullet.mesh.position.y > bounds.max.y + margin) {
            removeBullet(bullet); // Use the safe removal function
        }
    }
}

export function clearAllBullets() {
     console.log(`Clearing ${bullets.length} bullets.`);
     for (let i = bullets.length - 1; i >= 0; i--) {
         removeBullet(bullets[i]);
     }
     bullets = []; // Ensure array is empty
 }


// --- Utility Functions ---
export function resize(width, height) {
    if (!renderer || !camera) return;

    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    console.log(`Resized to ${width}x${height}`);
}

// --- Getters for other modules ---
export const getScene = () => scene;
export const getCamera = () => camera;
export const getRenderer = () => renderer;
export const getPlayer = () => player;
export const getBoss = () => boss;
export const getBullets = () => bullets; // Return the array of bullet objects
