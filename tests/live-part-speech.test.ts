import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ProviderApi from "../src/providers/api";
import { ProviderError } from "../src/providers/api";
import { segment } from "../src/domain/model";
import { MeetingRecorder, listPartSpeech, putPartSpeech } from "../src/audio/recorder";
import { LivePartTranscriber } from "../src/jobs/live-part-speech";
import { saveRecordingAsMeeting } from "../src/features/recording-save";
import { runChunkedSpeech } from "../src/jobs/chunked-runner";
import { getChunkSpeech } from "../src/storage/chunk-speech-store";
import { getMeeting } from "../src/storage/repository";

const mocks = vi.hoisted(() => ({ transcribe: vi.fn(), getKey: vi.fn(() => "test-key"), getSpeechEstimate: vi.fn(() => null) }));
vi.mock("../src/providers/credentials", () => ({ getKey: mocks.getKey, getSpeechEstimate: mocks.getSpeechEstimate }));
vi.mock("../src/providers/api", async () => {
  const actual = await vi.importActual<typeof ProviderApi>("../src/providers/api");
  return { ...actual, transcribe: mocks.transcribe };
});

class FakeTrack extends EventTarget {
  readyState: "live" | "ended" = "live";
  muted = false;
  stop() {
    this.readyState = "ended";
  }
}
class FakeStream {
  constructor(private readonly audio: FakeTrack[] = [new FakeTrack()], private readonly video: FakeTrack[] = []) {}
  getAudioTracks() {
    return this.audio;
  }
  getVideoTracks() {
    return this.video;
  }
  getTracks() {
    return [...this.audio, ...this.video];
  }
}
let lastRecorder: FakeRecorder | undefined;
class FakeRecorder extends EventTarget {
  static isTypeSupported = (type: string) => type.startsWith("audio/webm");
  state: "inactive" | "recording" | "paused" = "inactive";
  mimeType: string;
  constructor(_stream: unknown, options: { mimeType?: string }) {
    super();
    this.mimeType = options.mimeType ?? "";
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- tests drive the instance the recorder created
    lastRecorder = this;
  }
  start() {
    this.state = "recording";
  }
  pause() {
    this.state = "paused";
  }
  resume() {
    this.state = "recording";
  }
  requestData() {}
  emit(text: string) {
    const event = new Event("dataavailable") as Event & { data: Blob };
    event.data = new Blob([text], { type: "audio/webm" });
    this.dispatchEvent(event);
  }
  stop() {
    this.state = "inactive";
    this.dispatchEvent(new Event("stop"));
  }
}
class FakeNode {
  connect() {}
  disconnect() {}
}
class FakeAudioContext extends EventTarget {
  state = "running";
  createMediaStreamDestination() {
    return { stream: new FakeStream() };
  }
  createAnalyser() {
    return Object.assign(new FakeNode(), { fftSize: 0, getByteTimeDomainData: (b: Uint8Array) => b.fill(128) });
  }
  createMediaStreamSource() {
    return new FakeNode();
  }
  async resume() {}
  async close() {}
}


const selection = { provider: "openrouter" as const, model: "scribe" };
const speech = (text: string) => ({ speakers: [], segments: [segment(text, [], 0, 1)], duration: 1, requestId: null });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: vi.fn(async () => new FakeStream()), getDisplayMedia: vi.fn() },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  mocks.transcribe.mockReset();
});

/** Records two parts; the first is handed to the transcriber when it closes, like the recorder dialog does. */
async function recordTwoParts(live?: (sessionId: string) => LivePartTranscriber) {
  const holder: { transcriber?: LivePartTranscriber } = {};
  const recorder = await MeetingRecorder.start({
    title: "Live",
    includeTab: false,
    onChange: () => undefined,
    partMs: 1,
    onPartFinished: (part) => holder.transcriber?.enqueue(part),
  });
  holder.transcriber = live?.(recorder.id);
  lastRecorder!.emit("part-zero");
  await wait(1200);
  lastRecorder!.emit("part-one");
  await wait(30);
  const session = await recorder.stop();
  return { session, transcriber: holder.transcriber };
}

describe("transcription while recording", () => {
  it("pays for a finished part once: the meeting's run reuses it and sends only the rest", async () => {
    mocks.transcribe.mockImplementation(async (blob: Blob) => speech(await blob.text()));
    const { session, transcriber } = await recordTwoParts((id) => new LivePartTranscriber(id, selection, () => undefined));
    const meeting = await saveRecordingAsMeeting(session, "Fallback", transcriber);
    expect(mocks.transcribe).toHaveBeenCalledTimes(1);
    expect((await getChunkSpeech(meeting.id, 0))?.segments[0]?.text).toBe("part-zero");
    expect(meeting.jobs).toEqual([expect.objectContaining({ state: "completed", chunk: { index: 0, total: 2 } })]);
    expect(await listPartSpeech(session.id)).toEqual([]);

    const done = await runChunkedSpeech(meeting, { selection });
    expect(mocks.transcribe).toHaveBeenCalledTimes(2);
    expect(await (mocks.transcribe.mock.calls[1]![0] as Blob).text()).toBe("part-one");
    expect(done.segments.map((s) => s.text)).toEqual(["part-zero", "part-one"]);
  });

  it("blocks a part whose request outcome is unknown instead of sending it again", async () => {
    const { session } = await recordTwoParts();
    const parts = await listPartSpeech(session.id);
    expect(parts).toEqual([]);
    // A tab that closed mid-request leaves only the "submitted" record behind.
    const { assembleFinishedPart } = await import("../src/audio/recorder");
    const file = await assembleFinishedPart(session.id, 0);
    const digest = await crypto.subtle.digest("SHA-256", await file!.blob.arrayBuffer());
    const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const now = new Date().toISOString();
    await putPartSpeech({ sessionId: session.id, part: 0, sha256, durationSeconds: 1, provider: "openrouter", model: "scribe",
      state: "submitted", billing: "possibly_charged", requestId: null, usage: null, reportedCostUsd: null, estimateUsd: null,
      message: "Sent while recording.", createdAt: now, updatedAt: now });
    const meeting = await saveRecordingAsMeeting(session, "Fallback");
    expect(meeting.jobs).toEqual([expect.objectContaining({ state: "outcome_unknown", billing: "possibly_charged", chunk: { index: 0, total: 2 } })]);
    await expect(runChunkedSpeech(meeting, { selection })).rejects.toThrow(/unresolved request outcome/);
    expect(mocks.transcribe).not.toHaveBeenCalled();
    expect((await getMeeting(meeting.id))?.jobs).toHaveLength(1);
  });

  it("records a refused request and lets the meeting's run send that part after confirmation", async () => {
    mocks.transcribe.mockRejectedValueOnce(new ProviderError("Rejected", false, false, true));
    const { session, transcriber } = await recordTwoParts((id) => new LivePartTranscriber(id, selection, () => undefined));
    await transcriber!.settled();
    expect(transcriber!.status()).toMatchObject({ done: 0, problems: 1 });
    const meeting = await saveRecordingAsMeeting(session, "Fallback", transcriber);
    expect(meeting.jobs).toEqual([expect.objectContaining({ state: "failed", billing: "possibly_charged" })]);
    mocks.transcribe.mockImplementation(async (blob: Blob) => speech(await blob.text()));
    const done = await runChunkedSpeech(meeting, { selection });
    expect(done.segments.map((s) => s.text)).toEqual(["part-zero", "part-one"]);
    expect(mocks.transcribe).toHaveBeenCalledTimes(3);
  });
});
