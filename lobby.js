import { v4 as uuidv4 } from 'uuid';
import { state, prepareMultiplayerGame, triggerStartGameFlow, prepareSpectatorMode, stopGame } from './game.js';
import * as UI from './ui.js';
import { defaultSettings, availablePatterns } from './config.js';

console.log("Lobby script loaded.");

let room = null;
let presenceUpdateInterval = null;
let roomStateUnsubscribe = null;
let presenceUnsubscribe = null;
let presenceUpdateReqUnsubscribe = null;

const LOBBY_UPDATE_INTERVAL = 3000; 

async function connect() {
    if (room && room.clientId) {
        console.log("Already connected.");
        UI.updateConnectionStatus(`Connected as ${room.peers[room.clientId]?.username || 'User'}`, false);
        setupSubscriptions(); 
        UI.updateLobbyPlayerList(room.peers || {}, room.clientId);
        UI.updateLobbyMatchList(room.roomState?.matches || {}, room.clientId);
        return;
    }

    console.log("Attempting to connect to Websim room...");
    UI.updateConnectionStatus("Connecting...", false);

    try {
        room = new WebsimSocket(); 
        state.room = room; 

        await room.initialize();
        console.log("Connected! Client ID:", room.clientId);
        console.log("Initial Peers:", room.peers);
        console.log("Initial Room State:", room.roomState);
        UI.updateConnectionStatus(`Connected as ${room.peers[room.clientId]?.username || 'User'}`, false);

        UI.updateLobbyPlayerList(room.peers || {}, room.clientId);
        UI.updateLobbyMatchList(room.roomState?.matches || {}, room.clientId);

        setupSubscriptions();

        room.updatePresence({
            currentMatchId: null,
            isPlaying: false,
            isReady: false, 
            isDead: false,
            x: null,
            y: null,
            health: null,
        });

    } catch (error) {
        console.error("Connection failed:", error);
        UI.updateConnectionStatus(`Connection failed: ${error.message || error}`, true);
        room = null;
        state.room = null;
    }
}

function disconnect() {
    console.log("Disconnecting...");
    if (presenceUpdateInterval) {
        clearInterval(presenceUpdateInterval);
        presenceUpdateInterval = null;
    }
    roomStateUnsubscribe?.();
    presenceUnsubscribe?.();
    presenceUpdateReqUnsubscribe?.();
    roomStateUnsubscribe = null;
    presenceUnsubscribe = null;
    presenceUpdateReqUnsubscribe = null;

    room = null;
    state.room = null;
    UI.updateConnectionStatus("Disconnected", false);
}

function setupSubscriptions() {
    if (!room) return;

    roomStateUnsubscribe?.();
    presenceUnsubscribe?.();
    presenceUpdateReqUnsubscribe?.();

    roomStateUnsubscribe = room.subscribeRoomState((currentRoomState) => {
        UI.updateLobbyMatchList(currentRoomState?.matches || {}, room.clientId);

        const myPresence = room.presence[room.clientId];
        if (myPresence?.currentMatchId) {
            const currentMatch = currentRoomState?.matches?.[myPresence.currentMatchId];
            if (currentMatch) {
                handleMatchUpdate(currentMatch);
            } else {
                console.warn(`Match ${myPresence.currentMatchId} disappeared from room state.`);
                leaveCurrentMatch("Match disappeared");
                stopGame("Back to Lobby"); 
            }
        }
    });

    presenceUnsubscribe = room.subscribePresence((currentPresence) => {
        UI.updateLobbyPlayerList(room.peers || {}, room.clientId); 

        const myMatchId = currentPresence[room.clientId]?.currentMatchId;
        if (myMatchId && UI.uiElements.matchRoomOverlay?.style.display === 'flex') {
            const currentMatch = room.roomState?.matches?.[myMatchId];
            if (currentMatch) {
                UI.updateMatchRoomView(currentMatch, room.presence, room.clientId);
            }
        }
        if (state.isHost && state.currentMatchId === myMatchId) {
            UI.checkHostCanStart();
        }
    });

    presenceUpdateReqUnsubscribe = room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
        console.log("Received presence update request:", updateRequest, "from:", fromClientId);
    });

    room.onmessage = (event) => {
        const data = event.data;
        switch (data.type) {
            case "connected": 
                break;
            case "disconnected": 
                handlePotentialHostDisconnect(data.clientId);
                break;
            default:
                break;
        }
    };

    console.log("Subscriptions setup.");
}

function createMatch() {
    if (!room || !room.clientId) {
        console.error("Cannot create match: Not connected.");
        return;
    }
    if (state.currentMatchId) {
        alert("You are already in a match. Leave the current match first.");
        return;
    }

    const matchId = uuidv4(); 
    const hostInfo = room.peers[room.clientId];

    const initialSettings = {
        ...defaultSettings,
        enabledPatterns: availablePatterns.filter(p => p.enabled).map(p => p.name) 
    };

    const newMatch = {
        id: matchId, 
        hostId: room.clientId,
        hostUsername: hostInfo?.username || 'Host',
        status: "lobby", 
        songUrl: null,
        songName: null,
        songDuration: 0,
        currentSongTime: 0, 
        seed: null, 
        settings: initialSettings, 
        playerSlots: {
            [room.clientId]: {
                 username: hostInfo?.username || 'Host',
                 avatarUrl: hostInfo?.avatarUrl || '',
            }
        },
        spectatorSlots: {},
        creationTime: Date.now(),
    };

    console.log("Creating match:", matchId, newMatch);

    const update = { matches: { [matchId]: newMatch } };
    room.updateRoomState(update);

    room.updatePresence({ currentMatchId: matchId, isPlaying: false, isReady: false }); 

    UI.showOverlay('match-room');
    UI.updateMatchRoomView(newMatch, room.presence, room.clientId);
}

function joinMatch(matchId) {
    if (!room || !room.clientId || !matchId) return;
    console.log(`Attempting to join match: ${matchId}`);

    if (state.currentMatchId) {
        alert("You are already in a match. Leave the current match first.");
        return;
    }

    const currentMatch = room.roomState?.matches?.[matchId];
    if (!currentMatch || currentMatch.status !== 'lobby') {
        console.error("Cannot join match: Match not found or not in lobby state.");
        alert("Cannot join this match (it might have started or been removed).");
        return;
    }

    const selfInfo = room.peers[room.clientId];
    const playerUpdate = { 
        [room.clientId]: {
             username: selfInfo?.username || 'Player',
             avatarUrl: selfInfo?.avatarUrl || '',
        }
    };

    const update = { matches: { [matchId]: { playerSlots: playerUpdate } } };
    room.updateRoomState(update);

    room.updatePresence({ currentMatchId: matchId, isPlaying: false, isReady: false }); 

    UI.showOverlay('match-room');
    const updatedMatchData = { ...currentMatch, playerSlots: {...currentMatch.playerSlots, ...playerUpdate} };
    UI.updateMatchRoomView(updatedMatchData, room.presence, room.clientId);
}

function spectateMatch(matchId) {
    if (!room || !room.clientId || !matchId) return;
    console.log(`Attempting to spectate match: ${matchId}`);

    if (state.currentMatchId) {
        alert("You are already in a match or spectating. Leave first.");
        return;
    }

    const currentMatch = room.roomState?.matches?.[matchId];
    if (!currentMatch) {
        console.error("Cannot spectate match: Match not found.");
        alert("Cannot spectate: Match not found.");
        return;
    }

    const selfInfo = room.peers[room.clientId];
    const spectatorUpdate = { 
        [room.clientId]: {
             username: selfInfo?.username || 'Spectator',
             avatarUrl: selfInfo?.avatarUrl || '',
        }
    };

    const update = { matches: { [matchId]: { spectatorSlots: spectatorUpdate } } };
    room.updateRoomState(update);

    room.updatePresence({ currentMatchId: matchId, isPlaying: false, isReady: false }); 

    if (currentMatch.status === 'playing') {
        prepareSpectatorMode(currentMatch, room); 
    } else {
        UI.showOverlay('match-room');
        const updatedMatchData = { ...currentMatch, spectatorSlots: {...currentMatch.spectatorSlots, ...spectatorUpdate} };
        UI.updateMatchRoomView(updatedMatchData, room.presence, room.clientId);
    }
}

function leaveCurrentMatch(reason = "User left") {
    if (!room || !room.clientId) return;

    const myPresence = room.presence[room.clientId];
    const matchId = myPresence?.currentMatchId;

    if (!matchId) {
        console.log("Not currently in a match.");
        return;
    }
    console.log(`Leaving match ${matchId}: ${reason}`);

    room.updatePresence({ currentMatchId: null, isPlaying: false, isReady: false });

    const currentMatch = room.roomState?.matches?.[matchId];
    if (currentMatch) {
        const isPlayer = !!currentMatch.playerSlots?.[room.clientId];
        const isSpectator = !!currentMatch.spectatorSlots?.[room.clientId];
        let matchUpdate = null;

        if (currentMatch.hostId === room.clientId) {
            matchUpdate = { [matchId]: null }; 
        } else if (isPlayer) {
            matchUpdate = { [matchId]: { playerSlots: { [room.clientId]: null } } }; 
        } else if (isSpectator) {
            matchUpdate = { [matchId]: { spectatorSlots: { [room.clientId]: null } } };
        }

        if (matchUpdate) {
            room.updateRoomState({ matches: matchUpdate });
        }
    }
    state.currentMatchId = null; 
    state.isHost = false;
}

function setPlayerReady(isReady) {
    if (!room || !room.clientId) return;
    const myPresence = room.presence[room.clientId];
    if (!myPresence?.currentMatchId) {
        console.warn("Cannot set ready state: Not in a match.");
        return;
    }
    console.log(`Setting ready state to: ${isReady}`);
    room.updatePresence({ isReady: isReady });
}

function hostStartMatch() {
    if (!room || !room.clientId || !state.isHost || !state.currentMatchId) {
        console.error("Cannot start match: Not connected or not host.");
        return;
    }

    const matchId = state.currentMatchId;
    // Use the UI check function first to ensure conditions are met according to UI state + latest room state
    // This provides user feedback if something is wrong.
    if (!UI.checkHostCanStart()) {
         console.error("Cannot start match: Conditions reported by UI check not met.");
         // UI.checkHostCanStart() already shows alerts/updates tooltips
         return;
    }

    // Re-fetch latest match data *after* passing the UI check, just in case state changed rapidly
    const currentMatch = room.roomState?.matches?.[matchId];
    const currentPresence = room.presence; // Get latest presence

    // --- Perform final server-side-like checks based on potentially updated state ---
     if (!currentMatch || currentMatch.status !== 'lobby') {
         console.error("Cannot start match: Invalid state (not lobby?) - Race condition?");
         alert("Cannot start match. Match must be in lobby status.");
         UI.checkHostCanStart(); // Re-sync UI state
         return;
     }
     if (!currentMatch.songUrl) {
          console.error("Cannot start match: No song selected - Race condition?");
          alert("Cannot start match. Upload a song first.");
          UI.checkHostCanStart(); // Re-sync UI state
          return;
     }

     const enabledPatterns = currentMatch.settings?.enabledPatterns || [];
     const patternsValid = enabledPatterns.length > 0;
     if (!patternsValid) {
         console.error("Cannot start match: No patterns selected in match settings - Race condition?");
         alert("Cannot start match: Select at least one bullet pattern.");
         UI.checkHostCanStart(); // Re-sync UI state
         return;
     }

     const playerSlots = currentMatch.playerSlots || {};
     let allReadyServerCheck = true;
     for (const pId in playerSlots) {
          if (!currentPresence[pId]?.isReady) {
             allReadyServerCheck = false;
             break;
         }
     }
     if (!allReadyServerCheck) {
         console.error("Cannot start match: Not all players are ready - Race condition?");
         alert("Cannot start match: Waiting for all players to be ready.");
         UI.checkHostCanStart(); // Re-sync UI state
         return;
     }
    // --- End final checks ---


    console.log(`Host starting match: ${matchId}`);

    const seed = Date.now();

    const matchUpdate = {
        status: 'playing',
        seed: seed,
        currentSongTime: 0, // Ensure song starts from beginning
    };

    room.updateRoomState({ matches: { [matchId]: matchUpdate } });

    // Host also needs to update their own presence to playing
    room.updatePresence({ isPlaying: true });
}

function handleMatchUpdate(matchData) {
    if (!room || !room.clientId || !matchData || !matchData.id) return;

    const myPresence = room.presence[room.clientId];
    const myMatchId = myPresence?.currentMatchId;

    if (matchData.id !== myMatchId) return;

    const previousStatus = state.currentMatchStatus; 
    state.currentMatchStatus = matchData.status; 

    if (UI.uiElements.matchRoomOverlay?.style.display === 'flex') {
        UI.updateMatchRoomView(matchData, room.presence, room.clientId);
    }

    if (matchData.status === 'playing' && previousStatus !== 'playing') {
        console.log(`Match ${matchData.id} started!`);
        const isPlayer = !!matchData.playerSlots?.[room.clientId];
        const isSpectator = !!matchData.spectatorSlots?.[room.clientId];

        if (isPlayer) {
            prepareMultiplayerGame(matchData, room); 
        } else if (isSpectator) {
            prepareSpectatorMode(matchData, room); 
        } else {
            console.warn("Match started, but client is neither player nor spectator?");
            leaveCurrentMatch("Not in started match");
            UI.showOverlay('multiplayer-lobby', "Error joining match.");
        }

    } else if (matchData.status === 'finished' && previousStatus !== 'finished') {
        console.log(`Match ${matchData.id} finished!`);
        if (state.gameRunning) {
            stopGame("Match Finished"); 
        } else {
            UI.updateMatchStatus("Match Finished");
        }
    } else if (matchData.status === 'lobby' && previousStatus === 'playing') {
        console.log(`Match ${matchData.id} returned to lobby.`);
        if (state.gameRunning) {
            stopGame("Match Reset"); 
        }
        UI.showOverlay('match-room');
        UI.updateMatchRoomView(matchData, room.presence, room.clientId); 
    }

    if (matchData.settings) {
        if (JSON.stringify(state.settings) !== JSON.stringify(matchData.settings)) {
            console.log("Match settings updated:", matchData.settings);
            // Merge incoming settings with defaults, then assign to state
            const newEffectiveSettings = { ...defaultSettings, ...matchData.settings };
            state.settings = newEffectiveSettings;
            state.maxHealth = state.settings.startHealth;
            if (!state.gameRunning) state.playerHealth = state.maxHealth;
            if (UI.uiElements.matchRoomOverlay?.style.display === 'flex') {
                // Use the merged settings to sync UI
                UI.syncMatchSettingsUI(newEffectiveSettings, true); // Force update for MP settings
                if (state.isHost) UI.checkHostCanStart();
            }
        }
    }
}

function handlePotentialHostDisconnect(disconnectedClientId) {
    if (!state.currentMatchId || !room) return;

    const currentMatch = room.roomState?.matches?.[state.currentMatchId];
    if (currentMatch && currentMatch.hostId === disconnectedClientId) {
        console.warn(`Host (${disconnectedClientId}) of match ${state.currentMatchId} disconnected.`);
        alert("The match host disconnected. The match has ended.");

        leaveCurrentMatch("Host disconnected");

        if (state.gameRunning) {
            stopGame("Host Disconnected");
        } else {
            UI.showOverlay('multiplayer-lobby', "Match host disconnected.");
        }
    }
}

window.addEventListener('ui-connect-multiplayer', connect);
window.addEventListener('ui-disconnect-multiplayer', disconnect);
window.addEventListener('ui-create-match', createMatch);
window.addEventListener('ui-join-match', (event) => joinMatch(event.detail.matchId));
window.addEventListener('ui-spectate-match', (event) => spectateMatch(event.detail.matchId));
window.addEventListener('ui-leave-match', () => leaveCurrentMatch("User left"));
window.addEventListener('ui-set-ready', (event) => setPlayerReady(event.detail.isReady));
window.addEventListener('ui-start-match', hostStartMatch);

window.addEventListener('ui-song-uploaded', (event) => {
    if (state.isHost && state.currentMatchId && room) {
        const { url, name } = event.detail;
        console.log(`Updating match ${state.currentMatchId} with song: ${name}`);
        const update = { matches: { [state.currentMatchId]: { songUrl: url, songName: name } } };
        room.updateRoomState(update);
        UI.checkHostCanStart();
    }
});

window.addEventListener('ui-setting-changed', (event) => {
    if (state.isHost && state.currentMatchId && room) {
        const { setting, value } = event.detail;
        console.log(`Lobby: Host updating match ${state.currentMatchId} setting: ${setting} =`, value);

        // Get current settings from room state to merge with
        const currentMatch = room.roomState?.matches?.[state.currentMatchId];
        const currentSettings = currentMatch?.settings || {};

        // Create the update object for the specific setting
        const settingUpdate = { ...currentSettings, [setting]: value };

        // Construct the room state update
        const update = { matches: { [state.currentMatchId]: { settings: settingUpdate } } };
        room.updateRoomState(update);

        // Update local state as well for immediate UI feedback
        state.settings = { ...state.settings, ...settingUpdate };

        // Specific actions after setting change
        if (setting === 'enabledPatterns') {
            // Trigger revalidation of patterns and host start button state
             UI.validatePatternSelection(true);
             UI.checkHostCanStart();
        }
        if (setting === 'startHealth') {
            state.maxHealth = value;
            if (!state.gameRunning) state.playerHealth = state.maxHealth;
            // Consider updating presence health if game hasn't started? Not strictly necessary.
        }
    }
});