import { POMELO_APP_ID } from "./config";
import { isPomeloOsEmbedded } from "./embed";

export type OsAccessToken = { accessToken: string; expiresAt: number };
type OsEvent = { name: string; [key: string]: unknown };
type WindowSettings = { title?: string; badge?: number; size?: { w: number; h: number } };
type PendingRequest = {
  timer: ReturnType<typeof setTimeout>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

const OS_ORIGIN = "https://os.pomelostem.com";
const AUTH_TIMEOUT_MS = 2_000;
const bridgeError = (message: string, code?: string) => Object.assign(new Error(message), { code });

/** Pomelo OS Bridge v1. The validated welcome transfers a shell-owned MessagePort. */
export async function createOsBridge({ appId, window: w = globalThis.window, timeoutMs = 10_000 }: {
  appId: string;
  window?: Window;
  timeoutMs?: number;
}) {
  if (!isPomeloOsEmbedded(w)) return null;
  let origin: string;
  try { origin = new URL(w.document.referrer).origin; } catch { return null; }
  if (origin !== OS_ORIGIN && !(import.meta.env.DEV && /^http:\/\/localhost:419[0-9]$/.test(origin))) return null;

  const welcomePort = await new Promise<MessagePort | null>((resolve) => {
    const finish = (value: MessagePort | null) => {
      clearTimeout(timer);
      w.removeEventListener("message", welcome);
      resolve(value);
    };
    const welcome = (event: MessageEvent) => {
      if (event.source !== w.parent || event.origin !== origin || event.data?.pomeloOs !== 1 ||
          event.data.type !== "welcome" || !event.ports[0]) return;
      finish(event.ports[0]);
    };
    const timer = setTimeout(() => finish(null), AUTH_TIMEOUT_MS);
    w.addEventListener("message", welcome);
    try { w.parent.postMessage({ pomeloOs: 1, type: "hello", appId, contract: 1 }, origin); }
    catch { finish(null); }
  });
  if (!welcomePort) return null;
  const port = welcomePort;

  let nextId = 0;
  let closed = false;
  let token: OsAccessToken | undefined;
  let tokenRequest: Promise<OsAccessToken> | undefined;
  const pending = new Map<string, PendingRequest>();
  const listeners = new Map<string, Set<(event: OsEvent) => void>>();

  port.onmessage = ({ data: message }) => {
    if (message?.v !== 1) return;
    if (message.type === "event") {
      for (const listener of listeners.get(message.data?.name) ?? []) listener(message.data);
      return;
    }
    const entry = pending.get(message.id);
    if (!entry || typeof message.ok !== "boolean") return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.ok) entry.resolve(message.data);
    else entry.reject(bridgeError(message.error?.message || "Pomelo OS request failed", message.error?.code));
  };
  port.start();

  function request(type: string, data: object, wait = timeoutMs): Promise<unknown> {
    if (closed) return Promise.reject(bridgeError("Pomelo OS bridge is closed", "closed"));
    const id = String(++nextId);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(bridgeError("Pomelo OS request timed out", "timeout"));
      }, wait);
      pending.set(id, { resolve, reject, timer });
      try { port.postMessage({ v: 1, id, type, data }); }
      catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
    });
  }

  return {
    async getAccessToken(wait?: number): Promise<OsAccessToken> {
      if (closed) throw bridgeError("Pomelo OS bridge is closed", "closed");
      if (token && token.expiresAt - Date.now() > 60_000) return token;
      tokenRequest ??= request("token.get", {}, wait).then((value) => {
        const result = value as Partial<{ accessToken: string; expiresAt: number | string }> | null;
        const expiresAt = typeof result?.expiresAt === "number" ? result.expiresAt : Date.parse(result?.expiresAt ?? "");
        if (typeof result?.accessToken !== "string" || !result.accessToken || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
          throw bridgeError("Pomelo OS returned an invalid access token", "invalid_token");
        }
        token = { accessToken: result.accessToken, expiresAt };
        return token;
      }).finally(() => { tokenRequest = undefined; });
      return tokenRequest;
    },
    setWindow: (settings: WindowSettings) => request("window.set", settings),
    open: (appId: string, route?: string) => request("open", route === undefined ? { appId } : { appId, route }),
    on(name: string, listener: (event: OsEvent) => void) {
      const subscribed = listeners.get(name) ?? new Set();
      subscribed.add(listener);
      listeners.set(name, subscribed);
      return () => subscribed.delete(listener);
    },
    close() {
      if (closed) return;
      closed = true;
      token = undefined;
      listeners.clear();
      port.close();
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(bridgeError("Pomelo OS bridge is closed", "closed"));
      }
      pending.clear();
    },
  };
}

let bridge: ReturnType<typeof createOsBridge> | undefined;
export const getMemoOsBridge = () => (bridge ??= createOsBridge({ appId: POMELO_APP_ID }));

export async function readOsAccessToken(): Promise<OsAccessToken | null> {
  const deadline = Date.now() + AUTH_TIMEOUT_MS;
  try {
    const connection = await getMemoOsBridge();
    const remaining = deadline - Date.now();
    return connection && remaining > 0 ? await connection.getAccessToken(remaining) : null;
  } catch {
    return null;
  }
}
