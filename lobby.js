import { v4 as uuidv4 } from 'uuid';
import { state, prepareMultiplayerGame, triggerStartGameFlow, prepareSpectatorMode, stopGame } from './game.js';
import * as UI from './ui.js';
import { defaultSettings } from './config.js';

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

}

function createMatch() {
    if (!room || !room.clientId) {
        console.error("Cannot create match: Not connected.");
        return;
    }

    const matchId = uuidv4(); 
    const hostInfo = room.peers[room.clientId];
    const initialSettings = {
        ...defaultSettings, 
    };


    const newMatch = {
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

    room.updatePresence({ currentMatchId: matchId, isPlaying: true, isReady: true }); 

    UI.showOverlay('match-room');
    UI.updateMatchRoomView(newMatch, room.presence, room.clientId);
}

function joinMatch(matchId) {
    if (!room || !room.clientId || !matchId) return;
    console.log(`Attempting to join match: ${matchId}`);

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

    room.updatePresence({ currentMatchId: matchId, isPlaying: true, isReady: false }); 

    UI.showOverlay('match-room');
    UI.updateMatchRoomView(currentMatch, room.presence, room.clientId);
}

function spectateMatch(matchId) {
    if (!room || !room.clientId || !matchId) return;
    console.log(`Attempting to spectate match: ${matchId}`);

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
        UI.updateMatchRoomView(currentMatch, room.presence, room.clientId);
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

        if (isPlayer) {
            matchUpdate = { playerSlots: { [room.clientId]: null } }; 
        } else if (isSpectator) {
            matchUpdate = { spectatorSlots: { [room.clientId]: null } };
        }

        let fullUpdate = {};
        if (currentMatch.hostId === room.clientId) {
            console.log("Host is leaving match. Deleting match state.");
            fullUpdate = { matches: { [matchId]: null } };
        } else if (matchUpdate) {
            fullUpdate = { matches: { [matchId]: matchUpdate } };
        }

        if (Object.keys(fullUpdate).length > 0) {
            room.updateRoomState(fullUpdate);
        }
    }
    state.currentMatchId = null; 
    state.isHost = false;
}

function setPlayerReady(isReady) {
    if (!room || !room.clientId) return;
    console.log(`Setting ready state to: ${isReady}`);
    room.updatePresence({ isReady: isReady });
}

function hostStartMatch() {
    if (!room || !room.clientId || !state.isHost || !state.currentMatchId) {
        console.error("Cannot start match: Not connected or not host.");
        return;
    }

    const matchId = state.currentMatchId;
    const currentMatch = room.roomState?.matches?.[matchId];

    if (!currentMatch || !currentMatch.songUrl || currentMatch.status !== 'lobby') {
        console.error("Cannot start match: Invalid state or no song.");
        alert("Cannot start match. Ensure a song is uploaded and the match is in the lobby.");
        return;
    }
    const presenceData = room.presence;
    const playerSlots = currentMatch.playerSlots || {};
    let allReady = true;
    for (const pId in playerSlots) {
        if (pId !== room.clientId && !presenceData[pId]?.isReady) {
            allReady = false;
            break;
        }
    }
    if (!allReady) {
        console.error("Cannot start match: Not all players are ready.");
        alert("Cannot start match: Waiting for all players to be ready.");
        return;
    }

    const patternsValid = UI.validatePatternSelection(true);
    if (!patternsValid) {
        console.error("Cannot start match: No patterns selected.");
        alert("Cannot start match: Select at least one bullet pattern.");
        return;
    }

    console.log(`Host starting match: ${matchId}`);

    const seed = Date.now();

    const matchUpdate = {
        status: 'playing',
        seed: seed,
        currentSongTime: 0, 
        settings: currentMatch.settings, 
    };

    room.updateRoomState({ matches: { [matchId]: matchUpdate } });

}

function handleMatchUpdate(matchData) {
    if (!room || !room.clientId) return;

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
            console.warn("Match started, but I'm not a player or spectator?");
            leaveCurrentMatch("Not in started match");
            stopGame("Back to Lobby");
        }

    } else if (matchData.status === 'finished' && previousStatus !== 'finished') {
        console.log(`Match ${matchData.id} finished!`);
        if (state.gameRunning) {
            stopGame("Match Finished"); 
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
        state.settings = { ...matchData.settings }; 
        state.maxHealth = state.settings.startHealth;
        if (!state.gameRunning) state.playerHealth = state.maxHealth;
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
    }
});

window.addEventListener('ui-setting-changed', (event) => {
    if (state.isHost && state.currentMatchId && room) {
        const { setting, value } = event.detail;
        console.log(`Updating match ${state.currentMatchId} setting: ${setting} = ${value}`);
        const settingUpdate = { [setting]: value };
        const update = { matches: { [state.currentMatchId]: { settings: settingUpdate } } };
        room.updateRoomState(update);
        state.settings[setting] = value;
        if (setting === 'enabledPatterns') {
            UI.validatePatternSelection(true);
            UI.checkHostCanStart(); 
        }
    }
});