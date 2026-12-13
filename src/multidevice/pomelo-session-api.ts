import { z } from "zod";
import { POMELO_ISSUER } from "../pomelo/config";
import { getPomeloToken } from "../pomelo/session";
import type { RecordingSessionApi, SessionPart } from "./session-api";

// PROVISIONAL: TK-1550..1553 are not live. Keep every route/method in this table.
export const POMELO_SESSION_ROUTES = {
  join: { method: "POST", path: () => "/apps/api/v1/memo/sessions/join" },
  create: { method: "POST", path: () => "/apps/api/v1/memo/sessions" },
  get: { method: "GET", path: (id: string, deviceId: string) => `/apps/api/v1/memo/sessions/${encodeURIComponent(id)}?deviceId=${encodeURIComponent(deviceId)}` },
  time: { method: "GET", path: (id: string) => `/apps/api/v1/memo/sessions/${encodeURIComponent(id)}/time` },
  listParts: { method: "GET", path: (id: string) => `/apps/api/v1/memo/sessions/${encodeURIComponent(id)}/parts` },
  end: { method: "POST", path: (id: string) => `/apps/api/v1/memo/sessions/${encodeURIComponent(id)}/end` },
  uploadUrl: { method: "POST", path: (id: string) => `/apps/api/v1/memo/sessions/${encodeURIComponent(id)}/parts/upload-url` },
  downloadUrl: { method: "GET", path: (id: string, deviceId: string, index: number) => `/apps/api/v1/memo/sessions/${encodeURIComponent(id)}/parts/${encodeURIComponent(deviceId)}/${index}/download-url` },
} as const;

export type PomeloSessionErrorCode =
  | "consent_required" | "turnstile_required" | "auth_required" | "invalid_request"
  | "forbidden" | "not_found" | "conflict" | "session_ended" | "part_too_large"
  | "unsupported_media_type" | "rate_limited" | "server_error" | "network_error"
  | "invalid_response" | "signed_url_expired";

/** Messages are safe to show: no response bodies, tokens or signed URLs are included. */
export class PomeloSessionApiError extends Error {
  constructor(
    public readonly code: PomeloSessionErrorCode,
    message: string,
    public readonly status?: number,
    public readonly outcomeUnknown = false,
  ) {
    super(message);
    this.name = "PomeloSessionApiError";
  }
}

export type PomeloSessionApiOptions = {
  fetch?: typeof fetch;
  /** Obtain a fresh challenge response per join. No widget is loaded by this adapter. */
  getTurnstileToken?: () => string | Promise<string>;
};

const nonEmpty = z.string().min(1);
const milliseconds = z.number().nonnegative();
const indexSchema = z.number().int().nonnegative();
const partSchema = z.object({
  deviceId: nonEmpty, index: indexSchema, startedAtServerMs: milliseconds,
  durationMs: milliseconds, sha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
  bytes: z.number().int().nonnegative(), mime: nonEmpty,
});
const sessionSchema = z.object({
  id: nonEmpty, title: z.string(), code: nonEmpty, state: z.enum(["open", "ended"]),
  createdAt: milliseconds, serverTime: milliseconds,
  devices: z.array(z.object({
    id: nonEmpty, name: z.string(), role: z.enum(["host", "guest"]),
    joinedAt: milliseconds, lastSeen: milliseconds, parts: indexSchema,
  })),
  parts: z.array(partSchema),
});
const guestSchema = z.object({ guestToken: nonEmpty, deviceId: nonEmpty, session: sessionSchema });
const hostSchema = z.object({ session: sessionSchema, joinUrl: z.url(), deviceId: nonEmpty });
const signedUrlSchema = z.object({ url: z.url().refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.hash;
}) });
const MAX_PART_BYTES = 30_000_000;

function httpError(status: number, mutation: boolean): PomeloSessionApiError {
  const known: Partial<Record<number, [PomeloSessionErrorCode, string]>> = {
    400: ["invalid_request", "The recording session request was refused."],
    401: ["auth_required", "Your recording session authorization expired. Sign in or join again."],
    403: ["forbidden", "You do not have permission for this recording session operation."],
    404: ["not_found", "This recording session or part is not available."],
    409: ["conflict", "The recording session or part has changed. Check its current state."],
    410: ["session_ended", "The host has ended this recording session."],
    413: ["part_too_large", "A recording part must be no larger than 30 MB."],
    415: ["unsupported_media_type", "Recording parts must use audio/webm or audio/mp4."],
    429: ["rate_limited", "Too many recording session requests. Try again later."],
  };
  const [code, message] = known[status] ?? ["server_error", "The recording session service could not complete the request."];
  return new PomeloSessionApiError(code, message, status, mutation && (status >= 500 || status === 408));
}

/** Explicit opt-in; getSessionApi() and the preview continue to use the local mock. */
export function createPomeloSessionApi(options: PomeloSessionApiOptions = {}): RecordingSessionApi {
  const fetcher = options.fetch ?? globalThis.fetch;
  // Meeting-scoped guest credentials live only in this instance, never in Pomelo auth or storage.
  const guests = new Map<string, { token: string; deviceId: string }>();

  function hostToken(sessionId?: string): string {
    if (sessionId && guests.has(sessionId))
      throw new PomeloSessionApiError("forbidden", "Only the host can perform this recording session operation.");
    const token = getPomeloToken();
    if (!token) throw new PomeloSessionApiError("auth_required", "Sign in with Pomelo to host a recording session.");
    return token;
  }

  function deviceToken(sessionId: string, deviceId?: string): string {
    const guest = guests.get(sessionId);
    if (!guest) return hostToken();
    if (deviceId && deviceId !== guest.deviceId)
      throw new PomeloSessionApiError("forbidden", "This guest can only access its own recording device.");
    return guest.token;
  }

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetcher(url, {
        ...init, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
      });
    } catch {
      throw new PomeloSessionApiError("network_error", "The recording request could not be confirmed. Keep the local audio and check the session before trying again.", undefined, init.method !== "GET");
    }
  }

  async function request(path: string, method: string, token?: string, body?: unknown): Promise<Response> {
    const response = await send(`${POMELO_ISSUER}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw httpError(response.status, method !== "GET");
    return response;
  }

  async function json<T>(response: Response, schema: z.ZodType<T>, mutation = false): Promise<T> {
    try {
      return schema.parse(await response.json());
    } catch {
      throw new PomeloSessionApiError("invalid_response", "The recording service returned an invalid response. Check the session before trying again.", response.status, mutation);
    }
  }

  // A definite signed-storage 403 can refresh the 15-minute URL once. Nothing else is retried.
  async function transfer(getUrl: () => Promise<string>, init: RequestInit): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await send(await getUrl(), init);
      if (response.status === 403) {
        if (attempt === 0) continue;
        throw new PomeloSessionApiError("signed_url_expired", "The recording part link expired or was refused. Keep the local audio and check the session.", 403);
      }
      if (!response.ok) throw httpError(response.status, init.method === "PUT");
      return response;
    }
    throw new PomeloSessionApiError("signed_url_expired", "The recording part link expired.");
  }

  return {
    kind: "pomelo",
    async create(title) {
      const route = POMELO_SESSION_ROUTES.create;
      return json(await request(route.path(), route.method, hostToken(), { title }), hostSchema, true);
    },
    async join(code, name, recordingConsent) {
      if (recordingConsent !== true)
        throw new PomeloSessionApiError("consent_required", "Recording consent is required to join.");
      let turnstileToken: string | undefined;
      try { turnstileToken = await options.getTurnstileToken?.(); }
      catch { /* Challenge failures never reach the session service. */ }
      if (!turnstileToken?.trim())
        throw new PomeloSessionApiError("turnstile_required", "Complete the recording session verification before joining.");
      const route = POMELO_SESSION_ROUTES.join;
      const result = await json(await request(route.path(), route.method, undefined, {
        code, displayName: name.trim().slice(0, 60) || "Guest", recordingConsent: true, turnstileToken,
      }), guestSchema, true);
      guests.set(result.session.id, { token: result.guestToken, deviceId: result.deviceId });
      return { session: result.session, deviceId: result.deviceId };
    },
    async get(sessionId, deviceId) {
      const route = POMELO_SESSION_ROUTES.get;
      return json(await request(route.path(sessionId, deviceId), route.method, deviceToken(sessionId, deviceId)), sessionSchema);
    },
    async time(sessionId) {
      const route = POMELO_SESSION_ROUTES.time;
      const result = await json(await request(route.path(sessionId), route.method, deviceToken(sessionId)), z.object({ serverTime: milliseconds }));
      return result.serverTime;
    },
    async uploadPart(sessionId, part) {
      const { blob, ...metadata } = part;
      const meta: SessionPart = { ...metadata, bytes: blob.size };
      if (blob.size > MAX_PART_BYTES) throw httpError(413, false);
      const mime = part.mime.split(";")[0].trim().toLowerCase();
      if (!["audio/webm", "audio/mp4"].includes(mime)) throw httpError(415, false);
      if (!partSchema.safeParse(meta).success || (blob.type && blob.type.split(";")[0].trim().toLowerCase() !== mime))
        throw new PomeloSessionApiError("invalid_request", "The recording part metadata is invalid.");
      const getUrl = async () => {
        const route = POMELO_SESSION_ROUTES.uploadUrl;
        return (await json(await request(route.path(sessionId), route.method, deviceToken(sessionId, part.deviceId), meta), signedUrlSchema, true)).url;
      };
      await transfer(getUrl, { method: "PUT", headers: { "Content-Type": part.mime }, body: blob });
    },
    async listParts(sessionId) {
      const route = POMELO_SESSION_ROUTES.listParts;
      return json(await request(route.path(sessionId), route.method, hostToken(sessionId)), z.array(partSchema));
    },
    async downloadPart(sessionId, deviceId, index) {
      if (!indexSchema.safeParse(index).success)
        throw new PomeloSessionApiError("invalid_request", "The recording part index is invalid.");
      const getUrl = async () => {
        const route = POMELO_SESSION_ROUTES.downloadUrl;
        return (await json(await request(route.path(sessionId, deviceId, index), route.method, hostToken(sessionId)), signedUrlSchema)).url;
      };
      const response = await transfer(getUrl, { method: "GET" });
      try { return await response.blob(); }
      catch { throw new PomeloSessionApiError("network_error", "The recording part download was interrupted."); }
    },
    async end(sessionId) {
      const route = POMELO_SESSION_ROUTES.end;
      await request(route.path(sessionId), route.method, hostToken(sessionId));
    },
  };
}
