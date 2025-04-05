import * as Constants from './constants.js';
import { calculateIntensity } from './utils.js';

let audioContext;
let analyser;
let dataArray;
let source;
let audioBuffer; // Store the decoded buffer

export function loadAudio(file) {
    return new Promise((resolve, reject) => {
        if (audioContext) {
            audioContext.close().catch(e => console.warn("Error closing previous audio context:", e));
        }
        audioContext = new (window.AudioContext || window.webkitAudioContext)();

        const reader = new FileReader();
        reader.onload = (e) => {
             // Ensure context is running (might be suspended initially)
            audioContext.resume().then(() => {
                audioContext.decodeAudioData(e.target.result)
                    .then(buffer => {
                        console.log("Audio decoded successfully");
                        audioBuffer = buffer; // Store the buffer
                        resolve(buffer);
                    })
                    .catch(error => {
                        console.error("Error decoding audio data:", error);
                         if (audioContext) audioContext.close().catch(e => console.warn("Error closing audio context on decode error:", e));
                        reject(error);
                    });
            }).catch(reject); // Catch errors resuming context
        };
        reader.onerror = (e) => {
            console.error("FileReader error:", e);
            reject(new Error("Error reading audio file."));
        };
        reader.readAsArrayBuffer(file); // Read as ArrayBuffer for decodeAudioData
    });
}


export function initAudioAnalysis(decodedBuffer) {
     if (!audioContext || audioContext.state === 'closed') {
        console.warn("Audio context not ready or closed, cannot init analysis.");
        return;
     }
    if (!decodedBuffer) {
        console.error("Cannot initialize analysis without a decoded buffer.");
        return;
    }
    // Use the stored buffer
    audioBuffer = decodedBuffer;

    analyser = audioContext.createAnalyser();
    analyser.fftSize = Constants.AUDIO_FFT_SIZE;

    const bufferLength = analyser.frequencyBinCount;
    dataArray = new Uint8Array(bufferLength);

    // Source node will be created/recreated in startAudio
    console.log("Audio analysis initialized");
}

export function startAudio() {
    if (!audioContext || audioContext.state === 'closed') {
        console.error("AudioContext not available or closed.");
        return;
    }
     if (!audioBuffer) {
        console.error("Audio buffer is not loaded.");
        return;
     }
    if (!analyser) {
        console.error("Analyser not initialized.");
        return;
    }

    // Stop and disconnect previous source if it exists and is playing
    if (source) {
        try {
            if (source.playbackState === source.PLAYING_STATE || source.playbackState === source.STARTED_STATE) {
                 source.stop();
            }
            source.disconnect();
        } catch (e) {
            console.warn("Error stopping/disconnecting previous source:", e);
        }
    }


    // Create a new source node for playback
    source = audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(analyser);
    analyser.connect(audioContext.destination); // Connect analyser to output

    source.onended = () => {
        console.log("Audio playback finished.");
        // Optionally trigger game over or some other event
        // Be careful here, might conflict with manual stopping in gameOver
    };

    try {
        // Ensure context is running
        if (audioContext.state === 'suspended') {
            audioContext.resume().then(() => {
                 source.start(0);
                 console.log("Audio (resumed) started");
            }).catch(e => console.error("Error resuming context for start:", e));
        } else {
            source.start(0);
            console.log("Audio started");
        }
    } catch (error) {
        console.error("Error starting audio:", error);
        // Potentially trigger game over state here
    }
}

export function stopAudio() {
     if (source && source.buffer) {
        try {
             // Check playbackState if available, otherwise assume it might be playing
             const isPlaying = source.playbackState === source.PLAYING_STATE || source.playbackState === source.STARTED_STATE;
             // Some browsers might throw if stop() is called when not playing
             if (isPlaying) {
                 source.stop();
                 console.log("Audio stopped.");
             }
             source.disconnect(); // Disconnect after stopping
             source = null; // Allow garbage collection
        } catch (e) {
            // Ignore errors if already stopped or in an invalid state
            console.warn("Audio source likely already stopped or invalid:", e);
        }
    }
}

export function updateAnalysis() {
    if (analyser && dataArray) {
        analyser.getByteFrequencyData(dataArray);
        return calculateIntensity(dataArray);
    }
    return 0; // Return default intensity if analyser not ready
}

// Optional: getters for analyser/dataArray if needed elsewhere, though calculation is done here now
export const getAnalyser = () => analyser;
export const getDataArray = () => dataArray;