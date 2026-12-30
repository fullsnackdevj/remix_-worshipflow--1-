import { auth } from "./firebase";
import { accessNeeded } from "./apiAccess";

/** Adds the signed-in user's Google token to every request the app makes to its own /api. */
export function sendSignInToken() {
  const plain = window.fetch.bind(window);
  let lastToken = "";

  window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), window.location.origin);
    const method = (init.method ?? request?.method ?? "GET").toUpperCase();
    // Never to another site, and not on the public pages' requests
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")
      || accessNeeded(method, url.pathname.slice(4)) === "public") return plain(input, init);

    const headers = new Headers(init.headers ?? request?.headers);
    const send = (token?: string) => {
      if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
      return plain(input, { ...init, headers });
    };
    // A request made while the page closes cannot wait for anything
    // (right after opening there is none yet, so that one takes the normal path)
    if (init.keepalive && lastToken) return send(lastToken);

    return auth.authStateReady()
      .then(() => auth.currentUser?.getIdToken())
      .catch(() => undefined) // offline: send it as before
      .then(token => { lastToken = token ?? ""; return send(token); });
  };
}
