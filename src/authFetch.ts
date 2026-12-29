import { auth } from "./firebase";

/** fetch, plus the signed-in user's Google token for routes that check who is asking. */
export async function authFetch(url: string, init: RequestInit = {}) {
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}
