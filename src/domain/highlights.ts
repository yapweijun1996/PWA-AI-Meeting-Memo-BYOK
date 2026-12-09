// Moments the person flagged while recording ("Highlight"), in seconds on the recording's timeline.
import { z } from "zod";

export const HighlightsSchema = z.array(z.number().finite().nonnegative()).max(500);

/** Recorder marks (milliseconds of recorded time) as sorted seconds, or nothing when there are none. */
export function highlightsFromMarks(marks: number[]): { highlights?: number[] } {
  const seconds = [...new Set(marks.map((ms) => Math.round(ms / 10) / 100))].sort((a, b) => a - b).slice(0, 500);
  return seconds.length ? { highlights: seconds } : {};
}

/**
 * Places each highlight on a transcript group: the group whose time range contains it, otherwise the next group that
 * starts after it (a flag is usually pressed just before or after someone speaks), otherwise the last timed group.
 * Groups without times are skipped. Returns group index → highlights in that group.
 */
export function placeHighlights(highlights: readonly number[], groups: readonly { start: number | null; end: number | null }[]): Map<number, number[]> {
  const placed = new Map<number, number[]>();
  const timed = groups.map((g, index) => ({ ...g, index })).filter((g): g is { start: number; end: number | null; index: number } => g.start !== null);
  if (!timed.length) return placed;
  for (const at of highlights) {
    const target = timed.find((g) => g.start <= at && at <= (g.end ?? g.start))
      ?? timed.find((g) => g.start > at)
      ?? timed[timed.length - 1]!;
    placed.set(target.index, [...(placed.get(target.index) ?? []), at]);
  }
  return placed;
}
