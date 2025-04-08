// ... existing code ...
export function checkHostCanStart() {
    console.log("Checking if host can start...");
    if (!state.isHost || !state.currentMatchId || !uiElements.startMatchButton || !state.room) {
        enableStartMatchButton(false); // Cannot start if not host or button doesn't exist
        return false; // Indicate check failed preconditions
    }

    const matchData = state.room.roomState?.matches?.[state.currentMatchId];
    const presenceData = state.room.presence; // Get full presence

    if (!matchData || !presenceData) {
        enableStartMatchButton(false, "Waiting for match data...");
        return false;
    }

    // Condition 0: Match must be in lobby state
    if (matchData.status !== 'lobby') {
        enableStartMatchButton(false, "Match already started or finished.");
        return false;
    }

    // Condition 1: Song must be loaded
    const songReady = !!matchData.songUrl;
    if (!songReady) {
        enableStartMatchButton(false, "Upload a song first");
        return false;
    }

    // Condition 2: At least one pattern selected - check more reliably
    let patternsValid = false;
    if (Array.isArray(matchData.settings?.enabledPatterns)) {
        patternsValid = matchData.settings.enabledPatterns.filter(p => p).length > 0;
    }
    
    // Fallback to UI check if match state is inconclusive
    if (!patternsValid) {
        const mpPatternInputs = uiElements.mpPatternListElement?.querySelectorAll('input[type="checkbox"]:checked');
        patternsValid = mpPatternInputs && mpPatternInputs.length > 0;
    }
    
    if (!patternsValid) {
        enableStartMatchButton(false, "Select at least one pattern");
        return false;
    }

    // Condition 3: All non-host players must be ready
    const playerSlots = matchData.playerSlots || {};
    const playerIds = Object.keys(playerSlots);
    let allReady = true;
    let playersNotReady = [];

    for (const pId of playerIds) {
        if (pId !== state.room.clientId) { // Only check non-host players
            if (!presenceData[pId]?.isReady) {
                allReady = false;
                playersNotReady.push(playerSlots[pId]?.username || pId.substring(0, 4));
            }
        }
    }

    if (!allReady) {
        const waitingOn = playersNotReady.length > 0 ? `Waiting for: ${playersNotReady.slice(0, 3).join(', ')}${playersNotReady.length > 3 ? '...' : ''}` : "Waiting for players to be ready";
        enableStartMatchButton(false, waitingOn);
        return false;
    }

    // All conditions met
    console.log("All conditions met for host start.");
    enableStartMatchButton(true, "Start the match!");
    return true; // Indicate all checks passed
}
// ... existing code ...

// ... existing code ...
export function validatePatternSelection(isMp) {
    const noteElement = isMp ? uiElements.mpPatternNoteElement : uiElements.patternNoteElement;
    const startButton = isMp ? uiElements.startMatchButton : uiElements.startButton;

    let enabledCount = 0;
    let isValid = false;

    if (isMp) {
        // MP: Check match state settings for enabled patterns
        const currentMatchSettings = state.room?.roomState?.matches?.[state.currentMatchId]?.settings;
        if (Array.isArray(currentMatchSettings?.enabledPatterns)) {
            enabledCount = currentMatchSettings.enabledPatterns.filter(p => p).length;
        }
        
        // If no patterns in match settings but there are selected in UI (for host), count those
        if (enabledCount === 0 && state.isHost && uiElements.mpPatternListElement) {
            const checkboxes = Array.from(uiElements.mpPatternListElement.querySelectorAll('input[type="checkbox"]:checked') || []);
            enabledCount = checkboxes.length;
            
            // If we have UI selections but match state doesn't reflect them yet, update state
            if (enabledCount > 0 && state.isHost && state.currentMatchId && state.room) {
                const enabledNames = checkboxes.map(cb => cb.dataset.patternName).filter(Boolean);
                window.dispatchEvent(new CustomEvent('ui-setting-changed', {
                    detail: { setting: 'enabledPatterns', value: enabledNames }
                }));
                console.log("Updated match settings with pattern selections:", enabledNames);
            }
        }
    } else {
        // SP: Check global config state (updated directly by UI)
        enabledCount = getEnabledPatternNames().length;
    }

    isValid = enabledCount > 0;
    
    // Update note element text and styles
    if (noteElement) {
        const isHostOrSp = !isMp || state.isHost;
        const showError = isHostOrSp && !isValid;
        
        if (showError) {
            noteElement.style.color = 'var(--danger-color)';
            noteElement.style.fontWeight = 'bold';
            noteElement.style.textShadow = '0 0 3px var(--danger-color)';
            noteElement.textContent = "Error: Select at least one pattern.";
        } else {
            noteElement.removeAttribute('style');
            noteElement.textContent = "Select at least one pattern.";
        }
    }

    // SP Start button validation
    if (!isMp && startButton) {
        const audioReady = state.audioLoaded;
        const isLoading = uiElements.loadingMessage?.style.display !== 'none';
        startButton.disabled = !isValid || !audioReady || isLoading;
         if (!isValid) startButton.title = "Select at least one pattern";
         else if (!audioReady) startButton.title = "Upload an audio file";
         else startButton.title = "Start Game";
    }

    return isValid;
}
// ... existing code ...