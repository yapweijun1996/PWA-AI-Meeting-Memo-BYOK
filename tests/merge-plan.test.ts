import { describe, expect, it } from "vitest";
import { deviceSpans, levelEnvelope, planBestChannel, refineLagSteps } from "../src/multidevice/merge-plan";

describe("merge plan", () => {
  it("joins consecutive parts of a device into one span and keeps devices apart", () => {
    const spans = deviceSpans([
      { deviceId: "b", index: 0, startedAtServerMs: 5_000, durationMs: 300_000 },
      { deviceId: "a", index: 1, startedAtServerMs: 301_000, durationMs: 300_000 },
      { deviceId: "a", index: 0, startedAtServerMs: 1_000, durationMs: 300_000 },
      { deviceId: "a", index: 2, startedAtServerMs: 700_000, durationMs: 60_000 },
    ]);
    expect(spans).toEqual([
      { deviceId: "a", startMs: 1_000, endMs: 601_000 },
      { deviceId: "b", startMs: 5_000, endMs: 305_000 },
      { deviceId: "a", startMs: 700_000, endMs: 760_000 },
    ]);
  });

  it("measures level per step", () => {
    const samples = new Float32Array(200);
    samples.fill(0.5, 100);
    const env = levelEnvelope(samples, 1000, 100);
    expect(env).toHaveLength(2);
    expect(env[0]).toBe(0);
    expect(env[1]).toBeCloseTo(0.5, 5);
  });

  it("finds the lag between two envelopes of the same sound and refuses unrelated ones", () => {
    const speech = Array.from({ length: 200 }, (_, i) => (Math.sin(i / 3) + Math.sin(i / 7.3) > 0.4 ? 0.3 : 0.01));
    const delayed = [0, 0, 0, ...speech].slice(0, 200);
    expect(refineLagSteps(speech, delayed, 10)).toMatchObject({ lag: -3 });
    const flat = new Array(200).fill(0.1);
    expect(refineLagSteps(speech, flat, 10)).toBeNull();
  });

  it("follows the loudest device with hysteresis and handles gaps", () => {
    const quiet = 0.01;
    const loud = 0.2;
    const a = [loud, loud, loud, quiet, quiet, quiet, quiet, quiet, null, null];
    const b = [quiet, quiet, quiet, loud, loud, loud, loud, loud, loud, loud];
    const plan = planBestChannel(new Map([["a", a], ["b", b]]), { stepMs: 1000, holdMs: 2000 });
    expect(plan).toEqual([
      { deviceId: "a", startMs: 0, endMs: 3000 },
      { deviceId: "b", startMs: 3000, endMs: 10_000 },
    ]);
    // A short loud burst on the other phone right after a switch does not cause a switch back.
    const noisy = planBestChannel(new Map([["a", [loud, loud, loud, quiet, loud, quiet]], ["b", [quiet, quiet, quiet, loud, quiet, loud]]]), { stepMs: 1000, holdMs: 6000 });
    expect(noisy).toEqual([{ deviceId: "a", startMs: 0, endMs: 6000 }]);
  });
});
