import { describe, expect, it } from "vitest";
import { estimateSpeechPoints } from "../src/pomelo/pricing";

describe("estimateSpeechPoints", () => {
  it("converts minutes to Pomelo points at 700 points per US$1", () => {
    expect(estimateSpeechPoints("gpt-4o-transcribe-diarize", 600)).toBe(42);
    expect(estimateSpeechPoints("openai/gpt-4o-mini-transcribe", 60)).toBe(3);
    // Default model: 25 minutes of ElevenLabs Scribe v2 = US$0.0917 = 65 points.
    expect(estimateSpeechPoints("elevenlabs/scribe-v2", 1500)).toBe(65);
  });
  it("charges at least one point and returns null when unknown", () => {
    expect(estimateSpeechPoints("gpt-4o-transcribe", 1)).toBe(1);
    expect(estimateSpeechPoints("unknown-model", 60)).toBeNull();
    expect(estimateSpeechPoints("gpt-4o-transcribe", undefined)).toBeNull();
  });
});
