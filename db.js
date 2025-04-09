// Database and Replay Sharing functionality
let room = null;

// Initialize the database connection
export function initDatabase() {
    if (!room) {
        try {
            room = new WebsimSocket();
            console.log("Database connection initialized");
            return room;
        } catch (error) {
            console.error("Error initializing database:", error);
            return null;
        }
    }
    return room;
}

// Get the room instance
export function getRoom() {
    if (!room) {
        return initDatabase();
    }
    return room;
}

// Get all replays
export function getAllReplays() {
    const room = getRoom();
    if (!room) return [];
    
    return room.collection('audioboss_replay').getList();
}

// Get a specific replay by ID
export function getReplayById(id) {
    const room = getRoom();
    if (!room) return null;
    
    const replays = room.collection('audioboss_replay').getList();
    return replays.find(r => r.id === id);
}

// Save a new replay
export async function saveReplay(replayData) {
    const room = getRoom();
    if (!room) throw new Error("Database not initialized");
    
    try {
        console.log("Attempting to save to collection: audioboss_replay");
        // Ensure we're not saving undefined or invalid data
        if (!replayData || typeof replayData !== 'object') {
            throw new Error("Invalid replay data format");
        }
        
        // Make sure required fields are present
        if (!replayData.audioUrl || !replayData.songName) {
            throw new Error("Missing required fields in replay data");
        }
        
        // Create a clean copy without any potential circular references
        const cleanedData = {
            songName: replayData.songName,
            audioUrl: replayData.audioUrl,
            duration: replayData.duration || 0,
            score: replayData.score || 0,
            settings: replayData.settings || {},
            playerData: replayData.playerData || [],
            bulletEvents: replayData.bulletEvents || [],
            audioData: replayData.audioData || [],
            gameSeed: replayData.gameSeed || 0,
            timestamp: Date.now()
        };
        
        // Create the record
        return await room.collection('audioboss_replay').create(cleanedData);
    } catch (error) {
        console.error("Error in saveReplay:", error);
        throw error; // Re-throw for proper handling upstream
    }
}

// Subscribe to replay changes
export function subscribeToReplays(callback) {
    const room = getRoom();
    if (!room) return () => {}; // Return empty unsubscribe function
    
    return room.collection('audioboss_replay').subscribe(callback);
}