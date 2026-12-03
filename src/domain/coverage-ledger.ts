import { pipelineSourceSegments, type Meeting } from "./model";

/** Per-passage coverage state, ordered by how much evidence the run gathered for it. */
export type CoverageState = "unread" | "read" | "extracted" | "cited";

export type CoverageLedger = Readonly<{
  /** One entry per source passage in the frozen run snapshot, in transcript order. */
  entries: readonly Readonly<{ id: string; revision: number; state: CoverageState }>[];
  total: number;
  counts: Readonly<Record<CoverageState, number>>;
  /** Passages the run looked at in any way (everything above "unread"). */
  covered: number;
  /** covered / total, 0 for an empty snapshot. */
  ratio: number;
}>;

type Ref = { id: string; revision: number };
const key = (value: Ref) => `${value.id}:${value.revision}`;
const rank: Record<CoverageState, number> = { unread: 0, read: 1, extracted: 2, cited: 3 };

/**
 * Derive a ledger from data a run already stores. Pure and read-only: it never changes a plan,
 * a job or a memo, so recording coverage cannot alter how a review or pipeline behaves.
 */
export function buildCoverageLedger(input: {
  snapshot: readonly Ref[];
  /** Passages whose text was returned to the model (Pi range reads). */
  read?: readonly Ref[];
  /** Passages that belonged to a saved extraction window. */
  extracted?: readonly Ref[];
  /** Passages cited by items in the resulting memo. */
  cited?: readonly Ref[];
}): CoverageLedger {
  const state = new Map<string, CoverageState>(input.snapshot.map(value => [key(value), "unread"]));
  const raise = (values: readonly Ref[] | undefined, next: CoverageState) => {
    for (const value of values ?? []) {
      const current = state.get(key(value));
      // Ignore references outside the snapshot, such as a passage edited after the run froze.
      if (current !== undefined && rank[next] > rank[current]) state.set(key(value), next);
    }
  };
  raise(input.read, "read");
  raise(input.extracted, "extracted");
  raise(input.cited, "cited");
  const counts: Record<CoverageState, number> = { unread: 0, read: 0, extracted: 0, cited: 0 };
  const entries = input.snapshot.map(value => {
    const current = state.get(key(value))!;
    counts[current]++;
    return { id: value.id, revision: value.revision, state: current };
  });
  const total = entries.length;
  const covered = total - counts.unread;
  return { entries, total, counts, covered, ratio: total ? covered / total : 0 };
}

type Plan = NonNullable<Meeting["memoAgents"]>[number];
type Pipeline = NonNullable<Meeting["memoPipelines"]>[number];

/** Coverage of a Pi selective review: passages read through local lookups, and those its memo cites. */
export function agentCoverage(meeting: Meeting, plan: Plan): CoverageLedger {
  const memo = plan.memoId ? meeting.memos.find(value => value.id === plan.memoId) : undefined;
  const own = buildCoverageLedger({
    snapshot: plan.snapshot.sourceRefs,
    read: plan.consulted,
    cited: memo?.items.flatMap(item => item.sources),
  });
  // A merged gap-fill memo covers what its base version covered plus what the gap review read.
  const base = plan.baseMemoId ? memoCoverage(meeting, plan.baseMemoId) : undefined;
  // Versions saved before the explicit marker existed are recognised by their label.
  const merged = !!memo && (memo.mergedFromMemoId === plan.baseMemoId || (memo.mergedFromMemoId === undefined && memo.model.includes("merged gap-fill")));
  return base && merged ? unionLedgers(own, base) : own;
}

function unionLedgers(left: CoverageLedger, right: CoverageLedger): CoverageLedger {
  const other = new Map(right.entries.map(entry => [key(entry), entry.state]));
  const pick = (state: CoverageState, extra: CoverageState | undefined) => extra && rank[extra] > rank[state] ? extra : state;
  const entries = left.entries.map(entry => ({ ...entry, state: pick(entry.state, other.get(key(entry))) }));
  const counts: Record<CoverageState, number> = { unread: 0, read: 0, extracted: 0, cited: 0 };
  for (const entry of entries) counts[entry.state]++;
  const total = entries.length;
  const covered = total - counts.unread;
  return { entries, total, counts, covered, ratio: total ? covered / total : 0 };
}

/** Coverage of a chunked pipeline: passages in a saved extraction window, and those the memo cites. */
export function pipelineCoverage(meeting: Meeting, pipeline: Pipeline): CoverageLedger {
  // Older pipelines embed their segments; newer ones keep references that resolve through evidence.
  const snapshot: Ref[] = pipelineSourceSegments(meeting, pipeline).map(({ id, revision }) => ({ id, revision }));
  const owner = new Map(snapshot.map(value => [value.id, value]));
  const memo = pipeline.memoId ? meeting.memos.find(value => value.id === pipeline.memoId) : undefined;
  const refsOf = (ids: readonly string[]) => ids.flatMap(id => owner.get(id) ?? []);
  // A chunk whose request was written to the network was read by the model even if no result was saved.
  const sentSteps = new Set(meeting.jobs
    .filter(job => job.pipelineId === pipeline.id && job.stepIndex !== undefined && job.billing !== "not_submitted")
    .map(job => job.stepIndex));
  return buildCoverageLedger({
    snapshot,
    read: pipeline.chunks.flatMap((ids, index) => sentSteps.has(index) ? refsOf(ids) : []),
    extracted: pipeline.chunks.flatMap((ids, index) => pipeline.results[index] ? refsOf(ids) : []),
    cited: memo?.items.flatMap(item => item.sources),
  });
}

/** Coverage for the run that produced a memo version, when that run is still stored. */
export function memoCoverage(meeting: Meeting, memoId: string): CoverageLedger | undefined {
  const plan = meeting.memoAgents?.find(value => value.memoId === memoId);
  if (plan) return agentCoverage(meeting, plan);
  const pipeline = meeting.memoPipelines?.find(value => value.memoId === memoId);
  try {
    return pipeline ? pipelineCoverage(meeting, pipeline) : undefined;
  } catch {
    // A pipeline whose evidence can no longer be resolved has no trustworthy coverage figure.
    return undefined;
  }
}

export const coveragePercent = (ledger: CoverageLedger) => Math.floor(ledger.ratio * 100);

/** Merged inclusive index ranges, in the given segment order, of the passages a ledger left unread. */
export function unreadRanges(ledger: CoverageLedger, segments: readonly { id: string; revision: number }[]): [number, number][] {
  const unread = new Set(ledger.entries.filter(entry => entry.state === "unread").map(entry => key(entry)));
  const ranges: [number, number][] = [];
  segments.forEach((segment, index) => {
    if (!unread.has(key(segment))) return;
    const last = ranges.at(-1);
    if (last && last[1] === index - 1) last[1] = index;
    else ranges.push([index, index]);
  });
  return ranges;
}
