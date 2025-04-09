// --- Database Management for Audio Boss Battle ---
// Handles storing and retrieving replay data

let dbRoom = null;

/**
 * Initialize database connection
 */
export function initDatabase() {
    try {
        console.log("Initializing database connection...");
        dbRoom = new WebsimSocket();
        console.log("Database connection established successfully");
        return true;
    } catch (error) {
        console.error("Error initializing database:", error);
        return false;
    }
}

/**
 * Get the database connection
 * @returns {WebsimSocket|null} The database connection
 */
export function getRoom() {
    return dbRoom;
}

/**
 * Save a replay to the database
 * @param {Object} replayData - Object containing all replay information
 * @returns {Promise<Object>} The saved replay object
 */
export async function saveReplay(replayData) {
    try {
        if (!dbRoom) {
            throw new Error("Database not initialized");
        }
        
        // Make sure the audio URL exists
        if (!replayData.audioUrl) {
            throw new Error("No audio URL provided for replay");
        }
        
        // Create a record in the 'audioboss_replay' collection
        const replay = await dbRoom.collection('audioboss_replay').create({
            songName: replayData.songName || "Unknown Song",
            audioUrl: replayData.audioUrl,
            duration: replayData.duration || 0,
            score: replayData.score || 0,
            settings: replayData.settings || {},
            playerData: replayData.playerData || [],
            bulletEvents: replayData.bulletEvents || [],
            audioData: replayData.audioData || [],
            gameSeed: replayData.gameSeed || 0,
            created_at: new Date().toISOString()
        });
        
        console.log("Replay saved successfully:", replay.id);
        return replay;
    } catch (error) {
        console.error("Error saving replay:", error);
        throw error;
    }
}

/**
 * Get a replay by ID
 * @param {string} replayId - The ID of the replay to fetch
 * @returns {Promise<Object>} The replay object
 */
export async function getReplayById(replayId) {
    try {
        if (!dbRoom) {
            throw new Error("Database not initialized");
        }
        
        // Use a promise to wait for the replay to be found
        return new Promise((resolve, reject) => {
            // Set a timeout to prevent hanging
            const timeout = setTimeout(() => {
                unsubscribe();
                reject(new Error("Timed out waiting for replay"));
            }, 5000);
            
            // Subscribe to get all replays
            const unsubscribe = dbRoom.collection('audioboss_replay').subscribe(replays => {
                const replay = replays.find(r => r.id === replayId);
                if (replay) {
                    clearTimeout(timeout);
                    unsubscribe();
                    resolve(replay);
                }
            });
        });
    } catch (error) {
        console.error("Error getting replay:", error);
        throw error;
    }
}

/**
 * Delete a replay by ID
 * @param {string} replayId - The ID of the replay to delete
 * @returns {Promise<boolean>} True if deleted successfully
 */
export async function deleteReplay(replayId) {
    try {
        if (!dbRoom) {
            throw new Error("Database not initialized");
        }
        
        await dbRoom.collection('audioboss_replay').delete(replayId);
        console.log("Replay deleted successfully:", replayId);
        return true;
    } catch (error) {
        console.error("Error deleting replay:", error);
        return false;
    }
}