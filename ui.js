// Checks if the host can start the match (song loaded, players ready?)
export function checkHostCanStart() {
    // Ensure essential elements and state exist before proceeding
    if (!state.isHost || !state.currentMatchId || !uiElements.startMatchButton || !state.room) {
        enableStartMatchButton(false); // Default to disabled if prerequisites missing
        return false; // Indicate check failed or conditions not met
    }

    const matchData = state.room.roomState?.matches?.[state.currentMatchId];
    const presenceData = state.room.presence; // Use the latest presence

    // Handle missing data gracefully
    if (!matchData || !presenceData) {
        enableStartMatchButton(false, "Waiting for match data...");
        return false;
    }

    // Condition 1: Song must be loaded
    const songReady = !!matchData.songUrl;
    if (!songReady) {
        enableStartMatchButton(false, "Upload a song first");
        return false;
    }

    // Condition 2: At least one pattern selected (use match state settings)
    const patternsValid = matchData.settings?.enabledPatterns?.length > 0;
    if (!patternsValid) {
        enableStartMatchButton(false, "Select at least one pattern");
        // Visually update the pattern note if the overlay is visible
        if (uiElements.matchRoomOverlay?.style.display === 'flex') {
            validatePatternSelection(true); // Update visual feedback
        }
        return false;
    }

    // Condition 3: All players (excluding host) must be ready
    const playerSlots = matchData.playerSlots || {};
    let allPlayersReady = true;
    let waitingForPlayers = []; // Track which players are not ready

    for (const pId in playerSlots) {
        // Skip the host's own readiness check
        if (pId === state.room.clientId) {
            continue;
        }
        // Check if player exists in presence and is ready
        if (!presenceData[pId]?.isReady) {
            allPlayersReady = false;
            // Get username for clearer message
            const username = state.room.peers[pId]?.username || `User ${pId.substring(0,4)}`;
            waitingForPlayers.push(username);
            // Optimization: No need to check further if one player isn't ready
            // break; // Keep iterating to list all unready players
        }
    }

    if (!allPlayersReady) {
        const waitingList = waitingForPlayers.length > 0 ? `Waiting for: ${waitingForPlayers.join(', ')}` : "Waiting for players to be ready";
        enableStartMatchButton(false, waitingList);
        return false;
    }

    // All conditions met
    enableStartMatchButton(true, "Start the match!");
    return true;
}