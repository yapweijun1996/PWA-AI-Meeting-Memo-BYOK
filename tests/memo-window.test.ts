import { expect, test } from "vitest";
import { createMeeting, segment } from "../src/domain/model";
import { MEMO_INPUT_MAX_CHARS } from "../src/providers/memo-input";
import { memoWindowChars } from "../src/providers/memo-window";
import { planMemo } from "../src/providers/memo-plan";

test("known large-window routes get a larger budget and unknown models keep 80,000", () => {
  expect(memoWindowChars("gpt-6-luna")).toBe(memoWindowChars("openai/gpt-6-luna"));
  expect(memoWindowChars("gpt-6-luna")).toBeGreaterThan(MEMO_INPUT_MAX_CHARS);
  expect(memoWindowChars("some-small-model")).toBe(MEMO_INPUT_MAX_CHARS);
});

test("a larger window needs fewer extraction requests and still covers every passage once", () => {
  const meeting = createMeeting();
  meeting.segments = Array.from({ length: 1500 }, (_, i) => segment(`${i}: ${"word ".repeat(20)}`));
  const small = planMemo(meeting, "openai", "some-small-model")!;
  const large = planMemo(meeting, "openai", "gpt-6-luna")!;
  expect(large.chunks.length).toBeLessThan(small.chunks.length);
  for (const plan of [small, large])
    expect(plan.chunks.flat()).toEqual(meeting.segments.map(source => source.id));
});

test("a larger window can keep a meeting within the flat eight-chunk plan", () => {
  const meeting = createMeeting();
  meeting.segments = Array.from({ length: 7000 }, (_, i) => segment(`${i}: ${"word ".repeat(20)}`));
  const small = planMemo(meeting, "openai", "some-small-model")!;
  const large = planMemo(meeting, "openai", "gpt-6-luna")!;
  expect(small.chunks.length).toBeGreaterThan(8);
  expect(small.merges).toHaveLength(Math.ceil(small.chunks.length / 6));
  expect(large.chunks.length).toBeLessThanOrEqual(8);
  expect(large.merges).toBeUndefined();
});

import { declaredWindowTokens, knownWindowModels } from "../src/domain/model-windows";

test("every routed memo model has a declared window, whatever the prefix or case", () => {
  for (const model of ["gpt-6-luna", "gpt-6.1-sol"]) {
    expect(declaredWindowTokens(model)).toBe(1_050_000);
    expect(declaredWindowTokens(`openai/${model}`)).toBe(1_050_000);
    expect(declaredWindowTokens(` OpenAI/${model.toUpperCase()} `)).toBe(1_050_000);
    expect(memoWindowChars(model)).toBe(memoWindowChars("gpt-6-luna"));
  }
  expect(declaredWindowTokens("some-small-model")).toBeUndefined();
  expect(knownWindowModels()).toContain("gpt-6.1-sol");
});
