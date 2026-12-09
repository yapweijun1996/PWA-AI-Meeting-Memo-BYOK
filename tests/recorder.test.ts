import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MeetingRecorder,
  assembleRecording,
  assembleRecordingParts,
  deleteRecording,
  extensionFor,
  findUnfinishedRecordings,
  pickMimeType,
  recordingFileName,
  withWebmDuration,
} from "../src/audio/recorder";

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

const flush = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn(async () => new FakeStream()),
      getDisplayMedia: vi.fn(async () => new FakeStream([new FakeTrack()], [new FakeTrack()])),
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("recorder helpers", () => {
  it("picks the first supported container and names the file by it", () => {
    expect(pickMimeType((t) => t === "audio/mp4")).toBe("audio/mp4");
    expect(pickMimeType(() => false)).toBe("");
    expect(extensionFor("audio/mp4;codecs=mp4a.40.2")).toBe("m4a");
    expect(extensionFor("audio/webm;codecs=opus")).toBe("webm");
    expect(recordingFileName(new Date(2026, 11, 9, 14, 5).getTime(), "audio/webm")).toBe("recording-2026-12-09-1405.webm");
  });
});

describe("MeetingRecorder", () => {
  it("writes every chunk to IndexedDB so a crashed session can be recovered in order", async () => {
    const recorder = await MeetingRecorder.start({ title: "Weekly", includeTab: false, onChange: () => undefined });
    lastRecorder!.emit("aa");
    lastRecorder!.emit("bb");
    lastRecorder!.emit("cc");
    await flush();
    expect(recorder.status().bytes).toBe(6);
    // Pretend the tab died: no stop(), and time passes beyond the staleness window.
    const unfinished = await findUnfinishedRecordings(Date.now() + 10_000);
    const session = unfinished.find((s) => s.id === recorder.id);
    expect(session?.title).toBe("Weekly");
    expect(session?.chunks).toBe(3);
    const file = await assembleRecording(recorder.id);
    expect(file.name.endsWith(".webm")).toBe(true);
    expect(await file.text()).toBe("aabbcc");
    await deleteRecording(recorder.id);
    expect((await findUnfinishedRecordings(Date.now() + 10_000)).some((s) => s.id === recorder.id)).toBe(false);
  });

  it("is not reported as unfinished while it is still being written, nor after a clean stop", async () => {
    const recorder = await MeetingRecorder.start({ title: "Live", includeTab: false, onChange: () => undefined });
    lastRecorder!.emit("x");
    await flush();
    expect((await findUnfinishedRecordings()).some((s) => s.id === recorder.id)).toBe(false);
    const stopped = await recorder.stop();
    expect(stopped.status).toBe("stopped");
    expect((await findUnfinishedRecordings(Date.now() + 10_000)).some((s) => s.id === recorder.id)).toBe(false);
    await deleteRecording(recorder.id);
  });

  it("rotates a long recording into self-contained parts on one timeline", async () => {
    const recorder = await MeetingRecorder.start({ title: "Long", includeTab: false, onChange: () => undefined, partMs: 1 });
    const first = lastRecorder!;
    first.emit("p0");
    await new Promise((r) => setTimeout(r, 1200));
    expect(lastRecorder).not.toBe(first);
    expect(first.state).toBe("inactive");
    lastRecorder!.emit("p1");
    await flush();
    const session = await recorder.stop();
    expect(session.parts?.map((p) => p.index)).toEqual([0, 1]);
    expect(session.parts![1]!.startMs).toBe(session.parts![0]!.durationMs);
    const assembled = await assembleRecordingParts(recorder.id);
    expect(await Promise.all(assembled.parts.map((p) => p.blob.text()))).toEqual(["p0", "p1"]);
    await expect(assembleRecording(recorder.id)).rejects.toThrow(/several parts/);
    await deleteRecording(recorder.id);
  });

  it("pauses and resumes without ending the recording, and keeps highlights", async () => {
    const recorder = await MeetingRecorder.start({ title: "P", includeTab: false, onChange: () => undefined });
    recorder.pause();
    expect(recorder.status().state).toBe("paused");
    recorder.resume();
    recorder.mark();
    expect(recorder.status().state).toBe("recording");
    expect(recorder.status().events.map((e) => e.kind)).toEqual(["paused", "resumed"]);
    expect(recorder.status().marks).toHaveLength(1);
    await recorder.stop();
    await deleteRecording(recorder.id);
  });

  it("records the meeting tab together with the microphone and refuses a share without audio", async () => {
    const recorder = await MeetingRecorder.start({ title: "Online", includeTab: true, onChange: () => undefined });
    expect(recorder.status().tabLive).toBe(true);
    await new Promise((r) => setTimeout(r, 700));
    const saved = await recorder.stop();
    expect(saved.sources).toEqual(["mic", "tab"]);
    // Per-input loudness steps are kept for "me / others" evidence, one per 0.25 s of recorded time.
    expect(saved.activity?.stepSeconds).toBe(0.25);
    expect(saved.activity!.mic.length).toBeGreaterThanOrEqual(2);
    expect(saved.activity!.mic.length).toBe(saved.activity!.tab.length);
    await deleteRecording(recorder.id);

    (navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new FakeStream([], [new FakeTrack()]));
    await expect(MeetingRecorder.start({ title: "No audio", includeTab: true, onChange: () => undefined })).rejects.toThrow(/tab audio/);
  });
});

describe("withWebmDuration", () => {
  it("adds a Duration to the Segment Info of a MediaRecorder header and leaves the rest intact", () => {
    const ebml = [0x1a, 0x45, 0xdf, 0xa3, 0x80];
    const segment = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
    const infoBody = [0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40];
    const info = [0x15, 0x49, 0xa9, 0x66, 0x80 | infoBody.length, ...infoBody];
    const tail = [0x16, 0x54, 0xae, 0x6b, 0x80];
    const out = withWebmDuration(new Uint8Array([...ebml, ...segment, ...info, ...tail]), 7090)!;
    const infoAt = ebml.length + segment.length;
    expect([...out.subarray(infoAt, infoAt + 4)]).toEqual([0x15, 0x49, 0xa9, 0x66]);
    const view = new DataView(out.buffer, out.byteOffset);
    expect(out[infoAt + 4]).toBe(0x01);
    expect(view.getUint32(infoAt + 8)).toBe(infoBody.length + 11);
    const body = infoAt + 12;
    expect([...out.subarray(body, body + infoBody.length)]).toEqual(infoBody);
    expect([...out.subarray(body + infoBody.length, body + infoBody.length + 3)]).toEqual([0x44, 0x89, 0x88]);
    expect(view.getFloat64(body + infoBody.length + 3)).toBe(7090);
    expect([...out.subarray(out.length - tail.length)]).toEqual(tail);
    expect(withWebmDuration(out, 1)).toBeNull();
    expect(withWebmDuration(new Uint8Array([1, 2, 3]), 1)).toBeNull();
  });
});

describe("MeetingRecorder microphone health", () => {
  it("reports how long the input has been silent and re-opens the microphone on request", async () => {
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: vi.fn(async () => new FakeStream()), getDisplayMedia: vi.fn() },
      storage: { persist: vi.fn(async () => true) },
    });
    const recorder = await MeetingRecorder.start({ title: "Quiet", includeTab: false, onChange: () => undefined });
    expect((navigator as unknown as { storage: { persist: ReturnType<typeof vi.fn> } }).storage.persist).toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 1300));
    expect(recorder.status().silentMs).toBeGreaterThan(1000);
    await recorder.reconnectMic();
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(recorder.status().silentMs).toBeLessThan(500);
    expect(recorder.status().events.map((e) => e.kind)).toContain("mic-restored");
    await recorder.stop();
    await deleteRecording(recorder.id);
  });
});

describe("MeetingRecorder on Safari", () => {
  it("records the microphone directly when audio processing cannot start after the permission prompt", async () => {
    class StuckContext extends FakeAudioContext {
      state = "suspended";
      override resume() {
        return new Promise<void>(() => undefined);
      }
    }
    vi.stubGlobal("AudioContext", StuckContext);
    const started = Date.now();
    const recorder = await MeetingRecorder.start({ title: "Safari", includeTab: false, onChange: () => undefined });
    expect(Date.now() - started).toBeLessThan(4000);
    expect(recorder.status().state).toBe("recording");
    expect(recorder.status().silentMs).toBe(0);
    lastRecorder!.emit("abc");
    await flush();
    await recorder.stop();
    expect(await (await assembleRecording(recorder.id)).text()).toBe("abc");
    await deleteRecording(recorder.id);
  });
});

describe("MeetingRecorder after interruptions", () => {
  it("continues a recording a closed tab left behind, as a new part after the saved audio", async () => {
    const first = await MeetingRecorder.start({ title: "Crashed", includeTab: false, onChange: () => undefined });
    lastRecorder!.emit("before");
    await new Promise((r) => setTimeout(r, 300));
    lastRecorder!.emit("-more");
    await flush();
    // The tab dies here: no stop().
    const left = (await findUnfinishedRecordings(Date.now() + 10_000)).find((s) => s.id === first.id)!;
    const again = await MeetingRecorder.continue(left, { includeTab: false, onChange: () => undefined });
    expect(again.id).toBe(first.id);
    lastRecorder!.emit("after");
    await flush();
    const session = await again.stop();
    expect(session.parts?.map((p) => p.index)).toEqual([0, 1]);
    expect(session.parts![1]!.startMs).toBe(session.parts![0]!.durationMs);
    expect(session.events.map((e) => e.kind)).toContain("continued");
    const assembled = await assembleRecordingParts(first.id);
    expect(await Promise.all(assembled.parts.map((p) => p.blob.text()))).toEqual(["before-more", "after"]);
    await deleteRecording(first.id);
  });

  it("records a re-opened microphone as a new part when there is no audio mix", async () => {
    class StuckContext extends FakeAudioContext {
      state = "suspended";
      override resume() {
        return new Promise<void>(() => undefined);
      }
    }
    vi.stubGlobal("AudioContext", StuckContext);
    const tracks: FakeTrack[] = [];
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn(async () => {
          const track = new FakeTrack();
          tracks.push(track);
          return new FakeStream([track]);
        }),
        getDisplayMedia: vi.fn(),
      },
    });
    const recorder = await MeetingRecorder.start({ title: "Fallback", includeTab: false, onChange: () => undefined });
    const firstPart = lastRecorder!;
    firstPart.emit("one");
    await flush();
    tracks[0]!.readyState = "ended";
    tracks[0]!.dispatchEvent(new Event("ended"));
    await new Promise((r) => setTimeout(r, 100));
    expect(lastRecorder).not.toBe(firstPart);
    lastRecorder!.emit("two");
    await flush();
    await recorder.stop();
    const assembled = await assembleRecordingParts(recorder.id);
    expect(await Promise.all(assembled.parts.map((p) => p.blob.text()))).toEqual(["one", "two"]);
    await deleteRecording(recorder.id);
  });
});
