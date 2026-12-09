// In-app meeting recorder (single device).
// Every second of audio is written to IndexedDB as it arrives, so a crash, reload or power loss loses at most
// about a second. The recorder runs one MediaRecorder over a Web Audio mix, so sources can be re-attached
// (a microphone that iOS interrupted, a meeting tab on desktop) without splitting the file. Long recordings are
// rotated into self-contained parts so every part fits one transcription request.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { ACTIVITY_STEP_SECONDS, quantizeRms } from "../domain/source-activity";

export type RecordingSource = "mic" | "tab";
export type RecordingEvent = { at: number; kind: "paused" | "resumed" | "hidden" | "visible" | "mic-lost" | "mic-restored" | "tab-ended" | "continued" };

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
  /** Per-input loudness while recording microphone plus meeting tab (see domain/source-activity). */
  activity?: { stepSeconds: number; mic: number[]; tab: number[] };
  /** Self-contained files of one recording. Sessions from before parts existed have none: one part. */
  parts?: RecordingPart[];
};

/** Start and length on the recording's own (pause-free) timeline. A part still recording has no durationMs. */
export type RecordingPart = { index: number; startMs: number; durationMs?: number };

/**
 * Audio is stored as bytes: WebKit refuses Blobs in IndexedDB in some contexts (Private Browsing, some embedded
 * views). Chunks written by earlier versions may still be Blobs.
 */
type Chunk = { sessionId: string; seq: number; data: ArrayBuffer | Blob; part?: number };

/**
 * A transcription request sent while recording, for one finished part. It is matched to the saved meeting by the
 * part file's SHA-256, never by position, so a result is only ever used for the exact bytes it was paid for.
 */
export type PartSpeechRecord = {
  sessionId: string;
  part: number;
  sha256: string;
  durationSeconds: number;
  provider: "openai" | "openrouter";
  model: string;
  /** "submitted" left behind by a closed tab means the outcome is unknown; it is never sent again automatically. */
  state: "submitted" | "completed" | "outcome_unknown" | "failed" | "failed_before_send";
  billing: "not_submitted" | "possibly_charged" | "provider_reported";
  speech?: unknown;
  requestId: string | null;
  usage: { inputTokens: number | null; outputTokens: number | null; seconds: number | null } | null;
  reportedCostUsd: number | null;
  estimateUsd: number | null;
  message: string;
  createdAt: string;
  updatedAt: string;
};

interface RecorderDb extends DBSchema {
  sessions: { key: string; value: RecordingSession };
  chunks: { key: [string, number]; value: Chunk; indexes: { bySession: string } };
  partSpeech: { key: [string, number]; value: PartSpeechRecord; indexes: { bySession: string } };
}

// A database of its own keeps this feature's schema independent of the meeting store's migrations.
const DB_NAME = "meeting-memo-recorder";
let dbPromise: Promise<IDBPDatabase<RecorderDb>> | undefined;
function db() {
  dbPromise ??= openDB<RecorderDb>(DB_NAME, 2, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore("sessions", { keyPath: "id" });
        const chunks = database.createObjectStore("chunks", { keyPath: ["sessionId", "seq"] });
        chunks.createIndex("bySession", "sessionId");
      }
      if (oldVersion < 2) {
        const speech = database.createObjectStore("partSpeech", { keyPath: ["sessionId", "part"] });
        speech.createIndex("bySession", "sessionId");
      }
    },
  });
  return dbPromise;
}

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm"];
// Speech at 24 kbps keeps a WebM recording under the 24 MB single-request size for about two hours.
const AUDIO_BITS_PER_SECOND = 24_000;
const TIMESLICE_MS = 1000;
/** Part length: 30 min of 24 kbps WebM is about 5.4 MB; MP4 (Safari) may ignore the bitrate, so its parts are shorter. */
export function partLengthMs(mimeType: string): number {
  return extensionFor(mimeType) === "webm" ? 30 * 60_000 : 15 * 60_000;
}
/** Silence this long while recording is worth telling the person about. */
export const SILENCE_WARNING_MS = 20_000;
/** Shorter parts while transcribing during recording: text for each part arrives a few minutes after it ends. */
export const LIVE_PART_MS = 5 * 60_000;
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

export type AssembledPart = { index: number; blob: Blob; startSeconds: number; durationSeconds: number };
export type AssembledRecording = { session: RecordingSession; type: string; parts: AssembledPart[] };

/** Every part of a recording as a playable file, in order, with its place on the recording's timeline. */
export async function assembleRecordingParts(sessionId: string): Promise<AssembledRecording> {
  const database = await db();
  const session = await database.get("sessions", sessionId);
  if (!session) throw new Error("This recording is no longer on this device.");
  const chunks = (await database.getAllFromIndex("chunks", "bySession", sessionId)).sort((a, b) => a.seq - b.seq);
  if (!chunks.length) throw new Error("This recording has no saved audio.");
  const type = session.mimeType.split(";")[0] || "audio/webm";
  const declared = session.parts?.length ? session.parts : [{ index: 0, startMs: 0 }];
  const parts: AssembledPart[] = [];
  for (const part of declared) {
    const assembled = await assemblePart(session, type, part, chunks);
    if (assembled) parts.push({ index: parts.length, ...assembled });
  }
  if (!parts.length) throw new Error("This recording has no saved audio.");
  return { session, type, parts };
}

/** One part as a file. Final saving and transcription during recording use this same code, so the bytes match. */
async function assemblePart(session: RecordingSession, type: string, part: RecordingPart, chunks: Chunk[]) {
  const data = chunks.filter((c) => (c.part ?? 0) === part.index).map((c) => c.data);
  if (!data.length) return undefined;
  const durationMs = part.durationMs ?? Math.max(0, session.activeMs - part.startMs);
  if (extensionFor(type) === "webm" && durationMs > 0) {
    // Assumes the default 1 ms TimecodeScale that browsers write; the header sits in the part's first chunk.
    const first = data[0]!;
    const fixed = withWebmDuration(new Uint8Array(first instanceof Blob ? await first.arrayBuffer() : first), Math.round(durationMs));
    if (fixed) data[0] = new Blob([fixed as BlobPart], { type });
  }
  return { blob: new Blob(data, { type }), startSeconds: part.startMs / 1000, durationSeconds: durationMs / 1000 };
}

/** A part that has finished recording (it has a duration), as the same file the saved meeting will hold. */
export async function assembleFinishedPart(sessionId: string, index: number) {
  const database = await db();
  const session = await database.get("sessions", sessionId);
  const part = session?.parts?.find((p) => p.index === index);
  if (!session || !part || part.durationMs === undefined) return undefined;
  const chunks = (await database.getAllFromIndex("chunks", "bySession", sessionId)).sort((a, b) => a.seq - b.seq);
  const type = session.mimeType.split(";")[0] || "audio/webm";
  const assembled = await assemblePart(session, type, part, chunks);
  return assembled && { ...assembled, type, extension: extensionFor(type) };
}

export async function putPartSpeech(record: PartSpeechRecord): Promise<void> {
  await (await db()).put("partSpeech", record);
}

export async function listPartSpeech(sessionId: string): Promise<PartSpeechRecord[]> {
  return (await (await db()).getAllFromIndex("partSpeech", "bySession", sessionId)).sort((a, b) => a.part - b.part);
}

/** A one-part recording as a single file. */
export async function assembleRecording(sessionId: string): Promise<File> {
  const { session, type, parts } = await assembleRecordingParts(sessionId);
  if (parts.length !== 1) throw new Error("This recording has several parts.");
  return new File([parts[0]!.blob], recordingFileName(session.startedAt, session.mimeType), {
    type,
    lastModified: session.lastWriteAt,
  });
}

export async function deleteRecording(sessionId: string): Promise<void> {
  const database = await db();
  const tx = database.transaction(["sessions", "chunks", "partSpeech"], "readwrite");
  const keys = await tx.objectStore("chunks").index("bySession").getAllKeys(sessionId);
  const speech = await tx.objectStore("partSpeech").index("bySession").getAllKeys(sessionId);
  await Promise.all([
    ...keys.map((k) => tx.objectStore("chunks").delete(k)),
    ...speech.map((k) => tx.objectStore("partSpeech").delete(k)),
    tx.objectStore("sessions").delete(sessionId),
    tx.done,
  ]);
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
  /** Recorded time since the input last carried sound; a long stretch usually means the microphone was taken away. */
  silentMs: number;
};

type WakeLockLike = { release: () => Promise<void>; addEventListener?: (type: "release", cb: () => void) => void };

/** True once the context runs; a context that cannot start in time is not used (it would record silence). */
async function startsWithin(context: AudioContext, ms: number): Promise<boolean> {
  if (context.state === "running") return true;
  await Promise.race([context.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, ms))]);
  return (context.state as string) === "running";
}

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
  private stream!: MediaStream;
  private mimeChoice = "";
  private part = 0;
  private rotating: Promise<void> | null = null;
  private rotationTimer: ReturnType<typeof setInterval> | null = null;
  private activityTimer: ReturnType<typeof setInterval> | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private tabAnalyser: AnalyserNode | null = null;
  private readonly sourceBuffer = new Uint8Array(2048);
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
  /** Recorded time (activeMs) when the mix last carried more than silence. */
  private lastSoundAt = 0;

  private constructor(
    private readonly onChange: () => void,
    private readonly partMs?: number,
    private readonly onPartFinished?: (index: number) => void,
  ) {}

  /** onPartFinished runs once a rotated part's last chunk and final length are stored. */
  static async start(options: {
    title: string;
    includeTab: boolean;
    onChange: () => void;
    partMs?: number;
    onPartFinished?: (index: number) => void;
  }): Promise<MeetingRecorder> {
    const r = new MeetingRecorder(options.onChange, options.partMs, options.onPartFinished);
    await r.begin(options.title, options.includeTab);
    return r;
  }

  /**
   * Continue a recording that a closed tab or killed app left behind: the same session gets a new part that starts
   * where the saved audio ends, so saving later gives one recording.
   */
  static async continue(
    session: RecordingSession,
    options: { includeTab: boolean; onChange: () => void; partMs?: number; onPartFinished?: (index: number) => void },
  ): Promise<MeetingRecorder> {
    const r = new MeetingRecorder(options.onChange, options.partMs, options.onPartFinished);
    await r.begin(session.title, options.includeTab, session);
    return r;
  }

  get id() {
    return this.session.id;
  }

  private async begin(title: string, includeTab: boolean, previous?: RecordingSession) {
    // Safari only lets an AudioContext start inside the person's tap. After the permission prompt the tap is used up
    // and resume() would wait forever, so the context is created and started before anything is awaited.
    let early: AudioContext | null = null;
    try {
      early = new AudioContext();
      void early.resume().catch(() => undefined);
    } catch {
      early = null;
    }
    // Ask for the meeting tab first: the share picker must open from the user's click.
    if (includeTab) {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).catch((error: unknown) => {
        void early?.close().catch(() => undefined);
        throw error;
      });
      if (!stream.getAudioTracks().length) {
        void early?.close().catch(() => undefined);
        stream.getTracks().forEach((t) => t.stop());
        throw new Error("No tab audio was shared. Choose the meeting tab and turn on \"Share tab audio\".");
      }
      this.tabStream = stream;
    }
    try {
      this.micStream = await this.openMic();
    } catch (error) {
      this.tabStream?.getTracks().forEach((t) => t.stop());
      void early?.close().catch(() => undefined);
      throw error;
    }
    const mimeType = pickMimeType();
    let recordStream: MediaStream = this.micStream;
    try {
      if (!early) throw new Error("Web Audio is unavailable.");
      const context = early;
      if (!(await startsWithin(context, 2000))) throw new Error("Audio processing did not start.");
      const destination = context.createMediaStreamDestination();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(destination);
      this.context = context;
      this.destination = destination;
      this.analyser = analyser;
      this.connectMic(this.micStream);
      if (this.tabStream) {
        const tabNode = context.createMediaStreamSource(this.tabStream);
        tabNode.connect(analyser);
        // Separate meters for each input give "which side was speaking" evidence without a second file.
        this.tabAnalyser = context.createAnalyser();
        this.tabAnalyser.fftSize = 2048;
        tabNode.connect(this.tabAnalyser);
        this.micAnalyser = context.createAnalyser();
        this.micAnalyser.fftSize = 2048;
        this.micNode?.connect(this.micAnalyser);
      }
      context.addEventListener("statechange", this.onVisibility);
      recordStream = destination.stream;
    } catch {
      // Without Web Audio the microphone is recorded directly; tab audio then cannot be mixed in.
      if (this.tabStream) {
        this.tabStream.getTracks().forEach((t) => t.stop());
        this.micStream.getTracks().forEach((t) => t.stop());
        throw new Error("This browser cannot mix tab audio with the microphone.");
      }
      void early?.close().catch(() => undefined);
      this.context = null;
      this.analyser = null;
      this.micNode = null;
      this.connectMic(this.micStream);
    }
    this.tabStream?.getAudioTracks()[0]?.addEventListener("ended", () => this.log("tab-ended"));
    this.tabStream?.getVideoTracks()[0]?.addEventListener("ended", () => this.log("tab-ended"));
    const now = Date.now();
    if (previous) {
      await this.adopt(previous, recordStream, mimeType);
      return;
    }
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
      parts: [{ index: 0, startMs: 0 }],
      ...(this.tabAnalyser ? { activity: { stepSeconds: ACTIVITY_STEP_SECONDS, mic: [], tab: [] } } : {}),
    };
    await (await db()).put("sessions", this.session);
    this.stream = recordStream;
    this.mimeChoice = mimeType;
    this.recorder = this.startPart(0);
    if (this.recorder.mimeType) this.session.mimeType = this.recorder.mimeType;
    this.activeSince = performance.now();
    this.rotationTimer = setInterval(() => {
      void this.rotateIfDue();
      this.watchSound();
    }, 1000);
    // Ask Safari and Chrome not to evict this device's copy of the recording under storage pressure.
    void navigator.storage?.persist?.().catch(() => undefined);
    if (this.session.activity) this.activityTimer = setInterval(() => this.sampleActivity(), ACTIVITY_STEP_SECONDS * 1000);
    document.addEventListener("visibilitychange", this.onVisibility);
    await this.acquireWakeLock();
    this.onChange();
  }

  /** Second half of begin() for a continued session: close its last part and open a new one after it. */
  private async adopt(previous: RecordingSession, recordStream: MediaStream, mimeType: string) {
    const database = await db();
    const keys = await database.getAllKeysFromIndex("chunks", "bySession", previous.id);
    const parts = (previous.parts?.length ? previous.parts : [{ index: 0, startMs: 0 }]).map((p) => ({ ...p }));
    const last = parts[parts.length - 1]!;
    if (last.durationMs === undefined) last.durationMs = Math.max(0, Math.round(previous.activeMs - last.startMs));
    this.part = last.index + 1;
    parts.push({ index: this.part, startMs: last.startMs + last.durationMs });
    this.seq = keys.reduce((max, key) => Math.max(max, (key as [string, number])[1] + 1), 0);
    this.bankedMs = last.startMs + last.durationMs;
    this.lastSoundAt = this.bankedMs;
    const activity = previous.activity && this.tabAnalyser ? previous.activity : undefined;
    this.session = {
      ...previous,
      status: "recording",
      lastWriteAt: Date.now(),
      activeMs: this.bankedMs,
      parts,
      events: [...previous.events],
      marks: [...previous.marks],
      ...(activity ? { activity } : {}),
    };
    if (!activity) delete this.session.activity;
    await database.put("sessions", this.snapshot());
    this.stream = recordStream;
    // A continued part must use the container of the parts before it; the browser that recorded them supports it.
    this.mimeChoice = mimeType && extensionFor(mimeType) === extensionFor(previous.mimeType) ? mimeType : previous.mimeType;
    this.recorder = this.startPart(this.part);
    this.activeSince = performance.now();
    this.log("continued");
    this.rotationTimer = setInterval(() => {
      void this.rotateIfDue();
      this.watchSound();
    }, 1000);
    void navigator.storage?.persist?.().catch(() => undefined);
    if (this.session.activity) this.activityTimer = setInterval(() => this.sampleActivity(), ACTIVITY_STEP_SECONDS * 1000);
    document.addEventListener("visibilitychange", this.onVisibility);
    await this.acquireWakeLock();
    this.onChange();
  }

  private startPart(part: number): MediaRecorder {
    const recorder = new MediaRecorder(this.stream, {
      ...(this.mimeChoice ? { mimeType: this.mimeChoice } : {}),
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    });
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) this.persist(event.data, part);
    });
    recorder.start(TIMESLICE_MS);
    return recorder;
  }

  /** Close the current part and open the next on the same mix, so every part fits one transcription request. */
  private async rotateIfDue() {
    if (this.stopped || this.rotating || this.recorder.state !== "recording") return;
    const parts = this.session.parts!;
    const current = parts[parts.length - 1]!;
    if (this.activeMs() - current.startMs < (this.partMs ?? partLengthMs(this.session.mimeType))) return;
    await this.rotate();
  }

  /** Close the current part and record the next one, from this.stream (which may just have been replaced). */
  private async rotate() {
    if (this.rotating) await this.rotating;
    if (this.stopped) return;
    const parts = this.session.parts!;
    const current = parts[parts.length - 1]!;
    const now = this.activeMs();
    const old = this.recorder;
    const closed = new Promise<void>((resolve) => old.addEventListener("stop", () => resolve(), { once: true }));
    current.durationMs = Math.round(now - current.startMs);
    this.part += 1;
    parts.push({ index: this.part, startMs: current.startMs + current.durationMs });
    // Start the next part first: a gap of a few milliseconds is better than losing the tail of the old part.
    this.recorder = this.startPart(this.part);
    old.stop();
    // The closed part's final length must be stored before anyone assembles it, even if its last chunk was empty.
    this.rotating = closed.then(() => {
      const snapshot = this.snapshot();
      this.writes = this.writes.then(async () => {
        await (await db()).put("sessions", snapshot).catch(() => undefined);
      });
      return this.writes;
    });
    await this.rotating;
    this.rotating = null;
    this.onPartFinished?.(current.index);
    this.onChange();
  }

  private meter(analyser: AnalyserNode): number {
    analyser.getByteTimeDomainData(this.sourceBuffer);
    let sum = 0;
    for (const v of this.sourceBuffer) sum += ((v - 128) / 128) ** 2;
    return Math.sqrt(sum / this.sourceBuffer.length);
  }

  /** One step per ACTIVITY_STEP_SECONDS of recorded (unpaused) time, so steps line up with the recording. */
  private sampleActivity() {
    const activity = this.session.activity;
    if (!activity || !this.micAnalyser || !this.tabAnalyser || this.recorder.state !== "recording") return;
    const step = Math.floor(this.activeMs() / 1000 / activity.stepSeconds);
    const mic = quantizeRms(this.meter(this.micAnalyser));
    const tab = quantizeRms(this.meter(this.tabAnalyser));
    // Timer jitter can skip or repeat a step; fill a gap with the current reading and never write backwards.
    while (activity.mic.length <= step) {
      activity.mic.push(mic);
      activity.tab.push(tab);
    }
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
    // iOS mutes rather than ends the track during a call, Siri or another app's recording, and unmutes it after.
    track?.addEventListener("mute", () => this.log("mic-lost"));
    track?.addEventListener("unmute", () => this.log("mic-restored"));
    if (!this.context || !this.analyser) return;
    this.micNode?.disconnect();
    this.micNode = this.context.createMediaStreamSource(stream);
    this.micNode.connect(this.analyser);
    if (this.micAnalyser) this.micNode.connect(this.micAnalyser);
  }

  /**
   * iOS ends the microphone when the app is backgrounded, or leaves it muted after an interruption; re-open it once
   * the page is visible again. force re-opens a track that looks live but carries no sound.
   */
  private async restoreMic(force = false) {
    if (this.stopped || document.visibilityState !== "visible") return;
    if (!force && this.micStream?.getAudioTracks().some((t) => t.readyState === "live" && !t.muted)) return;
    const previous = this.micStream;
    try {
      this.micStream = await this.openMic();
      this.connectMic(this.micStream);
      if (!this.context) {
        // Without the Web Audio mix the recorder holds the old track itself: record the new one as a new part.
        this.stream = this.micStream;
        if (this.recorder.state === "recording") await this.rotate();
      }
      if (previous && previous !== this.micStream) previous.getTracks().forEach((t) => t.stop());
      this.lastSoundAt = this.activeMs();
      this.log("mic-restored");
    } catch {
      this.onChange();
    }
  }

  /** Person-initiated: re-open the microphone, for when it records only silence. */
  async reconnectMic() {
    // Called from a tap: this is the moment Safari allows a context interrupted by a call or Siri to run again.
    if (this.context && this.context.state !== "running" && this.context.state !== "closed") void this.context.resume().catch(() => undefined);
    await this.restoreMic(true);
  }

  private watchSound() {
    if (!this.analyser || this.recorder.state !== "recording") return;
    this.analyser.getByteTimeDomainData(this.levelBuffer);
    let peak = 0;
    for (const v of this.levelBuffer) peak = Math.max(peak, Math.abs(v - 128));
    // Digital silence or near it: a muted or stolen input, not a quiet room (room noise stays above this).
    if (peak > 1) this.lastSoundAt = this.activeMs();
  }

  private async handleVisibility() {
    if (this.stopped) return;
    if (document.visibilityState === "hidden") {
      this.log("hidden");
      // iOS may freeze the page right after this event: write the last second now.
      try {
        if (this.recorder.state === "recording") this.recorder.requestData();
      } catch {
        // Some browsers refuse requestData in odd states; the next timeslice still arrives.
      }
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

  private persist(data: Blob, part: number) {
    const seq = this.seq++;
    this.session.bytes += data.size;
    this.session.chunks = this.seq;
    this.session.lastWriteAt = Date.now();
    const snapshot = this.snapshot();
    this.writes = this.writes.then(async () => {
      try {
        // Read the bytes before the transaction opens: an await inside it would let it commit early.
        const bytes = await data.arrayBuffer();
        const tx = (await db()).transaction(["sessions", "chunks"], "readwrite");
        await Promise.all([
          tx.objectStore("chunks").put({ sessionId: snapshot.id, seq, data: bytes, part }),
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

  private snapshot(): RecordingSession {
    return {
      ...this.session,
      activeMs: this.activeMs(),
      marks: [...this.session.marks],
      events: [...this.session.events],
      parts: this.session.parts?.map((p) => ({ ...p })),
      ...(this.session.activity
        ? { activity: { ...this.session.activity, mic: [...this.session.activity.mic], tab: [...this.session.activity.tab] } }
        : {}),
    };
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
      silentMs: this.analyser && this.recorder.state === "recording" ? Math.max(0, this.activeMs() - this.lastSoundAt) : 0,
    };
  }

  /** Stops recording, waits for every chunk to reach IndexedDB and returns the session for saving. */
  async stop(): Promise<RecordingSession> {
    if (!this.stopped) {
      this.stopped = true;
      if (this.rotationTimer) clearInterval(this.rotationTimer);
      if (this.activityTimer) clearInterval(this.activityTimer);
      await this.rotating;
      const done = new Promise<void>((resolve) => this.recorder.addEventListener("stop", () => resolve(), { once: true }));
      if (this.recorder.state !== "inactive") this.recorder.stop();
      else this.recorder.dispatchEvent(new Event("stop"));
      await done;
      this.bankedMs = this.activeMs();
      this.session.activeMs = this.bankedMs;
      this.activeSince = null;
      const last = this.session.parts?.[this.session.parts.length - 1];
      if (last) last.durationMs = Math.round(this.bankedMs - last.startMs);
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
