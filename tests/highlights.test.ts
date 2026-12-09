import { describe, expect, it } from "vitest";
import { highlightsFromMarks, placeHighlights } from "../src/domain/highlights";

describe("recording highlights", () => {
  it("turns recorder marks into sorted seconds and omits an empty list", () => {
    expect(highlightsFromMarks([])).toEqual({});
    expect(highlightsFromMarks([62_345, 1_000, 1_000])).toEqual({ highlights: [1, 62.35] });
  });

  it("places a highlight on the passage that contains it, else the next one, else the last", () => {
    const groups = [
      { start: null, end: null },
      { start: 0, end: 10 },
      { start: 20, end: 30 },
    ];
    const placed = placeHighlights([5, 15, 25, 99], groups);
    expect(placed.get(1)).toEqual([5]);
    expect(placed.get(2)).toEqual([15, 25, 99]);
    expect(placed.has(0)).toBe(false);
    expect(placeHighlights([5], [{ start: null, end: null }]).size).toBe(0);
  });
});
