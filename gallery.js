// --- Gallery Management ---
import { state } from './game.js';

// Initialize WebsimSocket connection at module level
const room = await window.websim.connect();

export async function submitReplay() {
    if (!state.replayData || !state.replayData.length) {
        console.error("No replay data available to submit");
        return;
    }

    try {
        // Upload the audio file first
        const audioUrl = await uploadAudioFile();
        if (!audioUrl) return;

        // Calculate final score (time survived)
        const finalTime = ((state.replayData[state.replayData.length - 1]?.t || 0)).toFixed(2);
        const finalScore = parseFloat(finalTime);

        // Create the replay record using room.create() directly
        const replayRecord = await room.create('replay', {
            audioUrl,
            replayData: state.replayData,
            gameSeed: state.gameSeed,
            settings: state.settings,
            score: finalScore,
            patterns: state.availablePatterns.filter(p => p.enabled).map(p => p.name)
        });

        console.log("Replay submitted successfully:", replayRecord);
        return replayRecord;
    } catch (error) {
        console.error("Error submitting replay:", error);
        alert("Failed to submit replay. Please try again.");
    }
}

async function uploadAudioFile() {
    const audioFile = await fetchAudioFileFromPlayer();
    if (!audioFile) return null;

    try {
        const url = await window.websim.upload(audioFile);
        return url;
    } catch (error) {
        console.error("Error uploading audio file:", error);
        alert("Failed to upload audio file. Please try again.");
        return null;
    }
}

async function fetchAudioFileFromPlayer() {
    const audioPlayer = document.getElementById('audio-player');
    if (!audioPlayer || !audioPlayer.src) {
        console.error("No audio source found");
        return null;
    }

    try {
        const response = await fetch(audioPlayer.src);
        const blob = await response.blob();
        return new File([blob], 'audio.mp3', { type: blob.type });
    } catch (error) {
        console.error("Error fetching audio file:", error);
        return null;
    }
}

export async function loadTopScores(settings, patterns) {
    // Create a unique key for this configuration
    const configKey = JSON.stringify({
        settings: settings,
        patterns: patterns.sort() // Sort patterns for consistent comparison
    });

    try {
        // Get all replays using room.list() directly
        const replays = await room.list('replay');
        const matchingReplays = replays.filter(replay => {
            const replayConfig = JSON.stringify({
                settings: replay.settings,
                patterns: replay.patterns.sort()
            });
            return replayConfig === configKey;
        });

        // Sort by score and take top 3
        return matchingReplays
            .sort((a, b) => b.score - a.score)
            .slice(0, 3);
    } catch (error) {
        console.error("Error loading top scores:", error);
        return [];
    }
}

export async function loadReplay(replayId) {
    try {
        // Get specific replay by ID using room.get() directly
        const replay = await room.get('replay', replayId);
        if (!replay) {
            throw new Error("Replay not found");
        }
        return replay;
    } catch (error) {
        console.error("Error loading replay:", error);
        return null;
    }
}