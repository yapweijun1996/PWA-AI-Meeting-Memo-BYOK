import { openDB } from "idb";

// Multi-device recording sessions: one host and any number of guest phones record the same meeting.
// The shape follows Pomelo tickets TK-1547 (session + join API) and TK-1546 (temporary upload relay).
// Until those ship, a local mock stands in; it keeps sessions in this browser (shared between tabs) and
// stores no audio, so the screens can be built and tried without a server.

export type SessionDevice = { id: string; name: string; role: "host" | "guest"; joinedAt: number; lastSeen: number; parts: number };
export type SessionPart = { deviceId: string; index: number; startedAtServerMs: number; durationMs: number; sha256: string; bytes: number; mime: string };
export type RecordingSessionInfo = {
  id: string;
  title: string;
  code: string;
  state: "open" | "ended";
  createdAt: number;
  devices: SessionDevice[];
  parts: SessionPart[];
  serverTime: number;
};
export type HostSession = { session: RecordingSessionInfo; joinUrl: string; deviceId: string };
export type GuestSession = { session: RecordingSessionInfo; deviceId: string };

export interface RecordingSessionApi {
  readonly kind: "mock" | "pomelo";
  create(title: string): Promise<HostSession>;
  join(code: string, name: string, recordingConsent: true): Promise<GuestSession>;
  get(sessionId: string, deviceId: string): Promise<RecordingSessionInfo>;
  /** Server clock in ms; the caller measures the round trip itself. */
  time(sessionId: string): Promise<number>;
  /** Declares a finished part and uploads it. */
  uploadPart(sessionId: string, part: Omit<SessionPart, "bytes"> & { blob: Blob }): Promise<void>;
  /** Every declared part of the session (host only on the real service). */
  listParts(sessionId: string): Promise<SessionPart[]>;
  /** The audio of one part, through a short-lived download link on the real service. */
  downloadPart(sessionId: string, deviceId: string, index: number): Promise<Blob>;
  end(sessionId: string): Promise<void>;
}

/** The screens are a preview until the Pomelo endpoints exist: open the app with ?preview=multidevice. */
export function multiDevicePreview(search = typeof location === "undefined" ? "" : location.search): boolean {
  return new URLSearchParams(search).get("preview") === "multidevice";
}

export function joinUrlFor(code: string, origin = location.origin + location.pathname): string {
  return `${origin}?preview=multidevice#/join/${code}`;
}

// The mock keeps part audio in IndexedDB so the host tab can read what a guest tab uploaded (same browser only).
const MOCK_DB = "meeting-memo-mock-relay";
function mockBlobs() {
  return openDB<{ parts: { key: string; value: ArrayBuffer } }>(MOCK_DB, 1, { upgrade: (d) => void d.createObjectStore("parts") });
}
const partKey = (sessionId: string, deviceId: string, index: number) => `${sessionId}/${deviceId}/${index}`;

const STORE_KEY = "meeting-memo:mock-recording-sessions-v1";
type Store = Record<string, RecordingSessionInfo>;

function read(): Store {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as Store;
  } catch {
    return {};
  }
}
function write(store: Store) {
  localStorage.setItem(STORE_KEY, JSON.stringify(store));
}
function update(sessionId: string, change: (session: RecordingSessionInfo) => void): RecordingSessionInfo {
  const store = read();
  const session = store[sessionId];
  if (!session) throw new Error("This recording session no longer exists.");
  change(session);
  write(store);
  return { ...session, serverTime: Date.now() };
}
function newCode(store: Store): string {
  const used = new Set(Object.values(store).filter((s) => s.state === "open").map((s) => s.code));
  for (;;) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
    if (!used.has(code)) return code;
  }
}

export const mockSessionApi: RecordingSessionApi = {
  kind: "mock",
  async create(title) {
    const store = read();
    const now = Date.now();
    const deviceId = crypto.randomUUID();
    const session: RecordingSessionInfo = {
      id: crypto.randomUUID(),
      title,
      code: newCode(store),
      state: "open",
      createdAt: now,
      devices: [{ id: deviceId, name: "Host", role: "host", joinedAt: now, lastSeen: now, parts: 0 }],
      parts: [],
      serverTime: now,
    };
    store[session.id] = session;
    write(store);
    return { session, joinUrl: joinUrlFor(session.code), deviceId };
  },
  async join(code, name, recordingConsent) {
    if (recordingConsent !== true) throw new Error("Recording consent is required to join.");
    const found = Object.values(read()).find((s) => s.code === code && s.state === "open");
    if (!found) throw new Error("No open recording uses this code. Check the code with the host.");
    const deviceId = crypto.randomUUID();
    const now = Date.now();
    const session = update(found.id, (s) => {
      s.devices.push({ id: deviceId, name: name.trim().slice(0, 60) || "Guest", role: "guest", joinedAt: now, lastSeen: now, parts: 0 });
    });
    return { session, deviceId };
  },
  async get(sessionId, deviceId) {
    return update(sessionId, (s) => {
      const device = s.devices.find((d) => d.id === deviceId);
      if (device) device.lastSeen = Date.now();
    });
  },
  async time() {
    return Date.now();
  },
  async uploadPart(sessionId, part) {
    let pendingBlob: Blob | undefined;
    update(sessionId, (s) => {
      if (s.state !== "open") throw new Error("The host has ended this recording.");
      if (s.parts.some((p) => p.deviceId === part.deviceId && p.index === part.index)) return;
      const { blob, ...meta } = part;
      s.parts.push({ ...meta, bytes: blob.size });
      pendingBlob = blob;
      const device = s.devices.find((d) => d.id === part.deviceId);
      if (device) {
        device.parts += 1;
        device.lastSeen = Date.now();
      }
    });
    if (pendingBlob) await (await mockBlobs()).put("parts", await pendingBlob.arrayBuffer(), partKey(sessionId, part.deviceId, part.index));
  },
  async listParts(sessionId) {
    const session = read()[sessionId];
    if (!session) throw new Error("This recording session no longer exists.");
    return [...session.parts].sort((a, b) => a.startedAtServerMs - b.startedAtServerMs);
  },
  async downloadPart(sessionId, deviceId, index) {
    const part = read()[sessionId]?.parts.find((p) => p.deviceId === deviceId && p.index === index);
    const bytes = part && (await (await mockBlobs()).get("parts", partKey(sessionId, deviceId, index)));
    if (!part || !bytes) throw new Error("This part is not available.");
    return new Blob([bytes], { type: part.mime });
  },
  async end(sessionId) {
    update(sessionId, (s) => {
      s.state = "ended";
    });
  },
};

export function getSessionApi(): RecordingSessionApi {
  return mockSessionApi;
}

/**
 * Offset to add to this device's clock to get server time, from the fastest of a few pings
 * (half the round trip is assumed to be the one-way delay).
 */
export async function measureClockOffset(api: RecordingSessionApi, sessionId: string, samples = 5): Promise<{ offsetMs: number; roundTripMs: number }> {
  let best: { offsetMs: number; roundTripMs: number } | undefined;
  for (let i = 0; i < samples; i += 1) {
    const sent = Date.now();
    const server = await api.time(sessionId);
    const received = Date.now();
    const roundTripMs = received - sent;
    const offsetMs = server - (sent + roundTripMs / 2);
    if (!best || roundTripMs < best.roundTripMs) best = { offsetMs, roundTripMs };
  }
  return best!;
}
