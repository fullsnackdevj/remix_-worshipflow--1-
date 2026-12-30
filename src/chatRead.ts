// Remembering what was read in chat, on this phone.
// Chat pictures can fill the browser's small storage; a read mark must still save.

export function saveReadMark(key: string, at: number) {
    try {
        localStorage.setItem(key, String(at));
    } catch {
        // Full: drop the saved copies of messages (they reload from the server) and try again
        try {
            Object.keys(localStorage).filter(k => /^wf_.+_cache_/.test(k)).forEach(k => localStorage.removeItem(k));
            localStorage.setItem(key, String(at));
        } catch { /* storage blocked altogether */ }
    }
}

/** Messages as saved on the phone: without the pictures, which are what fill it up. */
export function withoutPictures<T extends { imageUrl?: string }>(messages: T[]): T[] {
    return messages.map(m => (m.imageUrl?.startsWith("data:") ? { ...m, imageUrl: undefined } : m));
}

export const isReadMark = (key: string) => /^wf_.+_read_/.test(key);
