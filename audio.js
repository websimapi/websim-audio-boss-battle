// --- Audio Processing ---

let audioContext, analyser, source, dataArray;

// CORS proxies to try in order if the direct URL fails
const CORS_PROXIES = [
    'https://corsproxy.io/?',
    'https://cors-anywhere.herokuapp.com/',
    'https://api.allorigins.win/raw?url='
];

export function setupAudioContext(audioPlayer, startButton, overlayMessage) {
    // Attempt to close existing context if it's broken or needs replacing
    if (audioContext) {
        if (audioContext.state === 'closed') {
            audioContext = null; // Clear closed context
            source = null;
            analyser = null;
            console.log("Previous AudioContext was closed. Cleared.");
        } else {
            // Try to reuse if possible, might fail if element changed
            try {
                if (!source || !source.mediaElement) { // Check if source is valid
                    console.log("Recreating source node.");
                    source = audioContext.createMediaElementSource(audioPlayer);
                }
                if (!analyser) {
                    console.log("Recreating analyser node.");
                    analyser = audioContext.createAnalyser();
                }

                analyser.fftSize = 1024;
                analyser.smoothingTimeConstant = 0.65; // Adjust smoothing
                const bufferLength = analyser.frequencyBinCount;
                dataArray = new Uint8Array(bufferLength);

                // Reconnect nodes safely
                source.disconnect();
                analyser.disconnect(); // Disconnect analyser too
                source.connect(analyser);
                analyser.connect(audioContext.destination);
                console.log("AudioContext reconnected/reused.");
                return { audioContext: audioContext, analyser: analyser, source: source, dataArray: dataArray };
            } catch (e) {
                console.error("Error reusing / reconnecting existing AudioContext:", e, "Will attempt to recreate.");
                // Close the problematic context before creating a new one
                audioContext.close().catch(err => console.error("Error closing faulty context:", err));
                audioContext = null;
                source = null;
                analyser = null;
            }
        }
    }

    // Create new context if needed
    try {
        console.log("Creating new AudioContext.");
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        source = audioContext.createMediaElementSource(audioPlayer);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024; // Moderate detail, good performance
        analyser.smoothingTimeConstant = 0.65; // Some smoothing
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength); // Use Uint8Array for frequency data

        source.connect(analyser);
        analyser.connect(audioContext.destination); // Connect analyser output to destination
        console.log("New AudioContext setup complete (FFT: 1024).");
        
        // Monitor for zeroes in frequency data which might indicate CORS issues
        setTimeout(() => {
            try {
                analyser.getByteFrequencyData(dataArray);
                // Check if we're getting all zeroes (common with CORS issues)
                const allZeroes = dataArray.every(value => value === 0);
                if (allZeroes && audioPlayer.currentTime > 0.5 && !audioPlayer.paused) {
                    console.warn("MediaElementAudioSource may be outputting zeroes due to CORS restrictions. Consider using a proxy.");
                    if (overlayMessage) {
                        overlayMessage.textContent = "Audio analysis limited due to CORS restrictions. Some effects might be reduced.";
                    }
                }
            } catch (e) {
                console.error("Error checking audio data:", e);
            }
        }, 1000); // Check after 1 second of playback
        
        return { audioContext: audioContext, analyser: analyser, source: source, dataArray: dataArray };

    } catch (e) {
        console.error("Error setting up new AudioContext:", e);
        alert("Could not initialize audio processing. Your browser might not support the Web Audio API or there was an issue with the audio source.");
        audioContext = null; // Ensure it's null on failure
        if (startButton) startButton.disabled = true;
        if (overlayMessage) overlayMessage.textContent = "Audio processing error.";
        return null;
    }
}

// New function to try loading an audio file with CORS proxies if needed
export async function loadAudioWithCorsSupport(audioPlayer, url) {
    // First try loading directly
    try {
        console.log("Attempting to load audio directly:", url);
        audioPlayer.src = url;
        
        // Create a promise that resolves when audio can play or rejects on error
        const loadPromise = new Promise((resolve, reject) => {
            const onCanPlay = () => {
                audioPlayer.removeEventListener('canplay', onCanPlay);
                audioPlayer.removeEventListener('error', onError);
                resolve('direct');
            };
            
            const onError = (e) => {
                audioPlayer.removeEventListener('canplay', onCanPlay);
                audioPlayer.removeEventListener('error', onError);
                reject(new Error(`Direct audio load failed: ${e.message || 'Unknown error'}`));
            };
            
            audioPlayer.addEventListener('canplay', onCanPlay);
            audioPlayer.addEventListener('error', onError);
            
            // Add a timeout for the direct attempt
            setTimeout(() => {
                audioPlayer.removeEventListener('canplay', onCanPlay);
                audioPlayer.removeEventListener('error', onError);
                reject(new Error('Direct audio load timed out'));
            }, 5000);
        });
        
        await loadPromise;
        console.log("Direct audio load successful");
        return true;
    } catch (error) {
        console.warn("Direct audio load failed, trying proxies:", error);
        
        // Try each proxy in sequence
        for (const proxy of CORS_PROXIES) {
            try {
                const proxyUrl = `${proxy}${encodeURIComponent(url)}`;
                console.log("Attempting to load audio via proxy:", proxyUrl);
                
                audioPlayer.src = proxyUrl;
                
                // Create a promise for the proxy attempt
                const proxyPromise = new Promise((resolve, reject) => {
                    const onCanPlay = () => {
                        audioPlayer.removeEventListener('canplay', onCanPlay);
                        audioPlayer.removeEventListener('error', onError);
                        resolve('proxy');
                    };
                    
                    const onError = (e) => {
                        audioPlayer.removeEventListener('canplay', onCanPlay);
                        audioPlayer.removeEventListener('error', onError);
                        reject(new Error(`Proxy audio load failed: ${e.message || 'Unknown error'}`));
                    };
                    
                    audioPlayer.addEventListener('canplay', onCanPlay);
                    audioPlayer.addEventListener('error', onError);
                    
                    // Add a timeout for each proxy attempt
                    setTimeout(() => {
                        audioPlayer.removeEventListener('canplay', onCanPlay);
                        audioPlayer.removeEventListener('error', onError);
                        reject(new Error('Proxy audio load timed out'));
                    }, 8000);
                });
                
                await proxyPromise;
                console.log("Proxy audio load successful");
                return true;
            } catch (proxyError) {
                console.warn(`Proxy ${proxy} failed:`, proxyError);
                // Continue to next proxy
            }
        }
        
        // If we get here, all proxies failed
        throw new Error("All audio loading methods failed. The audio may be inaccessible due to CORS restrictions.");
    }
}

export function getAudioIntensity(currentAnalyser, currentDataArray, currentAudioContext) {
    if (!currentAnalyser || !currentDataArray || !currentAudioContext) {
        return { average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0 };
    }

    try {
        currentAnalyser.getByteFrequencyData(currentDataArray); // Fill dataArray with frequency data
        
        // Check if we're getting all zeroes (common with CORS issues)
        const allZeroes = currentDataArray.every(value => value === 0);
        if (allZeroes) {
            // If we detect zeroes and the audio is playing, it might be a CORS issue
            // Return some fake dynamic data based on time to keep the game running
            if (currentAudioContext.state === 'running') {
                const time = performance.now() / 1000;
                const fakeBass = (Math.sin(time * 0.5) * 0.5 + 0.5) * 0.8;
                const fakeMid = (Math.sin(time * 0.8) * 0.5 + 0.5) * 0.7;
                const fakeHigh = (Math.sin(time * 1.2) * 0.5 + 0.5) * 0.6;
                return {
                    average: (fakeBass + fakeMid + fakeHigh) / 3,
                    bass: fakeBass,
                    lowMid: fakeMid,
                    highMid: fakeMid,
                    treble: fakeHigh,
                    overallIntensity: (fakeBass * 0.4 + fakeMid * 0.3 + fakeHigh * 0.3)
                };
            }
        }
    } catch (e) {
        console.error("Error getting frequency data:", e);
        // Return zeros if there's an error
        return { average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0 };
    }

    const bufferLength = currentAnalyser.frequencyBinCount; // analyser.fftSize / 2
    const sampleRate = currentAudioContext.sampleRate || 44100; // Get sample
    const binWidth = sampleRate / currentAnalyser.fftSize; // Hz per bin

    // --- Define Frequency Bands (adjust as needed) ---
    const bassEndHz = 250;
    const lowMidEndHz = 1000;
    const highMidEndHz = 4000;
    // Treble starts after highMidEndHz

    // Calculate indices corresponding to frequencies
    const bassEndIndex = Math.min(bufferLength - 1, Math.max(1, Math.floor(bassEndHz / binWidth)));
    const lowMidStartIndex = bassEndIndex; // Start where bass ends
    const lowMidEndIndex = Math.min(bufferLength - 1, Math.floor(lowMidEndHz / binWidth));
    const highMidStartIndex = lowMidEndIndex;
    const highMidEndIndex = Math.min(bufferLength - 1, Math.floor(highMidEndHz / binWidth));
    const trebleStartIndex = highMidEndIndex;

    // --- Calculate Average Levels per Band ---
    let bassSum = 0, lowMidSum = 0, highMidSum = 0, trebleSum = 0, overallSum = 0;

    // Bass (index 0 often ignored due to DC offset)
    for (let i = 1; i < bassEndIndex; i++) { // Start from 1
        bassSum += currentDataArray[i];
    }
    // Avoid division by zero if bassEndIndex is 1 or less
    const bassAverage = bassEndIndex > 1 ? bassSum / (bassEndIndex - 1) : 0;

    // Low Mid
    for (let i = lowMidStartIndex; i < lowMidEndIndex; i++) {
        lowMidSum += currentDataArray[i];
    }
    const lowMidCount = lowMidEndIndex - lowMidStartIndex;
    const lowMidAverage = lowMidCount > 0 ? lowMidSum / lowMidCount : 0;

    // High Mid
    for (let i = highMidStartIndex; i < highMidEndIndex; i++) {
        highMidSum += currentDataArray[i];
    }
    const highMidCount = highMidEndIndex - highMidStartIndex;
    const highMidAverage = highMidCount > 0 ? highMidSum / highMidCount : 0;

    // Treble
    for (let i = trebleStartIndex; i < bufferLength; i++) {
        trebleSum += currentDataArray[i];
    }
    const trebleCount = bufferLength - trebleStartIndex;
    const trebleAverage = trebleCount > 0 ? trebleSum / trebleCount : 0;

    // Overall Average (excluding DC offset bin 0)
    for (let i = 1; i < bufferLength; i++) {
        overallSum += currentDataArray[i];
    }
    const overallAverage = bufferLength > 1 ? overallSum / (bufferLength -1) : 0;


    // --- Normalization (Crucial Step!) ---
    // These values might need tweaking based on typical music levels and analyser settings
    const NORM_BASS = 190; // Expected max average for bass (0-255)
    const NORM_LOW_MID = 170;
    const NORM_HIGH_MID = 160;
    const NORM_TREBLE = 150;
    const NORM_OVERALL = 150; // Normalization for the overall average

    // Normalize each band (0 to 1 range, clamped)
    const normalizedBass = Math.min(1, Math.max(0, bassAverage / NORM_BASS));
    const normalizedLowMid = Math.min(1, Math.max(0, lowMidAverage / NORM_LOW_MID));
    const normalizedHighMid = Math.min(1, Math.max(0, highMidAverage / NORM_HIGH_MID));
    const normalizedTreble = Math.min(1, Math.max(0, trebleAverage / NORM_TREBLE));
    const normalizedOverall = Math.min(1, Math.max(0, overallAverage / NORM_OVERALL));

    // --- Calculate Weighted Overall Intensity ---
    // Adjust weights based on desired sensitivity to different frequencies
    const overallIntensity = Math.min(1, Math.max(0,
        normalizedBass * 0.40 +       // Bass contributes most
        normalizedLowMid * 0.30 +
        normalizedHighMid * 0.15 +
        normalizedTreble * 0.05 +     // Treble contributes least
        normalizedOverall * 0.10     // Include overall average slightly
    ));

    // Return both raw averages (normalized) and the combined intensity
    return {
        average: normalizedOverall, // Renamed from 'average' to avoid conflict
        bass: normalizedBass,
        lowMid: normalizedLowMid,
        highMid: normalizedHighMid,
        treble: normalizedTreble,
        overallIntensity: overallIntensity
    };
}

// Export the context-related variables if needed elsewhere, though typically managed internally
export { audioContext, analyser, source, dataArray };

// Function to close the audio context (important for cleanup)
export function closeAudioContext() {
    if (audioContext && audioContext.state !== 'closed') {
        audioContext.close().then(() => {
            console.log("AudioContext closed successfully.");
            audioContext = null;
            analyser = null;
            source = null;
            dataArray = null;
        }).catch(e => console.error("Error closing AudioContext:", e));
    }
}