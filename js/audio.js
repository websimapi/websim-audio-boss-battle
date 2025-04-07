import * as THREE from 'three';
import { audioPlayer, startButton, loadingMessage, overlayMessage, availablePatterns } from './config.js'; 
import { validatePatternSelection } from './ui.js';

export let audioContext = null;
export let analyser = null;
export let source = null;
export let dataArray = null;

export function setupAudioContext() {
    if (audioContext) {
        if (audioContext.state === 'closed') {
            audioContext = null;
        } else {
            console.log("Attempting to reuse existing AudioContext.");
            try {
                if (!source) source = audioContext.createMediaElementSource(audioPlayer);
                if (!analyser) analyser = audioContext.createAnalyser();

                analyser.fftSize = 1024;
                analyser.smoothingTimeConstant = 0.65;
                const bufferLength = analyser.frequencyBinCount;
                if (!dataArray || dataArray.length !== bufferLength) {
                    dataArray = new Uint8Array(bufferLength);
                }

                source.disconnect();
                analyser.disconnect();
                source.connect(analyser);
                analyser.connect(audioContext.destination);
                console.log("AudioContext reconnected/reused.");
                return true; 
            } catch (e) {
                console.error("Error reusing/reconnecting existing AudioContext:", e, "Will attempt to recreate.");
                audioContext.close().catch(err => console.error("Error closing faulty context:", err));
                audioContext = null;
                source = null;
                analyser = null;
            }
        }
    }

    try {
        console.log("Creating new AudioContext.");
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        source = audioContext.createMediaElementSource(audioPlayer);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.65;
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);

        source.connect(analyser);
        analyser.connect(audioContext.destination);
        console.log("New AudioContext setup complete (FFT: 1024).");
        return true; 
    } catch (e) {
        console.error("Error setting up new AudioContext:", e);
        alert("Could not initialize audio processing. Your browser might not support the Web Audio API or there was an issue with the audio source.");
        audioContext = null;
        if (startButton) startButton.disabled = true;
        return false; 
    }
}

export function handleAudioUpload(event, gameState) {
    const file = event.target.files[0];
    if (file) {
        if (loadingMessage) loadingMessage.style.display = 'block';
        if (startButton) startButton.disabled = true;

        if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
            URL.revokeObjectURL(audioPlayer.src);
        }

        const objectURL = URL.createObjectURL(file);
        audioPlayer.src = objectURL;

        if (audioContext && audioContext.state !== 'closed') {
            audioContext.close().catch(e => console.error("Error closing previous AudioContext:", e));
        }
        audioContext = null; 
        source = null;
        analyser = null;
        dataArray = null;

        audioPlayer.onloadedmetadata = () => {
            if (setupAudioContext()) {
                if (startButton) startButton.disabled = !validatePatternSelection(); 
                if (overlayMessage) overlayMessage.textContent = `Ready to play: ${file.name}`;
                console.log("Audio loaded and context ready:", file.name);
            } else {
                if (overlayMessage) overlayMessage.textContent = "Error initializing audio. Please try another file.";
                if (startButton) startButton.disabled = true;
            }
            if (loadingMessage) loadingMessage.style.display = 'none';
        };
        audioPlayer.onerror = (e) => {
            console.error("Audio loading error:", e);
            alert("Error loading audio file. It might be corrupted or an unsupported format.");
            if (loadingMessage) loadingMessage.style.display = 'none';
            if (overlayMessage) overlayMessage.textContent = "Error loading audio. Please try another file.";
            if (startButton) startButton.disabled = true;
            if (audioUpload) audioUpload.value = null; 
            if (audioPlayer.src && audioPlayer.src.startsWith('blob:')) {
                URL.revokeObjectURL(audioPlayer.src);
                audioPlayer.src = '';
            }
        }
    } else {
        if (startButton) startButton.disabled = true;
        if (overlayMessage) overlayMessage.textContent = "Upload an audio file and press Start!";
    }
}


export function getAudioIntensity() {
    if (!analyser || !dataArray || !audioContext) { 
        return { average: 0, bass: 0, lowMid: 0, highMid: 0, treble: 0, overallIntensity: 0 };
    }

    analyser.getByteFrequencyData(dataArray);

    const bufferLength = analyser.frequencyBinCount;
    const sampleRate = audioContext.sampleRate || 44100;
    const binWidth = sampleRate / analyser.fftSize;

    const bassEndHz = 250;
    const lowMidEndHz = 1000;
    const highMidEndHz = 4000;
    const trebleStartHz = 4000; 

    const bassEndIndex = Math.min(bufferLength - 1, Math.max(1, Math.floor(bassEndHz / binWidth)));
    const lowMidStartIndex = bassEndIndex;
    const lowMidEndIndex = Math.min(bufferLength - 1, Math.floor(lowMidEndHz / binWidth));
    const highMidStartIndex = lowMidEndIndex;
    const highMidEndIndex = Math.min(bufferLength - 1, Math.floor(highMidEndHz / binWidth));
    const trebleStartIndex = highMidEndIndex;

    let bassSum = 0, lowMidSum = 0, highMidSum = 0, trebleSum = 0, overallSum = 0;

    for (let i = 0; i < bassEndIndex; i++) {
        bassSum += dataArray[i];
    }
    const bassAverage = bassEndIndex > 0 ? bassSum / bassEndIndex : 0;

    for (let i = lowMidStartIndex; i < lowMidEndIndex; i++) {
        lowMidSum += dataArray[i];
    }
    const lowMidAverage = lowMidEndIndex - lowMidStartIndex > 0 ? lowMidSum / (lowMidEndIndex - lowMidStartIndex) : 0;

    for (let i = highMidStartIndex; i < highMidEndIndex; i++) {
        highMidSum += dataArray[i];
    }
    const highMidAverage = highMidEndIndex - highMidStartIndex > 0 ? highMidSum / (highMidEndIndex - highMidStartIndex) : 0;

    for (let i = trebleStartIndex; i < bufferLength; i++) {
        trebleSum += dataArray[i];
    }
    const trebleAverage = bufferLength - trebleStartIndex > 0 ? trebleSum / (bufferLength - trebleStartIndex) : 0;

    for (let i = 0; i < bufferLength; i++) {
        overallSum += dataArray[i];
    }
    const overallAverage = bufferLength > 0 ? overallSum / bufferLength : 0;

    const NORM_BASS = 190; 
    const NORM_LOW_MID = 170;
    const NORM_HIGH_MID = 160;
    const NORM_TREBLE = 150;
    const NORM_OVERALL = 150; 

    const normalizedBass = Math.min(1, Math.max(0, bassAverage / NORM_BASS));
    const normalizedLowMid = Math.min(1, Math.max(0, lowMidAverage / NORM_LOW_MID));
    const normalizedHighMid = Math.min(1, Math.max(0, highMidAverage / NORM_HIGH_MID));
    const normalizedTreble = Math.min(1, Math.max(0, trebleAverage / NORM_TREBLE));
    const normalizedOverall = Math.min(1, Math.max(0, overallAverage / NORM_OVERALL));

    const overallIntensity = Math.min(1, Math.max(0,
        normalizedBass * 0.40 +
        normalizedLowMid * 0.30 +
        normalizedHighMid * 0.15 +
        normalizedTreble * 0.05 + 
        normalizedOverall * 0.10 
    ));

    return {
        average: normalizedOverall, 
        bass: normalizedBass,
        lowMid: normalizedLowMid,
        highMid: normalizedHighMid,
        treble: normalizedTreble,
        overallIntensity: overallIntensity
    };
}