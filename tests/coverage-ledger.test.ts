import { expect, test } from "vitest";
import { buildCoverageLedger } from "../src/domain/coverage-ledger";

const refs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, revision: 1 }));

test("ledger starts fully unread and reports no coverage", () => {
  const ledger = buildCoverageLedger({ snapshot: refs(4) });
  expect(ledger.counts).toEqual({ unread: 4, read: 0, extracted: 0, cited: 0 });
  expect(ledger.ratio).toBe(0);
});

test("the strongest evidence wins and coverage counts every non-unread passage", () => {
  const snapshot = refs(10);
  const ledger = buildCoverageLedger({
    snapshot,
    read: snapshot.slice(0, 4),
    extracted: snapshot.slice(2, 5),
    cited: [snapshot[3], snapshot[8]],
  });
  expect(ledger.entries.map(entry => entry.state)).toEqual([
    "read", "read", "extracted", "cited", "extracted", "unread", "unread", "unread", "cited", "unread",
  ]);
  expect(ledger.covered).toBe(6);
  expect(ledger.ratio).toBeCloseTo(0.6);
});

test("references outside the snapshot or with another revision are ignored", () => {
  const ledger = buildCoverageLedger({
    snapshot: refs(2),
    read: [{ id: "s0", revision: 2 }, { id: "other", revision: 1 }],
  });
  expect(ledger.covered).toBe(0);
  expect(ledger.total).toBe(2);
});

test("an empty snapshot has a zero ratio rather than NaN", () => {
  expect(buildCoverageLedger({ snapshot: [] }).ratio).toBe(0);
});

import { agentCoverage, pipelineCoverage } from "../src/domain/coverage-ledger";

test("agent and pipeline coverage derive from stored plan data without mutating it", () => {
  const snapshot = refs(5);
  const memoItem = { sources: [snapshot[1]] };
  const meeting = { memos: [{ id: "m1", items: [memoItem] }], history: [], segments: [], jobs: [] } as never;
  const plan = { snapshot: { sourceRefs: snapshot }, consulted: snapshot.slice(0, 3), memoId: "m1" } as never;
  const before = JSON.stringify(plan);
  const agent = agentCoverage(meeting, plan);
  expect(agent.counts).toEqual({ unread: 2, read: 2, extracted: 0, cited: 1 });
  expect(JSON.stringify(plan)).toBe(before);

  const segments = snapshot.map(value => ({ ...value, text: "x" }));
  const pipeline = {
    snapshot: { segments }, chunks: [["s0", "s1"], ["s2", "s3"], ["s4"]],
    results: [{ items: [] }, null, { items: [] }], memoId: "m1",
  } as never;
  const run = pipelineCoverage(meeting, pipeline);
  expect(run.counts).toEqual({ unread: 2, read: 0, extracted: 2, cited: 1 });
});

import { unreadRanges, memoCoverage } from "../src/domain/coverage-ledger";
import { planAgentMemo } from "../src/providers/memo-agent-plan";
import { validateMeeting, createMeeting, segment } from "../src/domain/model";

test("unread passages merge into inclusive index ranges in current segment order", () => {
  const snapshot = refs(8);
  const ledger = buildCoverageLedger({ snapshot, read: [snapshot[2], snapshot[3], snapshot[6]] });
  expect(unreadRanges(ledger, snapshot)).toEqual([[0, 1], [4, 5], [7, 7]]);
  // A passage missing from the current transcript is skipped rather than shifting indexes.
  expect(unreadRanges(ledger, snapshot.slice(1))).toEqual([[0, 0], [3, 4], [6, 6]]);
});

test("a standard pipeline chunk that was sent counts as read even without a saved result", () => {
  const snapshot = refs(4);
  const segments = snapshot.map(value => ({ ...value, text: "x" }));
  const meeting = {
    memos: [], history: [], segments: [],
    jobs: [{ pipelineId: "p1", stepIndex: 1, billing: "possibly_charged" }, { pipelineId: "p1", stepIndex: 0, billing: "not_submitted" }],
  } as never;
  const pipeline = { id: "p1", snapshot: { segments }, chunks: [["s0", "s1"], ["s2", "s3"]], results: [null, null], memoId: null } as never;
  expect(pipelineCoverage(meeting, pipeline).counts).toEqual({ unread: 2, read: 2, extracted: 0, cited: 0 });
});

test("a gap-fill plan keeps its focus ranges and stays a valid meeting record", () => {
  const meeting = createMeeting();
  meeting.segments = [segment("one"), segment("two"), segment("three")];
  const plan = planAgentMemo(meeting, { provider: "openai", model: "gpt-6-luna" }, "meeting", undefined, [[1, 2]]);
  expect(plan.focus).toEqual([[1, 2]]);
  expect(validateMeeting({ ...meeting, schemaVersion: 2, memoAgents: [plan] }).memoAgents![0].focus).toEqual([[1, 2]]);
  expect(planAgentMemo(meeting, { provider: "openai", model: "gpt-6-luna" }, "meeting").focus).toBeUndefined();
});

test("a merged gap-fill memo covers its base version plus the passages the gap review read", () => {
  const snapshot = refs(6);
  const baseItem = { sources: [snapshot[0]] };
  const gapItem = { sources: [snapshot[4]] };
  const meeting = {
    jobs: [], history: [], segments: [],
    memos: [
      { id: "base", model: "x", items: [baseItem] },
      { id: "merged", model: "OpenAI: m · merged gap-fill review", items: [baseItem, gapItem] },
    ],
    memoAgents: [
      { id: "a1", snapshot: { sourceRefs: snapshot }, consulted: snapshot.slice(0, 3), memoId: "base" },
      { id: "a2", snapshot: { sourceRefs: snapshot }, consulted: snapshot.slice(3, 5), memoId: "merged", baseMemoId: "base" },
    ],
  } as never;
  const ledger = memoCoverage(meeting, "merged")!;
  expect(ledger.counts).toEqual({ unread: 1, read: 3, extracted: 0, cited: 2 });
  expect(memoCoverage(meeting, "base")!.counts.unread).toBe(3);
});

import { readKnownNotes } from "../src/providers/agent-transcript";

test("known notes page through every note beyond the old 120 limit without gaps", () => {
  const notes = Array.from({ length: 300 }, (_, i) => ({ type: "decision", text: `Note ${i} ${"x".repeat(250)}` }));
  const seen: number[] = [];
  let start = 0;
  for (let guard = 0; guard < 100; guard++) {
    const page = JSON.parse(readKnownNotes(notes, { startIndex: start }).text) as { notes: { index: number }[]; next: number | null; total: number };
    expect(page.total).toBe(300);
    seen.push(...page.notes.map(note => note.index));
    if (page.next === null) break;
    start = page.next;
  }
  expect(seen).toEqual(notes.map((_, i) => i));
  expect(readKnownNotes(notes, { startIndex: 0 }).consulted).toEqual([]);
  expect(() => readKnownNotes(notes, { startIndex: 301 })).toThrow();
  expect(() => readKnownNotes(notes, { startIndex: 0, extra: 1 })).toThrow();
});

test("an explicit merge marker unions coverage whatever the model label says, and an unmerged review stays alone", () => {
  const snapshot = refs(6);
  const make = (marker: string | undefined, model: string) => ({
    jobs: [], history: [], segments: [],
    memos: [
      { id: "base", model: "x", items: [{ sources: [snapshot[0]] }] },
      { id: "next", model, items: [{ sources: [snapshot[4]] }], ...(marker ? { mergedFromMemoId: marker } : {}) },
    ],
    memoAgents: [
      { id: "a1", snapshot: { sourceRefs: snapshot }, consulted: snapshot.slice(0, 3), memoId: "base" },
      { id: "a2", snapshot: { sourceRefs: snapshot }, consulted: snapshot.slice(3, 5), memoId: "next", baseMemoId: "base" },
    ],
  }) as never;
  expect(memoCoverage(make("base", "Relabelled version"), "next")!.counts.unread).toBe(1);
  expect(memoCoverage(make(undefined, "OpenAI: m · gap-fill review"), "next")!.counts.unread).toBe(4);
});
