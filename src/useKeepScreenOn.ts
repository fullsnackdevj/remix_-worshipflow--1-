import { useEffect } from "react";

/**
 * Stops the phone from locking by itself while music plays: the YouTube player
 * pauses when the screen locks. Does nothing where the browser has no wake lock,
 * and cannot stop a lock the person makes with the power button.
 */
export function useKeepScreenOn(playing: boolean) {
    useEffect(() => {
        const wakeLock = (navigator as any).wakeLock;
        if (!playing || !wakeLock) return;
        let lock: any = null;
        let stopped = false;
        let asking = false;
        const hold = async () => {
            if (document.visibilityState !== "visible" || asking || (lock && !lock.released)) return;
            asking = true;
            try {
                lock = await wakeLock.request("screen");
                if (stopped) lock.release().catch(() => { });
            } catch { /* battery saver, or not allowed: the screen locks as usual */ }
            asking = false;
        };
        hold();
        // The browser drops the lock whenever the app is hidden
        document.addEventListener("visibilitychange", hold);
        return () => {
            stopped = true;
            document.removeEventListener("visibilitychange", hold);
            lock?.release().catch(() => { });
        };
    }, [playing]);
}
