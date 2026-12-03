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
  const meeting = { memos: [{ id: "m1", items: [memoItem] }], history: [], segments: [] } as never;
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
