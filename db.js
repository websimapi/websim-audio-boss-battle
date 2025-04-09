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
    
    return await room.collection('audioboss_replay').create(replayData);
}

// Subscribe to replay changes
export function subscribeToReplays(callback) {
    const room = getRoom();
    if (!room) return () => {}; // Return empty unsubscribe function
    
    return room.collection('audioboss_replay').subscribe(callback);
}