import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHostMergePlan, decodePartEnvelope, planHostMerge } from "../src/multidevice/host-merge";
import type { EnvelopePart, HostMergePlan, HostMergeOptions } from "../src/multidevice/host-merge";
import { mockSessionApi } from "../src/multidevice/session-api";
import type { RecordingSessionApi, SessionPart } from "../src/multidevice/session-api";

const options: HostMergeOptions = { hostDeviceId: "host", stepMs: 100, maxLagMs: 0, holdMs: 0 };
function entry(deviceId: string, index: number, start: number, levels: number[], durationMs = levels.length * 100): EnvelopePart {
  return {
    part: { deviceId, index, startedAtServerMs: start, durationMs, sha256: `${deviceId}-${index}`, bytes: 3, mime: "audio/webm" },
    envelope: { levels, durationMs },
  };
}
function apiFor(parts: SessionPart[]) {
  return {
    kind: "mock",
    listParts: vi.fn(async () => parts),
    downloadPart: vi.fn(async () => new Blob(["abc"], { type: "audio/webm" })),
  } as unknown as RecordingSessionApi;
}
function assertSingleCoverage(plan: HostMergePlan) {
  const refs = plan.transcriptionPlan.flatMap((segment) => segment.parts);
  refs.forEach((ref, i) => {
    expect(ref.endMs).toBeGreaterThan(ref.startMs);
    expect(ref.offsetStartMs).toBeGreaterThanOrEqual(0);
    expect(ref.offsetEndMs).toBeLessThanOrEqual(ref.part.durationMs);
    expect(ref.endMs - ref.startMs).toBeCloseTo(ref.offsetEndMs - ref.offsetStartMs);
    if (i) expect(ref.startMs).toBeGreaterThanOrEqual(refs[i - 1]!.endMs);
  });
  expect(refs.reduce((sum, ref) => sum + ref.endMs - ref.startMs, 0)).toBe(
    plan.segments.reduce((sum, segment) => sum + segment.endMs - segment.startMs, 0),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("host best-channel merge", () => {
  it("downloads and decodes each listed part sequentially, preserving the original format and identity", async () => {
    const inputs = [entry("guest", 1, 1200, [0.8, 0.8]), entry("host", 0, 1000, [0.5, 0.5, 0.1, 0.1]), entry("guest", 0, 1000, [0.1, 0.1])];
    const api = apiFor(inputs.map((input) => input.part));
    const events: string[] = [];
    const decode = vi.fn(async (blob: Blob, part: Readonly<SessionPart>, step: number) => {
      events.push(`${part.deviceId}/${part.index}`);
      expect(await blob.text()).toBe("abc");
      expect(step).toBe(100);
      expect(api.downloadPart).toHaveBeenCalledTimes(events.length);
      return inputs.find((input) => input.part === part || (input.part.deviceId === part.deviceId && input.part.index === part.index))!.envelope;
    });
    const plan = await buildHostMergePlan("session", api, options, decode);
    expect(api.listParts).toHaveBeenCalledExactlyOnceWith("session");
    expect(events).toEqual(["guest/1", "host/0", "guest/0"]);
    expect(plan.timelineOriginServerMs).toBe(1000);
    expect(plan.segments).toEqual([
      { deviceId: "host", startMs: 0, endMs: 200 },
      { deviceId: "guest", startMs: 200, endMs: 400 },
    ]);
    expect(plan.transcriptionPlan[1]!.parts[0]).toEqual({ part: inputs[0]!.part, startMs: 200, endMs: 400, offsetStartMs: 0, offsetEndMs: 200 });
    assertSingleCoverage(plan);
  });

  it("works against the actual same-browser mock relay with an injected decoder", async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) });
    vi.stubGlobal("location", { origin: "https://memo.example", pathname: "/" });
    const host = await mockSessionApi.create("Test meeting");
    const guest = await mockSessionApi.join(host.session.code, "Guest", true);
    for (const [id, content] of [[host.deviceId, "host"], [guest.deviceId, "guest"]]) {
      await mockSessionApi.uploadPart(host.session.id, { ...entry(id!, 0, 1000, [0.1, 0.1]).part, blob: new Blob([content!]) });
    }
    const plan = await buildHostMergePlan(host.session.id, mockSessionApi, { ...options, hostDeviceId: host.deviceId }, async (blob) => ({ durationMs: 200, levels: (await blob.text()) === "guest" ? [0.8, 0.8] : [0.1, 0.1] }));
    expect(plan.segments).toEqual([{ deviceId: guest.deviceId, startMs: 0, endMs: 200 }]);
    assertSingleCoverage(plan);
  });

  it("cuts overlapping part boundaries once, orders references and keeps original metadata untouched", () => {
    const inputs = [entry("host", 2, 1250, [0.5, 0.5]), entry("host", 1, 1100, [0.5, 0.5, 0.5]), entry("host", 0, 1000, [0.5, 0.5, 0.5])];
    const snapshot = structuredClone(inputs);
    const plan = planHostMerge("s", inputs, options);
    expect(plan.segments).toEqual([{ deviceId: "host", startMs: 0, endMs: 450 }]);
    expect(plan.transcriptionPlan[0]!.parts.map((ref) => [ref.part.index, ref.startMs, ref.endMs, ref.offsetStartMs, ref.offsetEndMs])).toEqual([
      [0, 0, 300, 0, 300], [1, 300, 400, 200, 300], [2, 400, 450, 150, 200],
    ]);
    expect(inputs).toEqual(snapshot);
    assertSingleCoverage(plan);
  });

  it("uses the lower index for equal starts and excludes fully nested duplicates of time", () => {
    const plan = planHostMerge("s", [entry("host", 2, 1000, [0.9]), entry("host", 1, 1000, [0.5, 0.5]), entry("host", 3, 1050, [0.8])], options);
    expect(plan.transcriptionPlan[0]!.parts.map((ref) => ref.part.index)).toEqual([1]);
    assertSingleCoverage(plan);
  });

  it("never fills gaps, invents the last partial step, or loses disjoint coverage within one grid cell", () => {
    const plan = planHostMerge("s", [entry("host", 0, 1000, [0.8], 25), entry("guest", 0, 1050, [0.2], 25), entry("host", 1, 1250, [0.3], 30)], options);
    expect(plan.segments).toEqual([
      { deviceId: "host", startMs: 0, endMs: 25 },
      { deviceId: "guest", startMs: 50, endMs: 75 },
      { deviceId: "host", startMs: 250, endMs: 280 },
    ]);
    expect(plan.spans).toHaveLength(3);
    assertSingleCoverage(plan);
  });

  it("caps references at actual decoded duration if metadata overstates it", () => {
    const input = entry("host", 0, 1000, [0.5, 0.5], 150);
    input.part = { ...input.part, durationMs: 500 };
    const plan = planHostMerge("s", [input], options);
    expect(plan.segments).toEqual([{ deviceId: "host", startMs: 0, endMs: 150 }]);
    assertSingleCoverage(plan);
  });

  it("applies only explicitly supplied residual clock corrections to existing server timestamps", () => {
    const plan = planHostMerge("s", [entry("host", 0, 1000, [0.2, 0.2]), entry("guest", 0, 1100, [0.8, 0.8])], { ...options, clockCorrectionsMs: new Map([["guest", -100]]) });
    expect(plan.timelineOriginServerMs).toBe(1000);
    expect(plan.segments).toEqual([{ deviceId: "guest", startMs: 0, endMs: 200 }]);
    expect(plan.alignments.find((a) => a.deviceId === "guest")).toMatchObject({ clockCorrectionMs: -100, acousticLagMs: 0 });
  });

  it.each([-3, 3])("refines a guest's residual lag (%i steps) against the host", (delay) => {
    const speech = Array.from({ length: 200 }, (_, i) => Math.sin(i / 3) + Math.sin(i / 7.3) > 0.4 ? 0.3 : 0.01);
    const other = speech.map((_, i) => speech[i - delay] ?? 0);
    const plan = planHostMerge("s", [entry("host", 0, 10_000, speech), entry("guest", 0, 10_000, other)], { ...options, maxLagMs: 1000 });
    expect(plan.alignments.find((a) => a.deviceId === "guest")).toMatchObject({ acousticLagMs: -delay * 100 });
    expect(plan.timelineOriginServerMs).toBe(delay > 0 ? 9700 : 10_000);
    assertSingleCoverage(plan);
  });

  it("keeps clock alignment for flat, weak or nonoverlapping acoustic evidence", () => {
    const plan = planHostMerge("s", [entry("host", 0, 1000, Array(30).fill(0.1)), entry("guest", 0, 1000, Array(30).fill(0.5)), entry("late", 0, 10_000, [0.3, 0.8])], { ...options, maxLagMs: 500 });
    expect(plan.alignments.every((alignment) => alignment.acousticLagMs === 0 && alignment.score === null)).toBe(true);
    assertSingleCoverage(plan);
  });

  it("preserves default switching hysteresis and cuts across selected device parts", () => {
    const plan = planHostMerge("s", [entry("host", 0, 1000, [0.8, ...Array(39).fill(0.1)]), entry("guest", 0, 1000, Array(20).fill(0.5)), entry("guest", 1, 3000, Array(20).fill(0.5))], { hostDeviceId: "host", maxLagMs: 0 });
    expect(plan.segments).toEqual([{ deviceId: "host", startMs: 0, endMs: 3000 }, { deviceId: "guest", startMs: 3000, endMs: 4000 }]);
    expect(plan.transcriptionPlan[1]!.parts[0]).toMatchObject({ offsetStartMs: 1000, offsetEndMs: 2000, part: { index: 1 } });
    assertSingleCoverage(plan);
  });

  it("returns an empty plan without decoding and refuses non-mock APIs before making calls", async () => {
    const api = apiFor([]);
    const decode = vi.fn();
    expect((await buildHostMergePlan("s", api, options, decode)).segments).toEqual([]);
    expect(decode).not.toHaveBeenCalled();
    expect(api.downloadPart).not.toHaveBeenCalled();
    const live = { ...api, kind: "pomelo", listParts: vi.fn() } as RecordingSessionApi;
    await expect(buildHostMergePlan("s", live, options, decode)).rejects.toThrow(/mock/);
    expect(live.listParts).not.toHaveBeenCalled();
  });

  it("rejects invalid inputs, duplicate part identities, missing host and oversized grids", async () => {
    const input = entry("host", 0, 1000, [0.5]);
    expect(() => planHostMerge("s", [input], { ...options, stepMs: 0 })).toThrow(/options/);
    expect(() => planHostMerge("s", [input, input], options)).toThrow(/duplicate/);
    expect(() => planHostMerge("s", [entry("guest", 0, 1000, [0.5])], options)).toThrow(/host/);
    expect(() => planHostMerge("s", [{ ...input, envelope: { levels: [NaN], durationMs: 100 } }], options)).toThrow(/envelope/);
    const api = apiFor([input.part, entry("host", 1, 1e9, [0.5]).part]);
    await expect(buildHostMergePlan("s", api, { ...options, maxEnvelopeCells: 1000 })).rejects.toThrow(/grid limit/);
    expect(api.downloadPart).not.toHaveBeenCalled();
  });

  it.each(["download", "decode"])("propagates %s failure without retry or partial success", async (failure) => {
    const api = apiFor([entry("host", 0, 1000, [0.5]).part]);
    const decode = vi.fn(async () => { throw new Error("decode failed"); });
    if (failure === "download") vi.mocked(api.downloadPart).mockRejectedValue(new Error("download failed"));
    await expect(buildHostMergePlan("s", api, options, decode)).rejects.toThrow(`${failure} failed`);
    expect(api.downloadPart).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledTimes(failure === "download" ? 0 : 1);
  });

  it("decodes browser audio through OfflineAudioContext and combines channel energy without cancellation", async () => {
    const decode = vi.fn(async () => ({ numberOfChannels: 2, sampleRate: 1000, length: 200, getChannelData: (channel: number) => new Float32Array(200).fill(channel ? -0.5 : 0.5) }));
    const context = vi.fn(class { decodeAudioData = decode; });
    vi.stubGlobal("OfflineAudioContext", context);
    const result = await decodePartEnvelope(new Blob(["abc"]), entry("host", 0, 0, [0.5]).part, 100);
    expect(context).toHaveBeenCalledWith(1, 1, 48_000);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ levels: [0.5, 0.5], durationMs: 200 });
  });

  it("reports unavailable browser decoding explicitly", async () => {
    vi.stubGlobal("OfflineAudioContext", undefined);
    await expect(decodePartEnvelope(new Blob(), entry("host", 0, 0, [0]).part, 100)).rejects.toThrow(/unavailable/);
  });
});
