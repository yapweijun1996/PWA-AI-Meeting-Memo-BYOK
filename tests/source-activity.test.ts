import { describe, expect, it } from "vitest";
import { decodeLevels, encodeLevels, quantizeRms, recordingSourceActivity, speakerSourceShares, type SourceActivity } from "../src/domain/source-activity";
import { segment } from "../src/domain/model";

const hash = "a".repeat(64);
const loud = quantizeRms(0.1);
const quiet = quantizeRms(0.0005);

describe("source activity", () => {
  it("round-trips levels through base64", () => {
    expect([...decodeLevels(encodeLevels([0, 7, 255]))]).toEqual([0, 7, 255]);
  });

  it("splits a speaker's voiced time into microphone, meeting tab and unclear", () => {
    // 0-1 s: microphone; 1-2 s: tab; 2-2.5 s: both equally loud; 2.5-3 s: silence.
    const mic = [loud, loud, loud, loud, quiet, quiet, quiet, quiet, loud, loud, quiet, quiet];
    const tab = [quiet, quiet, quiet, quiet, loud, loud, loud, loud, loud, loud, quiet, quiet];
    const activity: SourceActivity = { audioSha256: hash, stepSeconds: 0.25, mic: encodeLevels(mic), tab: encodeLevels(tab) };
    const segments = [
      segment("hi", ["me"], 0, 1),
      segment("hello", ["them"], 1, 2),
      segment("both", ["them"], 2, 3),
      segment("overlap", ["me", "them"], 0, 3),
    ];
    expect(speakerSourceShares(activity, segments, "me")).toMatchObject({ mic: 1, tab: 0, unclear: 0, voicedSeconds: 1 });
    const them = speakerSourceShares(activity, segments, "them")!;
    expect(them.tab).toBeCloseTo(4 / 6);
    expect(them.unclear).toBeCloseTo(2 / 6);
    expect(speakerSourceShares(activity, segments, "nobody")).toBeUndefined();
  });

  it("only applies to the recording it was measured on", () => {
    const sourceActivity: SourceActivity = { audioSha256: hash, stepSeconds: 0.25, mic: "", tab: "" };
    const audio = { name: "a.webm", type: "audio/webm", size: 1, duration: 1, hash, present: true, sourceActivity };
    expect(recordingSourceActivity(audio)).toBe(sourceActivity);
    expect(recordingSourceActivity({ ...audio, hash: "b".repeat(64) })).toBeUndefined();
  });
});
