// The welcome screen stays up until the app's first data has arrived.
// Each part registers what it is waiting for; the screen lifts when all have finished.

const pending: Promise<unknown>[] = [];
let ready = false;
let done: () => void;
export const bootReady = new Promise<void>(resolve => { done = resolve; });

export function holdBoot(work: Promise<unknown>) {
    if (!ready) pending.push(work);
}

export function markBootReady() {
    const count = pending.length;
    Promise.allSettled(pending).then(() => setTimeout(() => {
        // The dashboard is a separate file, so its own requests can register late
        if (pending.length > count) return markBootReady();
        ready = true;
        done();
    }, 400));
}
