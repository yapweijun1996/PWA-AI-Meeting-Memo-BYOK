// Sign-in with Pomelo and the Pomelo AI credit (Pomelo App Contract v1).
// Port of @pomelo/app-sdk auth for this app: OAuth 2.1 authorization code + PKCE S256, public client "meeting-memo".
// The app holds no provider keys. Every AI request carries the current Pomelo access token and is billed to the
// signed-in company's Pomelo AI credit. OAuth tokens use origin storage; OS tokens stay in page memory.

import { POMELO_APP_ID, POMELO_ISSUER, POMELO_MOCK, POMELO_SCOPES, POMELO_SIGNIN_OPEN } from "./config";
import { isPomeloOsEmbedded } from "./embed";
import { readOsAccessToken, type OsAccessToken } from "./os-bridge";
export { POMELO_APP_ID, POMELO_GATEWAY, POMELO_ISSUER, POMELO_MOCK, gatewayUrl, pomeloTopUpUrl } from "./config";

export type PomeloAccount = {
  sub: string;
  company_id: string;
  company_name: string;
  role: string;
  app_id: string;
  scopes: string[];
  credit?: { balance_points: number } | null;
  /** Local time the account was read; not part of the Pomelo response. */
  fetched_at?: number;
};
type Tokens = { accessToken: string; refreshToken?: string; expiresAt: number };
type PendingSignIn = { verifier: string; state: string };
type Stored = { tokens?: Tokens; account?: PomeloAccount | null; pending?: PendingSignIn };

const STORAGE_KEY = "meeting-memo:pomelo-session-v1";
const POPUP_KEY = "meeting-memo:pomelo-popup-pkce-v1";
const resource = `${POMELO_ISSUER}/apps/${POMELO_APP_ID}`;
const REFRESH_MARGIN_MS = 120_000;

const read = (): Stored => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Stored; } catch { return {}; }
};
const write = (value: Stored) => {
  try {
    if (value.tokens || value.pending) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* Storage unavailable: the session lasts for this page only. */ }
  memory = value;
  notify();
};
let memory: Stored = read();
let osSession: { tokens: OsAccessToken; account?: PomeloAccount } | undefined;
let signedOutOfOs = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<void> | undefined;

function notify() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("memo-keys-changed"));
  window.dispatchEvent(new Event("pomelo-session-changed"));
}

const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const randomString = (length = 48) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return b64url(bytes);
};
const challengeFor = async (verifier: string) =>
  b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

export const pomeloRedirectUri = () => `${location.origin}${import.meta.env.BASE_URL ?? "/"}`;

/** Current access token, or "" when signed out or expired. Synchronous so request code can read it at send time. */
export function getPomeloToken(): string {
  const tokens = (osSession ?? memory).tokens;
  if (!tokens || tokens.expiresAt <= Date.now()) return "";
  return tokens.accessToken;
}
export const isPomeloSignedIn = () => isPomeloOsEmbedded() ? !!getPomeloToken() : !!memory.tokens;
export const getPomeloAccount = () => (osSession ?? memory).account ?? null;

/**
 * Authorization header value for a gateway request. Reads the freshest Pomelo token at send time, so a long job
 * keeps working across token refreshes. Falls back to the caller's value only when no Pomelo session exists
 * (unit tests that pass an explicit token).
 */
export function pomeloBearer(fallback = ""): string {
  const token = getPomeloToken() || fallback.trim();
  return `Bearer ${token}`;
}

async function authorizeUrl({ verifier, state }: PendingSignIn) {
  const url = new URL(`${POMELO_ISSUER}/apps/${POMELO_APP_ID}/oauth/authorize`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: POMELO_APP_ID,
    redirect_uri: pomeloRedirectUri(),
    scope: POMELO_SCOPES.join(" "),
    state,
    code_challenge: await challengeFor(verifier),
    code_challenge_method: "S256",
    resource,
  }).toString();
  return url.toString();
}

export async function beginPomeloSignIn(): Promise<"started" | "popup-blocked"> {
  if (!POMELO_SIGNIN_OPEN) throw new Error("Pomelo sign-in is opening soon.");
  if (POMELO_MOCK) {
    write({
      tokens: { accessToken: "pomelo-mock-token", expiresAt: Date.now() + 365 * 86_400_000 },
      account: { sub: "mock-user", company_id: "mock-company", company_name: "Mock company", role: "manager", app_id: POMELO_APP_ID, scopes: POMELO_SCOPES, credit: { balance_points: 25_000 } },
    });
    return "started";
  }
  const pending = { verifier: randomString(), state: randomString(16) };
  if (isPomeloOsEmbedded()) {
    if (getPomeloToken()) return "started";
    // Startup checks the bridge and stored session before the button is shown. Reserve a window
    // during the click, while user activation is available, before computing the PKCE challenge.
    const popup = window.open("", "_blank", "popup,width=480,height=650");
    try {
      if (signedOutOfOs && await restoreOsSession()) {
        popup?.close();
        return "started";
      }
      if (!popup) return "popup-blocked";
      popup.sessionStorage.setItem(POPUP_KEY, JSON.stringify(pending));
      popup.opener = null;
      popup.location.replace(await authorizeUrl(pending));
    } catch (error) {
      popup?.close();
      throw error;
    }
  } else {
    write({ ...memory, pending });
    location.assign(await authorizeUrl(pending));
  }
  return "started";
}

async function tokenRequest(body: Record<string, string>) {
  const response = await fetch(`${POMELO_ISSUER}/apps/${POMELO_APP_ID}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: POMELO_APP_ID, resource, ...body }),
    credentials: "omit",
    cache: "no-store",
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || typeof json.access_token !== "string") {
    const error = new Error(String(json.error_description || json.error || `Pomelo sign-in failed (HTTP ${response.status}).`));
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  const expiresIn = typeof json.expires_in === "number" ? json.expires_in : 900;
  const tokens: Tokens = {
    accessToken: json.access_token,
    refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : memory.tokens?.refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
  };
  write({ tokens, account: body.grant_type === "refresh_token" ? memory.account : null });
  scheduleRefresh();
}

/** Finish a redirect, strip the OAuth query, and report whether this is a completed popup. */
async function completeFromUrl(): Promise<boolean> {
  const url = new URL(location.href);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  const state = url.searchParams.get("state");
  if (!code && !error) return false;
  let popupPending: PendingSignIn | undefined;
  try { popupPending = JSON.parse(sessionStorage.getItem(POPUP_KEY) ?? "null") ?? undefined; }
  catch { /* The ordinary redirect uses origin storage. */ }
  const pending = popupPending ?? memory.pending;
  ["code", "state", "error", "error_description", "iss"].forEach((k) => url.searchParams.delete(k));
  history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
  if (popupPending) sessionStorage.removeItem(POPUP_KEY);
  else write({ tokens: memory.tokens, account: memory.account });
  if (error) throw new Error(error === "access_denied" ? "Pomelo sign-in was cancelled or this app is not enabled for your company." : `Pomelo sign-in failed: ${error}.`);
  if (!pending || pending.state !== state) throw new Error("Pomelo sign-in could not be verified. Sign in again.");
  await tokenRequest({ grant_type: "authorization_code", code: code!, redirect_uri: pomeloRedirectUri(), code_verifier: pending.verifier });
  return !!popupPending;
}

async function refresh() {
  const refreshToken = memory.tokens?.refreshToken;
  if (!refreshToken || POMELO_MOCK) return;
  if (!refreshing)
    refreshing = tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken })
      .catch((error: Error & { status?: number }) => {
        // A refused refresh token means the session ended (signed out elsewhere, app disabled, member removed).
        if (error.status === 400 || error.status === 401) write({});
      })
      .finally(() => { refreshing = undefined; });
  return refreshing;
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  if (osSession) {
    const wait = Math.max(0, osSession.tokens.expiresAt - Date.now());
    refreshTimer = setTimeout(() => void renewOsSession(), Math.min(wait, 2_147_483_647));
    return;
  }
  const tokens = memory.tokens;
  if (!tokens?.refreshToken || POMELO_MOCK) return;
  const wait = Math.max(0, tokens.expiresAt - Date.now() - REFRESH_MARGIN_MS);
  refreshTimer = setTimeout(() => void refresh(), wait);
}

function activateOsSession(tokens: OsAccessToken) {
  osSession = { tokens };
  signedOutOfOs = false;
  scheduleRefresh();
  notify();
}

async function restoreOsSession(): Promise<boolean> {
  const tokens = await readOsAccessToken();
  if (tokens) {
    activateOsSession(tokens);
    return true;
  }
  await resumeStoredSession();
  return !!getPomeloToken();
}

async function resumeStoredSession() {
  memory = read();
  if (memory.tokens && memory.tokens.expiresAt - Date.now() < REFRESH_MARGIN_MS) await refresh();
  if (getPomeloToken()) signedOutOfOs = false;
  scheduleRefresh();
  notify();
}

async function renewOsSession() {
  const previous = osSession;
  if (!previous || previous.tokens.expiresAt > Date.now()) return;
  const tokens = await readOsAccessToken();
  if (osSession !== previous) return;
  if (tokens) {
    activateOsSession(tokens);
    if (previous.account) void refreshPomeloAccount();
    return;
  }
  osSession = undefined;
  await resumeStoredSession();
}

const ACCOUNT_MAX_AGE_MS = 60_000;
/** Read the signed-in person, company and AI credit balance; a reading younger than a minute is reused. */
export async function refreshPomeloAccount(force = false): Promise<PomeloAccount | null> {
  if (POMELO_MOCK) return getPomeloAccount();
  const session = osSession;
  const cached = getPomeloAccount();
  if (!force && cached?.fetched_at && Date.now() - cached.fetched_at < ACCOUNT_MAX_AGE_MS) return cached;
  const token = getPomeloToken();
  if (!token) return null;
  try {
    const response = await fetch(`${POMELO_ISSUER}/apps/api/v1/me`, { headers: { Authorization: `Bearer ${token}` }, credentials: "omit", cache: "no-store" });
    if (response.status === 401 && !session && token === getPomeloToken()) await refresh();
    if (!response.ok) return getPomeloAccount();
    const account = { ...((await response.json()) as PomeloAccount), fetched_at: Date.now() };
    if (session !== osSession || token !== getPomeloToken()) return getPomeloAccount();
    if (session) {
      session.account = account;
      notify();
    } else write({ ...memory, account });
    return account;
  } catch {
    return getPomeloAccount();
  }
}

export async function signOutPomelo() {
  clearTimeout(refreshTimer);
  if (osSession) {
    osSession = undefined;
    signedOutOfOs = true;
    memory = {};
    notify();
    return;
  }
  const refreshToken = memory.tokens?.refreshToken;
  write({});
  if (refreshToken && !POMELO_MOCK)
    await fetch(`${POMELO_ISSUER}/apps/${POMELO_APP_ID}/oauth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken, client_id: POMELO_APP_ID }),
      credentials: "omit",
    }).catch(() => undefined);
}

/** Call once at start-up: finishes a sign-in redirect, refreshes an expiring token, keeps it fresh. */
let signInError = "";
export const getPomeloSignInError = () => signInError;
export async function initializePomeloSession(): Promise<string> {
  let error = "";
  if (isPomeloOsEmbedded()) await restoreOsSession();
  else {
    try {
      if (await completeFromUrl()) {
        window.close();
        return "";
      }
    } catch (e) { error = e instanceof Error ? e.message : "Pomelo sign-in failed."; }
    if (memory.tokens && memory.tokens.expiresAt - Date.now() < REFRESH_MARGIN_MS) await refresh();
    scheduleRefresh();
  }
  signInError = error;
  if (typeof document !== "undefined")
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (osSession) void renewOsSession();
      else if (memory.tokens && memory.tokens.expiresAt - Date.now() < REFRESH_MARGIN_MS) void refresh();
    });
  if (typeof window !== "undefined")
    window.addEventListener("storage", (event) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      if (osSession) return;
      memory = read();
      if (memory.tokens) signedOutOfOs = false;
      scheduleRefresh();
      notify();
    });
  return error;
}
