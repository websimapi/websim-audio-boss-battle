// --- Gallery Management ---
import { state } from './game.js';
import { getEnabledPatternNames } from './config.js';
import { startReplayFromGallery } from './game.js';

// Initialize WebsimSocket connection at module level
const room = new WebsimSocket();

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

        // Get enabled pattern names using the imported function
        const enabledPatterns = getEnabledPatternNames();

        // Create the replay record using room.collection().create()
        const replayRecord = await room.collection('replay').create({
            audioUrl,
            replayData: state.replayData,
            gameSeed: state.gameSeed,
            settings: state.settings,
            score: finalScore,
            patterns: enabledPatterns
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
    try {
        // Get all replays
        const replays = room.collection('replay').getList() || [];
        
        if (!Array.isArray(replays)) {
            console.warn("Unexpected replays response:", replays);
            return [];
        }

        // Create a unique key for this configuration
        const configKey = JSON.stringify({
            settings: settings,
            patterns: (patterns || []).sort()
        });

        const matchingReplays = replays.filter(replay => {
            if (!replay || !replay.settings || !Array.isArray(replay.patterns)) {
                return false;
            }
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
        // Get specific replay by ID using collection().get()
        const replay = await room.collection('replay').get(replayId);
        if (!replay) {
            throw new Error("Replay not found");
        }
        return replay;
    } catch (error) {
        console.error("Error loading replay:", error);
        return null;
    }
}

export function showGalleryOverlay() {
    // First remove any existing gallery overlay
    const existingGallery = document.getElementById('gallery-overlay-container');
    if (existingGallery) {
        existingGallery.remove();
    }

    const galleryHTML = `
        <div id="gallery-overlay" class="overlay-content">
            <h2 class="gallery-title">Replay Gallery</h2>
            <div id="gallery-top-scores">
                <h3>Top Scores</h3>
                <div id="scores-list">Loading...</div>
            </div>
            <div id="gallery-controls">
                <button id="close-gallery" class="button secondary-action">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
                        <path d="M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636z"/>
                    </svg>
                    Close Gallery
                </button>
            </div>
        </div>
    `;

    const galleryContainer = document.createElement('div');
    galleryContainer.id = 'gallery-overlay-container';
    galleryContainer.innerHTML = galleryHTML;
    document.body.appendChild(galleryContainer);

    // Add event listeners with error handling
    const closeButton = document.getElementById('close-gallery');
    if (closeButton) {
        closeButton.addEventListener('click', () => {
            hideGalleryOverlay();
            // Show the main overlay again after closing gallery
            document.getElementById('overlay').style.display = 'flex';
            const overlayMessage = document.querySelector('#overlay .status-message');
            if (overlayMessage) {
                overlayMessage.textContent = "Upload an audio file, adjust settings, and press Start!";
            }
        });
    }

    // Load and display top scores immediately
    updateTopScores();
}

export function hideGalleryOverlay() {
    const gallery = document.getElementById('gallery-overlay-container');
    if (gallery) {
        gallery.remove();
    }
}

export async function updateTopScores() {
    const scoresList = document.getElementById('scores-list');
    if (!scoresList) return;

    try {
        const topScores = await loadTopScores(state.settings, getEnabledPatternNames());
        if (!topScores.length) {
            scoresList.innerHTML = '<p class="no-scores">No scores yet for this configuration!</p>';
            return;
        }

        const scoresHTML = topScores.map((replay, index) => `
            <div class="score-entry">
                <span class="rank">#${index + 1}</span>
                <span class="score">${replay.score.toFixed(2)}s</span>
                <span class="player">${replay.username}</span>
                <button class="watch-replay button secondary-action" data-replay-id="${replay.id}">
                    Watch Replay
                </button>
            </div>
        `).join('');

        scoresList.innerHTML = scoresHTML;

        // Add event listeners to replay buttons
        scoresList.querySelectorAll('.watch-replay').forEach(button => {
            button.addEventListener('click', async () => {
                const replayId = button.dataset.replayId;
                const replay = await loadReplay(replayId);
                if (replay) {
                    hideGalleryOverlay();
                    startReplayFromGallery(replay);
                }
            });
        });
    } catch (error) {
        console.error("Error updating scores:", error);
        scoresList.innerHTML = '<p class="error">Error loading scores. Please try again later.</p>';
    }
}