import { describe, expect, it } from "vitest";
import { markTranscribeAfterSave, takeTranscribeAfterSave } from "../src/features/recording-handoff";

describe("recording handoff", () => {
  it("opens the transcription confirmation once per saved recording", () => {
    expect(takeTranscribeAfterSave("a")).toBe(false);
    markTranscribeAfterSave("a");
    expect(takeTranscribeAfterSave("b")).toBe(false);
    expect(takeTranscribeAfterSave("a")).toBe(true);
    expect(takeTranscribeAfterSave("a")).toBe(false);
  });
});
