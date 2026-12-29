import { gatewayUrl, POMELO_APP_ID } from "./config";
import { isPomeloOsEmbedded } from "./embed";
import { isPomeloSignedIn } from "./session";
import { visitorMessage } from "./visitor-messages";

const DEVICE_KEY = "meeting-memo:pomelo-visitor-device-v1";
const SESSION_KEY = "meeting-memo:pomelo-visitor-session-v1";
const CHANGE = "pomelo-visitor-credit-changed";
const SESSION_URL = gatewayUrl("/anon/session");
const FREE_POINTS = 100;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_OPTIONS = { cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" } as const;

type Balance = { allowance_points: number; remaining_points: number };
type VisitorSession = Balance & { token: string; expires_at: string };
let opening: Promise<string> | undefined;

function isBalance(value: unknown): value is Balance {
  if (!value || typeof value !== "object") return false;
  const { allowance_points, remaining_points } = value as Partial<Balance>;
  return typeof allowance_points === "number" && Number.isSafeInteger(allowance_points) &&
    typeof remaining_points === "number" && Number.isSafeInteger(remaining_points) &&
    remaining_points >= 0 && remaining_points <= allowance_points;
}

function isSession(value: unknown): value is VisitorSession {
  if (!isBalance(value)) return false;
  const { token, expires_at } = value as Partial<VisitorSession>;
  return typeof token === "string" && /^pga_[A-Za-z0-9_-]+$/.test(token) &&
    typeof expires_at === "string" && Number.isFinite(Date.parse(expires_at));
}

function readSession(): VisitorSession | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null");
    if (isSession(value)) return value;
  } catch { /* Access to visitor credit requires browser storage. */ }
}

function writeSession(value: VisitorSession) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(value));
  window.dispatchEvent(new Event(CHANGE));
}

export const canUseVisitorAi = () => typeof window !== "undefined" && !isPomeloSignedIn() && !isPomeloOsEmbedded();
export const getVisitorRemaining = () => readSession()?.remaining_points ?? FREE_POINTS;

export function subscribeVisitorCredit(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_KEY || event.key === null) listener();
  };
  window.addEventListener(CHANGE, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function visitorGatewayMessage(code: string | undefined, status: number, remaining: number): string | undefined {
  if (code === "anon_credit_exhausted") return visitorMessage(remaining === 0 ? "exhausted" : "insufficient");
  if (status === 413) return visitorMessage("tooLarge");
  if (code === "invalid_api_key" && status === 401) return visitorMessage("expired");
  if (code === "anon_chat_in_progress" || code === "rate_limit_exceeded" || code === "upstream_rate_limited") return visitorMessage("busy");
  if (code === "free_credit_used_up" || code === "anon_device_limit" || code === "not_allowed" || code === "origin_not_allowed")
    return visitorMessage("unavailable");
}

function updateSession(token: string, update: (value: VisitorSession) => VisitorSession) {
  const current = readSession();
  if (current?.token !== token) return;
  const next = update(current);
  if (next.remaining_points === current.remaining_points && next.allowance_points === current.allowance_points && next.expires_at === current.expires_at) return;
  try { writeSession(next); }
  catch { /* A balance write must not prevent saving a completed AI response. */ }
}

export function observeVisitorResponse(token: string, response: Response) {
  const header = response.headers.get("X-Pomelo-Anon-Remaining");
  if (header !== null && /^\d+$/.test(header)) {
    // Concurrent tabs can finish reading responses out of order. A grant only decreases.
    updateSession(token, current => ({ ...current, remaining_points: Math.min(current.remaining_points, Number(header)) }));
  }
  if (response.status === 401) {
    updateSession(token, current => ({ ...current, expires_at: new Date(0).toISOString() }));
  }
}

/** Check an existing grant without issuing a new one on page load. */
export async function refreshVisitorBalance() {
  const current = readSession();
  if (!canUseVisitorAi() || !current || Date.parse(current.expires_at) <= Date.now()) return;
  try {
    const response = await fetch(SESSION_URL, {
      ...SESSION_OPTIONS,
      headers: { Authorization: `Bearer ${current.token}` },
      signal: AbortSignal.timeout(15_000),
    });
    observeVisitorResponse(current.token, response);
    if (!response.ok) return;
    const balance: unknown = await response.json();
    if (isBalance(balance)) {
      updateSession(current.token, value => ({
        ...value,
        allowance_points: balance.allowance_points,
        remaining_points: Math.min(value.remaining_points, balance.remaining_points),
      }));
    }
  } catch { /* The last known balance remains available offline. */ }
}

async function openSession(): Promise<string> {
  const cached = readSession();
  if (cached?.remaining_points === 0) throw new Error(visitorMessage("exhausted"));
  if (cached && Date.parse(cached.expires_at) > Date.now()) return cached.token;
  let session: VisitorSession;
  try {
    let device = localStorage.getItem(DEVICE_KEY);
    if (!device || !UUID_V4.test(device)) {
      device = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, device);
    }
    const response = await fetch(SESSION_URL, {
      ...SESSION_OPTIONS,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: POMELO_APP_ID, device }),
      signal: AbortSignal.timeout(15_000),
    });
    const value = await response.json();
    if (!response.ok) {
      const message = visitorGatewayMessage(value?.error?.code, response.status, cached?.remaining_points ?? FREE_POINTS);
      if (message) throw new VisitorSessionRefused(message);
    }
    if (!response.ok || !isSession(value) || Date.parse(value.expires_at) <= Date.now())
      throw new Error("Invalid visitor session response.");
    session = value;
    writeSession(session);
  } catch (error) {
    if (error instanceof VisitorSessionRefused) throw error;
    throw new Error(visitorMessage("unavailable"), { cause: error });
  }
  if (session.remaining_points === 0) throw new Error(visitorMessage("exhausted"));
  return session.token;
}

class VisitorSessionRefused extends Error {}

/** Hold issuance across tabs so a second tab cannot rotate a freshly issued token. */
export function getVisitorToken(): Promise<string> {
  opening ??= (navigator.locks ? navigator.locks.request(SESSION_KEY, openSession) : openSession())
    .finally(() => { opening = undefined; });
  return opening;
}
