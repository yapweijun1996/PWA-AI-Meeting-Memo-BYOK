// In-app meeting recorder (P1, single device).
// Every second of audio is written to IndexedDB as it arrives, so a crash, reload or power loss loses at most
// about a second. The recorder runs one MediaRecorder over a Web Audio mix, so sources can be re-attached
// (a microphone that iOS interrupted, a meeting tab on desktop) without splitting the file.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export type RecordingSource = "mic" | "tab";
export type RecordingEvent = { at: number; kind: "paused" | "resumed" | "hidden" | "visible" | "mic-lost" | "mic-restored" | "tab-ended" };

export type RecordingSession = {
  id: string;
  title: string;
  startedAt: number;
  mimeType: string;
  status: "recording" | "stopped";
  sources: RecordingSource[];
  lastWriteAt: number;
  bytes: number;
  chunks: number;
  activeMs: number;
  marks: number[];
  events: RecordingEvent[];
};

type Chunk = { sessionId: string; seq: number; data: Blob };

interface RecorderDb extends DBSchema {
  sessions: { key: string; value: RecordingSession };
  chunks: { key: [string, number]; value: Chunk; indexes: { bySession: string } };
}

// A database of its own keeps this feature's schema independent of the meeting store's migrations.
const DB_NAME = "meeting-memo-recorder";
let dbPromise: Promise<IDBPDatabase<RecorderDb>> | undefined;
function db() {
  dbPromise ??= openDB<RecorderDb>(DB_NAME, 1, {
    upgrade(database) {
      database.createObjectStore("sessions", { keyPath: "id" });
      const chunks = database.createObjectStore("chunks", { keyPath: ["sessionId", "seq"] });
      chunks.createIndex("bySession", "sessionId");
    },
  });
  return dbPromise;
}

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm"];
// Speech at 24 kbps keeps a WebM recording under the 24 MB single-request size for about two hours.
const AUDIO_BITS_PER_SECOND = 24_000;
const TIMESLICE_MS = 1000;
/** A session with no write for this long is not being recorded by any open tab. */
const STALE_AFTER_MS = 5000;

export function recorderSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

export function tabCaptureSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
}

export function pickMimeType(isSupported: (type: string) => boolean = (type) => MediaRecorder.isTypeSupported(type)): string {
  return MIME_CANDIDATES.find((type) => {
    try {
      return isSupported(type);
    } catch {
      return false;
    }
  }) ?? "";
}

export function extensionFor(mimeType: string): "webm" | "m4a" {
  return mimeType.toLowerCase().includes("mp4") ? "m4a" : "webm";
}

export function recordingFileName(startedAt: number, mimeType: string): string {
  const d = new Date(startedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `recording-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.${extensionFor(mimeType)}`;
}


function readVint(bytes: Uint8Array, offset: number): { length: number; value: number } | null {
  const first = bytes[offset];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || offset + length > bytes.length) return null;
  let value = first & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + bytes[offset + i]!;
  return { length, value };
}

/**
 * Chrome's MediaRecorder writes WebM without a Duration, so players report an infinite length and cannot seek.
 * Insert one into the Segment Info element. Only the header bytes change; clusters are copied as they are.
 */
export function withWebmDuration(header: Uint8Array, durationMs: number): Uint8Array | null {
  const SEGMENT = [0x18, 0x53, 0x80, 0x67];
  const INFO = [0x15, 0x49, 0xa9, 0x66];
  const find = (id: number[], from: number) => {
    for (let i = from; i + id.length <= header.length; i++) if (id.every((b, k) => header[i + k] === b)) return i;
    return -1;
  };
  const segment = find(SEGMENT, 0);
  if (segment < 0) return null;
  const segmentSize = readVint(header, segment + 4);
  if (!segmentSize) return null;
  const info = find(INFO, segment + 4 + segmentSize.length);
  if (info < 0) return null;
  const infoSize = readVint(header, info + 4);
  if (!infoSize) return null;
  const bodyStart = info + 4 + infoSize.length;
  const bodyEnd = bodyStart + infoSize.value;
  if (bodyEnd > header.length) return null;
  for (let i = bodyStart; i + 1 < bodyEnd; i++) if (header[i] === 0x44 && header[i + 1] === 0x89) return null;
  const duration = new Uint8Array(11);
  duration.set([0x44, 0x89, 0x88]);
  new DataView(duration.buffer).setFloat64(3, durationMs);
  const newSize = infoSize.value + duration.length;
  const sizeBytes = new Uint8Array(8);
  sizeBytes[0] = 0x01;
  for (let i = 7, v = newSize; i >= 1; i--, v = Math.floor(v / 256)) sizeBytes[i] = v % 256;
  const out = new Uint8Array(header.length - infoSize.length + sizeBytes.length + duration.length);
  let at = 0;
  const put = (part: Uint8Array) => {
    out.set(part, at);
    at += part.length;
  };
  put(header.subarray(0, info + 4));
  put(sizeBytes);
  put(header.subarray(bodyStart, bodyEnd));
  put(duration);
  put(header.subarray(bodyEnd));
  return out;
}

/** Sessions left in the "recording" state by a tab that is no longer writing: crash, reload or a killed app. */
export async function findUnfinishedRecordings(now = Date.now()): Promise<RecordingSession[]> {
  const all = await (await db()).getAll("sessions");
  return all.filter((s) => s.status === "recording" && now - s.lastWriteAt > STALE_AFTER_MS && s.chunks > 0)
    .sort((a, b) => b.startedAt - a.startedAt);
}

export async function assembleRecording(sessionId: string): Promise<File> {
  const database = await db();
  const session = await database.get("sessions", sessionId);
  if (!session) throw new Error("This recording is no longer on this device.");
  const chunks = (await database.getAllFromIndex("chunks", "bySession", sessionId)).sort((a, b) => a.seq - b.seq);
  if (!chunks.length) throw new Error("This recording has no saved audio.");
  const type = session.mimeType.split(";")[0] || "audio/webm";
  const parts: Blob[] = chunks.map((c) => c.data);
  if (extensionFor(type) === "webm" && session.activeMs > 0) {
    // Assumes the default 1 ms TimecodeScale that browsers write; the header sits in the first chunk.
    const first = new Uint8Array(await parts[0]!.arrayBuffer());
    const fixed = withWebmDuration(first, Math.round(session.activeMs));
    if (fixed) parts[0] = new Blob([fixed as BlobPart], { type });
  }
  return new File(parts, recordingFileName(session.startedAt, session.mimeType), {
    type,
    lastModified: session.lastWriteAt,
  });
}

export async function deleteRecording(sessionId: string): Promise<void> {
  const database = await db();
  const tx = database.transaction(["sessions", "chunks"], "readwrite");
  const keys = await tx.objectStore("chunks").index("bySession").getAllKeys(sessionId);
  await Promise.all([...keys.map((k) => tx.objectStore("chunks").delete(k)), tx.objectStore("sessions").delete(sessionId), tx.done]);
}

export type RecorderStatus = {
  state: "recording" | "paused" | "stopped";
  activeMs: number;
  bytes: number;
  chunks: number;
  level: number;
  wakeLock: "on" | "off" | "unsupported";
  micLive: boolean;
  tabLive: boolean | null;
  events: RecordingEvent[];
  marks: number[];
  writeError: string;
};

type WakeLockLike = { release: () => Promise<void>; addEventListener?: (type: "release", cb: () => void) => void };

export class MeetingRecorder {
  private session!: RecordingSession;
  private recorder!: MediaRecorder;
  private context: AudioContext | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  private tabStream: MediaStream | null = null;
  private seq = 0;
  private writes: Promise<void> = Promise.resolve();
  private activeSince: number | null = null;
  /** Recorded time banked before the current unpaused stretch. */
  private bankedMs = 0;
  private wake: WakeLockLike | null = null;
  private wakeState: RecorderStatus["wakeLock"] = "off";
  private writeError = "";
  private stopped = false;
  private readonly onVisibility = () => void this.handleVisibility();
  private readonly levelBuffer = new Uint8Array(512);

  private constructor(private readonly onChange: () => void) {}

  static async start(options: { title: string; includeTab: boolean; onChange: () => void }): Promise<MeetingRecorder> {
    const r = new MeetingRecorder(options.onChange);
    await r.begin(options.title, options.includeTab);
    return r;
  }

  get id() {
    return this.session.id;
  }

  private async begin(title: string, includeTab: boolean) {
    // Ask for the meeting tab first: the share picker must open from the user's click.
    if (includeTab) {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (!stream.getAudioTracks().length) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error("No tab audio was shared. Choose the meeting tab and turn on \"Share tab audio\".");
      }
      this.tabStream = stream;
    }
    try {
      this.micStream = await this.openMic();
    } catch (error) {
      this.tabStream?.getTracks().forEach((t) => t.stop());
      throw error;
    }
    const mimeType = pickMimeType();
    let recordStream: MediaStream = this.micStream;
    try {
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(destination);
      this.context = context;
      this.destination = destination;
      this.analyser = analyser;
      this.connectMic(this.micStream);
      if (this.tabStream) context.createMediaStreamSource(this.tabStream).connect(analyser);
      await context.resume().catch(() => undefined);
      context.addEventListener("statechange", this.onVisibility);
      recordStream = destination.stream;
    } catch {
      // Without Web Audio the microphone is recorded directly; tab audio then cannot be mixed in.
      if (this.tabStream) {
        this.tabStream.getTracks().forEach((t) => t.stop());
        this.micStream.getTracks().forEach((t) => t.stop());
        throw new Error("This browser cannot mix tab audio with the microphone.");
      }
      this.context = null;
    }
    this.tabStream?.getAudioTracks()[0]?.addEventListener("ended", () => this.log("tab-ended"));
    this.tabStream?.getVideoTracks()[0]?.addEventListener("ended", () => this.log("tab-ended"));
    const now = Date.now();
    this.session = {
      id: crypto.randomUUID(),
      title,
      startedAt: now,
      mimeType: mimeType || "audio/webm",
      status: "recording",
      sources: this.tabStream ? ["mic", "tab"] : ["mic"],
      lastWriteAt: now,
      bytes: 0,
      chunks: 0,
      activeMs: 0,
      marks: [],
      events: [],
    };
    await (await db()).put("sessions", this.session);
    this.recorder = new MediaRecorder(recordStream, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    });
    if (this.recorder.mimeType) this.session.mimeType = this.recorder.mimeType;
    this.recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) this.persist(event.data);
    });
    this.recorder.start(TIMESLICE_MS);
    this.activeSince = performance.now();
    document.addEventListener("visibilitychange", this.onVisibility);
    await this.acquireWakeLock();
    this.onChange();
  }

  private async openMic() {
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
  }

  private connectMic(stream: MediaStream) {
    const track = stream.getAudioTracks()[0];
    track?.addEventListener("ended", () => {
      this.log("mic-lost");
      void this.restoreMic();
    });
    if (!this.context || !this.analyser) return;
    this.micNode?.disconnect();
    this.micNode = this.context.createMediaStreamSource(stream);
    this.micNode.connect(this.analyser);
  }

  /** iOS ends the microphone when the app is backgrounded; re-open it once the page is visible again. */
  private async restoreMic() {
    if (this.stopped || !this.context || document.visibilityState !== "visible") return;
    if (this.micStream?.getAudioTracks().some((t) => t.readyState === "live")) return;
    try {
      this.micStream = await this.openMic();
      this.connectMic(this.micStream);
      this.log("mic-restored");
    } catch {
      this.onChange();
    }
  }

  private async handleVisibility() {
    if (this.stopped) return;
    if (document.visibilityState === "hidden") {
      this.log("hidden");
      return;
    }
    this.log("visible");
    if (this.context && this.context.state !== "running" && this.context.state !== "closed")
      await this.context.resume().catch(() => undefined);
    await this.restoreMic();
    if (!this.wake) await this.acquireWakeLock();
  }

  private async acquireWakeLock() {
    const api = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockLike> } }).wakeLock;
    if (!api) {
      this.wakeState = "unsupported";
      return;
    }
    try {
      this.wake = await api.request("screen");
      this.wakeState = "on";
      this.wake.addEventListener?.("release", () => {
        this.wake = null;
        this.wakeState = "off";
        this.onChange();
      });
    } catch {
      this.wakeState = "off";
    }
    this.onChange();
  }

  private persist(data: Blob) {
    const seq = this.seq++;
    this.session.bytes += data.size;
    this.session.chunks = this.seq;
    this.session.lastWriteAt = Date.now();
    const snapshot = { ...this.session, activeMs: this.activeMs(), marks: [...this.session.marks], events: [...this.session.events] };
    this.writes = this.writes.then(async () => {
      try {
        const tx = (await db()).transaction(["sessions", "chunks"], "readwrite");
        await Promise.all([
          tx.objectStore("chunks").put({ sessionId: snapshot.id, seq, data }),
          tx.objectStore("sessions").put(snapshot),
          tx.done,
        ]);
        this.writeError = "";
      } catch (error) {
        this.writeError = error instanceof Error ? error.message : "Could not save audio on this device.";
      }
      this.onChange();
    });
  }

  private log(kind: RecordingEvent["kind"]) {
    this.session.events.push({ at: this.activeMs(), kind });
    this.onChange();
  }

  private activeMs() {
    return this.bankedMs + (this.activeSince === null ? 0 : performance.now() - this.activeSince);
  }

  pause() {
    if (this.recorder.state !== "recording") return;
    this.recorder.requestData();
    this.recorder.pause();
    this.bankedMs = this.activeMs();
    this.activeSince = null;
    this.log("paused");
  }

  resume() {
    if (this.recorder.state !== "paused") return;
    this.recorder.resume();
    this.activeSince = performance.now();
    this.log("resumed");
  }

  mark() {
    this.session.marks.push(Math.round(this.activeMs()));
    this.onChange();
  }

  status(): RecorderStatus {
    let level = 0;
    if (this.analyser && this.recorder.state === "recording") {
      this.analyser.getByteTimeDomainData(this.levelBuffer);
      let sum = 0;
      for (const v of this.levelBuffer) sum += ((v - 128) / 128) ** 2;
      level = Math.min(1, Math.sqrt(sum / this.levelBuffer.length) * 4);
    }
    return {
      state: this.stopped ? "stopped" : this.recorder.state === "paused" ? "paused" : "recording",
      activeMs: this.activeMs(),
      bytes: this.session.bytes,
      chunks: this.session.chunks,
      level,
      wakeLock: this.wakeState,
      micLive: !!this.micStream?.getAudioTracks().some((t) => t.readyState === "live" && !t.muted),
      tabLive: this.tabStream ? this.tabStream.getAudioTracks().some((t) => t.readyState === "live") : null,
      events: this.session.events,
      marks: this.session.marks,
      writeError: this.writeError,
    };
  }

  /** Stops recording, waits for every chunk to reach IndexedDB and returns the session for saving. */
  async stop(): Promise<RecordingSession> {
    if (!this.stopped) {
      this.stopped = true;
      const done = new Promise<void>((resolve) => this.recorder.addEventListener("stop", () => resolve(), { once: true }));
      if (this.recorder.state !== "inactive") this.recorder.stop();
      else this.recorder.dispatchEvent(new Event("stop"));
      await done;
      this.bankedMs = this.activeMs();
      this.session.activeMs = this.bankedMs;
      this.activeSince = null;
      await this.writes;
      this.session.status = "stopped";
      await (await db()).put("sessions", { ...this.session });
      this.release();
    }
    return { ...this.session };
  }

  private release() {
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.tabStream?.getTracks().forEach((t) => t.stop());
    void this.context?.close().catch(() => undefined);
    void this.wake?.release().catch(() => undefined);
    this.wake = null;
  }
}
