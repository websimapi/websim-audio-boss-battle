// --- Audio Processing ---

let audioContext, analyser, source, dataArray;

export async function loadAudioWithProxies(originalUrl) {
    // List of CORS proxies to try
    const proxies = [
        // Try direct URL first
        url => url,
        // Then try various proxies
        url => `https://cors-anywhere.herokuapp.com/${url}`,
        url => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
        url => `https://thingproxy.freeboard.io/fetch/${url}`,
        url => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
        url => `https://yacdn.org/proxy/${url}`,
        url => `https://api.sangy.co/cors?url=${encodeURIComponent(url)}`
    ];
    
    let lastError = null;
    
    console.log("Attempting to load audio from:", originalUrl);
    
    // Try each proxy in sequence
    for (const proxyFn of proxies) {
        try {
            const proxyUrl = proxyFn(originalUrl);
            console.log("Trying proxy:", proxyUrl);
            
            // Fetch the audio file
            const response = await fetch(proxyUrl, { 
                method: 'GET',
                mode: 'cors',
                cache: 'no-cache'
            });
            
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            
            // Get audio as blob
            const blob = await response.blob();
            // Create object URL
            const audioUrl = URL.createObjectURL(blob);
            
            console.log("Successfully loaded audio via proxy:", proxyUrl);
            return audioUrl;
        } catch (error) {
            console.warn(`Failed to load audio with proxy: ${error.message}`);
            lastError = error;
            // Continue to next proxy
        }
    }
    
    // If we get here, all proxies failed
    throw new Error(`All proxies failed to load audio: ${lastError?.message}`);
}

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

export function getAudioIntensity(currentAnalyser, currentDataArray, currentAudioContext) {
    if (!currentAnalyser || !currentDataArray || !currentAudioContext) {
        return { average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0 };
    }

    currentAnalyser.getByteFrequencyData(currentDataArray); // Fill dataArray with frequency data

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