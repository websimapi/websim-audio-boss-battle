import { state, startGame, stopGame, resetGameState, applyDamage } from './game.js';
import * as UI from './ui.js';
import * as PLAYER from './player.js';
import * as BOSS from './boss.js';
import * as AUDIO from './audio.js';
import { seededRandom, setSeed } from './utils.js';

const HOST_STATE_UPDATE_INTERVAL = 100; // ms - How often host sends authoritative state
const CLIENT_POSITION_UPDATE_INTERVAL = 50; // ms - How often clients send position
const AUDIO_SYNC_INTERVAL = 1000; // ms - How often host sends audio time

let lastPositionUpdateTime = 0;
let lastHostStateUpdateTime = 0;
let lastAudioSyncTime = 0;

export async function initializeWebsim() {
    state.room = new WebsimSocket();
    console.log("Initializing Websim...");

    state.room.onmessage = handleWebsimEvent;

    await state.room.initialize();
    console.log("Websim initialized. Client ID:", state.room.clientId);
    console.log("Initial Peers:", state.room.peers);
    console.log("Initial Room State:", state.room.roomState);
    console.log("Initial Presence:", state.room.presence);

    // --- Set Initial Presence ---
    // Determine initial state (spectator if game in progress)
    const initialGameState = state.room.roomState?.gameState || 'lobby';
    const isSpectator = initialGameState === 'playing' || initialGameState === 'gameover'; // Join as spectator if game is on or just ended

    state.room.updatePresence({
        x: state.player?.position.x ?? 0,
        y: state.player?.position.y ?? 0,
        health: state.settings.startHealth,
        maxHealth: state.settings.startHealth, // Include maxHealth for UI
        isDead: false,
        isReady: false,
        isPlaying: !isSpectator, // Play if joining lobby
        isSpectating: isSpectator,
        username: state.room.peers[state.room.clientId]?.username || 'Player',
        avatarUrl: state.room.peers[state.room.clientId]?.avatarUrl || '',
    });
    console.log("Initial presence sent.");

    // --- Attempt to become host if none exists ---
    if (!state.room.roomState?.hostClientId) {
        console.log("No host found, attempting to become host...");
        try {
            // Attempt to set hostClientId and initial game state atomically
            // This might fail if another client does it concurrently, which is fine.
            state.room.updateRoomState({
                hostClientId: state.room.clientId,
                gameState: 'lobby',
                gameSettings: state.settings, // Initialize with default/current settings
                audioUrl: null,
                audioFileName: null,
                gameSeed: null,
                gameStartTime: null,
                currentAudioTime: 0,
                bossState: null, // No boss state initially
            });
            console.log("Set self as host in room state.");
        } catch (e) {
            console.warn("Failed to set self as host, likely another client was faster:", e);
        }
    } else {
        console.log(`Host already exists: ${state.room.roomState.hostClientId}`);
        // Ensure local settings match room state if we are not the host
        if (state.room.roomState.gameSettings) {
            Object.assign(state.settings, state.room.roomState.gameSettings);
            state.maxHealth = state.settings.startHealth; // Update max health
            state.playerHealth = state.maxHealth; // Reset health to max based on host settings
            UI.updateSettingsDisplay(); // Update UI sliders etc. to match host
            console.log("Synced settings from host.");
        }
        // Load audio if host has already set it
        if (state.room.roomState.audioUrl && UI.uiElements.audioPlayer) {
            console.log("Loading audio from host:", state.room.roomState.audioFileName);
            UI.uiElements.audioPlayer.src = state.room.roomState.audioUrl;
            // Don't auto-play, just load
        }
    }

    // --- Subscriptions ---
    state.room.subscribeRoomState(handleRoomStateUpdate);
    state.room.subscribePresence(handlePresenceUpdate);
    state.room.subscribePresenceUpdateRequests(handlePresenceRequest);

    // Initial UI update based on current state
    handleRoomStateUpdate(state.room.roomState);
    handlePresenceUpdate(state.room.presence);

    console.log("Websim setup complete.");
}

// --- Update Handlers ---

function handleRoomStateUpdate(roomState) {
    // console.log("Room state update received:", roomState);
    const oldGameState = state.gameState;
    const isHost = state.room?.clientId === roomState?.hostClientId;

    // Update Host Status
    state.isHost = isHost;

    // Update Game Settings (Non-hosts sync from host)
    if (!isHost && roomState?.gameSettings) {
        // Check if settings actually changed before applying
        if (JSON.stringify(state.settings) !== JSON.stringify(roomState.gameSettings)) {
            console.log("Syncing game settings from host:", roomState.gameSettings);
            Object.assign(state.settings, roomState.gameSettings);
            state.maxHealth = state.settings.startHealth;
            // Don't reset current health here, only max health. Health updates come via presence.
            UI.updateSettingsDisplay(); // Update UI controls
            UI.populatePatternList(); // Repopulate patterns based on host settings
            UI.validatePatternSelection(); // Re-validate start button
        }
    }

    // Update Audio (Non-hosts load from host)
    if (!isHost && roomState?.audioUrl && UI.uiElements.audioPlayer && UI.uiElements.audioPlayer.src !== roomState.audioUrl) {
        console.log("Loading audio from host:", roomState.audioFileName);
        UI.uiElements.audioPlayer.src = roomState.audioUrl;
        UI.setAudioLoading(false, `Ready to play: ${roomState.audioFileName || 'audio loaded'}`); // Assume loaded once URL is set
        UI.validatePatternSelection(); // Re-validate start button
    }
    // Handle audio file name display changes for everyone
    if (roomState?.audioFileName && state.audioFileName !== roomState.audioFileName) {
        state.audioFileName = roomState.audioFileName;
        if (!isHost) { // Update status message for clients
            UI.updateOverlayStatus(`Host loaded: ${state.audioFileName}. Ready up!`);
        }
    } else if (roomState?.audioUrl === null && state.audioFileName !== null) {
        // Host removed audio
        state.audioFileName = null;
        if (!isHost) {
            UI.updateOverlayStatus(`Host removed audio. Waiting for upload...`);
        }
    }

    // Update Boss State (Non-hosts sync)
    if (!isHost && roomState?.bossState && state.boss) {
        // Lerp local boss towards host's authoritative state in updateBoss
        state.targetBossState = roomState.bossState; // Store target for lerping
    }

    // Update Game Seed (Sync for all)
    if (roomState?.gameSeed && state.gameSeed !== roomState.gameSeed) {
        console.log("Syncing game seed:", roomState.gameSeed);
        state.gameSeed = roomState.gameSeed;
        setSeed(state.gameSeed); // Set the seed for RNG
    }

    // Update Game State ('lobby', 'playing', 'gameover')
    if (roomState?.gameState && state.gameState !== roomState.gameState) {
        console.log(`Game state changed: ${oldGameState} -> ${roomState.gameState}`);
        state.gameState = roomState.gameState;

        if (state.gameState === 'playing') {
            // Store start time from host
            state.gameStartTime = roomState.gameStartTime || performance.now(); // Use host time or fallback
            // Use current presence isPlaying/isSpectating status to determine mode
            const myPresence = state.room.presence[state.room.clientId];
            state.isSpectating = myPresence?.isSpectating ?? (oldGameState === 'lobby' ? false : true); // Spectate if joined mid-game

            // Reset relevant parts of local state BEFORE starting game
            resetGameState(false); // false = don't clear replay data (we don't use it anymore)

            startGame(state.isSpectating); // Start local game simulation

            // Audio Sync for Spectators / Initial Sync
            if (UI.uiElements.audioPlayer && roomState?.currentAudioTime > 0) {
                const targetTime = roomState.currentAudioTime + (performance.now() - (roomState.lastAudioSyncTimestamp || performance.now())) / 1000;
                console.log(`Syncing audio to host time: ${targetTime.toFixed(2)}s`);
                UI.uiElements.audioPlayer.currentTime = Math.max(0, targetTime);
            }

        } else if (state.gameState === 'lobby') {
            if (oldGameState === 'playing' || oldGameState === 'gameover') {
                stopGame("Returning to lobby"); // Stop local simulation if running
                resetGameState(false); // Reset state for lobby
                // Ensure presence reflects lobby state
                state.room.updatePresence({ isPlaying: true, isSpectating: false, isReady: false, isDead: false, health: state.maxHealth });
            }
            // Ensure overlay is shown correctly for lobby
            UI.showOverlay("Waiting in lobby...", false);
            UI.updateLobbyList(); // Refresh lobby list
            UI.setSettingsEnabled(isHost); // Re-enable settings only for host

        } else if (state.gameState === 'gameover') {
            stopGame("Game Over!"); // Stop local simulation
            // Overlay is shown by stopGame
            UI.showOverlay("Game Over! Waiting for host...", false);
            UI.updateLobbyList(); // Refresh lobby list
        }
    }

    // --- Audio Sync (Spectators/Catch-up) ---
    // If playing and audio exists, non-hosts check sync periodically
    if (state.gameState === 'playing' && !isHost && UI.uiElements.audioPlayer?.duration && roomState?.currentAudioTime !== undefined) {
        const audioPlayer = UI.uiElements.audioPlayer;
        const hostTime = roomState.currentAudioTime;
        const timeSinceHostSync = (performance.now() - (roomState.lastAudioSyncTimestamp || performance.now())) / 1000;
        const estimatedHostTime = hostTime + timeSinceHostSync;
        const clientTime = audioPlayer.currentTime;
        const diff = estimatedHostTime - clientTime;

        // Resync if difference is significant (e.g., > 0.5 seconds)
        if (Math.abs(diff) > 0.5) {
            console.warn(`Audio Sync: Client ${clientTime.toFixed(2)}s, Est. Host ${estimatedHostTime.toFixed(2)}s. Resyncing.`);
            audioPlayer.currentTime = Math.max(0, Math.min(audioPlayer.duration, estimatedHostTime));
        }
    }

    // Update UI based on overall state
    UI.updateLobbyList(); // Refresh lobby list on any room state change
    UI.setSettingsEnabled(isHost && state.gameState === 'lobby');
    UI.updateStartButton(); // Update host's start button based on readiness

}

function handlePresenceUpdate(presence) {
    // console.log("Presence update received:", presence);

    // Update local player representations
    for (const clientId in presence) {
        const peerPresence = presence[clientId];
        const peerInfo = state.room.peers[clientId]; // Get username/avatar

        if (!peerInfo) {
            // Peer left but presence update arrived late, clean up local state
            if (state.players[clientId]) {
                PLAYER.removePlayerMesh(clientId);
            }
            continue;
        };

        if (clientId === state.room.clientId) {
            // Update self state if needed (e.g., health updated by request)
            if (peerPresence.health !== undefined && state.playerHealth !== peerPresence.health) {
                const damageTaken = state.playerHealth - peerPresence.health;
                if (damageTaken > 0) {
                    // applyDamage(damageTaken, 'network'); // Apply damage locally based on confirmed presence state
                    // This might cause double application if applyDamage was already called before presence update
                    // Let's just update health directly and trigger effects
                    state.playerHealth = peerPresence.health;
                    console.log(`Self health updated via presence: ${state.playerHealth}`);
                    PLAYER.handlePlayerHit(); // Trigger visual flash
                    // Game over check is in gameLoop
                } else {
                    // Health increased (e.g., regen, maybe powerup later)
                    state.playerHealth = peerPresence.health;
                }
            }
            if (peerPresence.isDead !== undefined && state.player && !state.player.userData.isDead && peerPresence.isDead) {
                state.player.userData.isDead = true; // Mark player locally
                console.log("Player marked as dead via presence update");
            }

        } else {
            // Update other players' meshes
            if (!state.players[clientId]) {
                // New player joined
                PLAYER.createPlayerMesh(clientId, peerInfo, peerPresence);
            }
            // Update existing peer mesh
            const playerMesh = state.players[clientId];
            if (playerMesh) {
                // Lerp position for smoothness
                const targetPos = new THREE.Vector3(peerPresence.x ?? 0, peerPresence.y ?? 0, 0);
                // Directly set position - lerping might be too complex to manage here
                playerMesh.position.x = targetPos.x;
                playerMesh.position.y = targetPos.y;

                // Update health visual (e.g., color/opacity)
                const currentHealth = peerPresence.health ?? 100;
                const maxHealth = peerPresence.maxHealth ?? 100;
                const healthRatio = maxHealth > 0 ? Math.max(0, currentHealth / maxHealth) : 0;
                playerMesh.material.opacity = 0.4 + healthRatio * 0.6; // Example: fade out slightly as health drops
                // Maybe change color too: playerMesh.material.color.setHSL(...)

                // Handle death visual
                playerMesh.visible = !(peerPresence.isDead ?? false);
            }
        }
    }

    // Remove meshes for players who are no longer in presence
    for (const clientId in state.players) {
        if (!presence[clientId] && clientId !== state.room.clientId) {
            PLAYER.removePlayerMesh(clientId);
        }
    }

    // Update UI elements
    UI.updateLobbyList();
    UI.updateStartButton(); // Host checks readiness

}

function handlePresenceRequest(updateRequest, fromClientId) {
    console.log(`Presence update request received from ${fromClientId}:`, updateRequest);
    const myCurrentPresence = state.room.presence[state.room.clientId];
    if (!myCurrentPresence || myCurrentPresence.isDead || state.isSpectating) {
        console.log("Ignoring presence request (dead or spectating).");
        return; // Ignore requests if dead or spectating
    }

    if (updateRequest.type === 'damage') {
