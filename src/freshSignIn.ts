// One-time "everyone signs in again". Anyone whose last sign-in is older than this
// is signed out the next time they open the app, then never again.
// To do it again later, move the date forward to a moment that has already passed.
export const SIGN_IN_AGAIN_IF_BEFORE = "2026-12-30T03:44:00Z";

export function needsFreshSignIn(lastSignInTime: string | undefined, cutoff = SIGN_IN_AGAIN_IF_BEFORE): boolean {
    const last = Date.parse(lastSignInTime ?? "");
    return Number.isFinite(last) && last < Date.parse(cutoff);
}

/** Forget skipped notification prompts, so the Enable prompt shows after signing back in. */
export function askAboutPushAgain() {
    try {
        localStorage.removeItem("pushSkipCount");
        localStorage.removeItem("pushPromptDismissed");
        Object.keys(sessionStorage).filter(k => k.startsWith("wf_fcm_")).forEach(k => sessionStorage.removeItem(k));
    } catch { /* storage blocked: the prompt follows its usual timing */ }
}
