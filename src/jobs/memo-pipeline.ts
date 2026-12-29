import { applyStandardMemoResult, completeWithoutSynthesis } from "./standard-memo-result";
import type { MemoTemplate } from "../domain/memo-templates";
import { id, MAX_JOBS, type Meeting, type Job, type MemoItem } from "../domain/model";
import { getMeeting, saveMeeting } from "../storage/repository";
import { checkMemoBackupBudget } from "../storage/backup";
import { generateMemo, ProviderError } from "../providers/api";
import { getKey, type Selection } from "../providers/credentials";
import { canUseVisitorAi } from "../pomelo/visitor-session";
import { memoWindowChars } from "../providers/memo-window";
import { preflightProviderKey } from "../providers/key-check";
import { classifyPaidOutcome, jobFieldsForOutcome, KEY_REJECTED_MESSAGE } from "../domain/billing-outcome";
import {
  adaptiveMergeGroups,
  FactsOverflowError,
  MERGE_ADDED_MESSAGE,
  extractionInput,
  extractionInstructions,
  mergeInput,
  mergeInstructions,
  synthesisSources,
  pipelineMeeting,
  needsMemoBillingReview,
  synthesisInput,
  type MemoPipeline,
} from "../providers/memo-plan";
import { checkpointStandardReceipt, hasPendingAgentReceipt, StandardReceiptSaveError } from "./agent-recovery";

let controller: AbortController | undefined;
let meetingId: string | undefined;
export const pipelineActive = (target?: string) =>
  !!controller && (!target || target === meetingId);
export const cancelPipeline = () => controller?.abort();

/** One confirmed foreground plan; checkpoints never schedule themselves after reload. */
export async function runMemoPipeline(
  m: Meeting,
  selection: Selection,
  proposed: MemoPipeline,
  reviewedRetry = false,
  onCheckpoint?: (m: Meeting) => void,
): Promise<Meeting> {
  if (hasPendingAgentReceipt()) throw new Error("Save or export the unsaved response before another provider request.");
  if (controller)
    throw new Error("Finish the current request before starting another.");
  const key = getKey(selection.provider) || (canUseVisitorAi() ? null : "");
  if (key === "") throw new Error("Add the selected provider key in Settings first.");
  if (
    proposed.sourceRevision !== m.revision ||
    proposed.provider !== selection.provider ||
    proposed.model !== selection.model
  )
    throw new Error(
      "The confirmed memo plan changed. Open the confirmation again.",
    );
  if (
    needsMemoBillingReview(m, { selection, plan: proposed }) &&
    !reviewedRetry
  )
    throw new Error(
      "Review the previous paid outcome before confirming another attempt.",
    );
  controller = new AbortController();
  meetingId = m.id;
  const signal = controller.signal;
  window.dispatchEvent(new Event("memo-processing-changed"));
  const execute = async () => {
    let current = await getMeeting(m.id);
    if (
      !current ||
      current.version !== m.version ||
      current.jobs.some((j) => j.state === "in_flight")
    )
      throw new Error(
        "This meeting changed or has an unfinished request. Reload before submitting.",
      );
    let p = structuredClone(proposed);
    const existing = current.memoPipelines?.find((v) => v.id === p.id);
    if (existing?.state === "completed") return current;
    if (existing) p = structuredClone(existing);
    else
      current = await saveMeeting(await checkMemoBackupBudget({
        ...current,
        schemaVersion: 2,
        memoPipelines: [...(current.memoPipelines ?? []), p],
      }, true));
    const persist = async (update: (value: Meeting) => Meeting, reserveReceipt = false) => {
      const latest = await getMeeting(m.id);
      if (!latest) throw new Error("The meeting was removed while processing.");
      current = await saveMeeting(await checkMemoBackupBudget(update(latest), reserveReceipt));
      onCheckpoint?.(current);
      window.dispatchEvent(new Event("memo-storage-changed"));
    };
    const checkpoint = (value: Meeting) => ({
      ...value,
      memoPipelines: value.memoPipelines!.map((v) => (v.id === p.id ? p : v)),
    });
    // Free pre-send key check so a rejected key never produces a possibly-charged receipt.
    if (key !== null && (await preflightProviderKey(selection.provider, key)).kind === "invalid")
      throw new Error(KEY_REJECTED_MESSAGE);
    // Steps run in order: extraction chunks, then merge groups (long plans only), then one synthesis.
    const extractCount = p.chunks.length;
    const mergeCount = p.merges?.length ?? 0;
    const finalIndex = extractCount + mergeCount;
    for (let index = 0; index <= finalIndex; index++) {
      if (index < extractCount && p.results[index]) continue;
      if (index >= extractCount && index < finalIndex && p.merges![index - extractCount]) continue;
      if (signal.aborted) {
        p.state = "paused";
        await persist(checkpoint);
        throw new Error("Memo plan paused. Saved steps were retained.");
      }
      if (index === finalIndex && synthesisSources(p).every(result => !result?.items.length)) {
        // Nothing was extracted anywhere: record an empty memo without a paid synthesis request.
        const source = pipelineMeeting(m, p);
        await persist(value => completeWithoutSynthesis(value, p.id, source, p.model));
        p = current!.memoPipelines!.find(plan => plan.id === p.id)!;
        break;
      }
      const frozen = pipelineMeeting(m, p);
      const leaf =
        index < extractCount ? extractionInput(m, p, index) : frozen;
      // Validate the entire merge or synthesis payload before recording a submitted attempt.
      let prepared;
      try {
        prepared = index === finalIndex ? synthesisInput(p) : index >= extractCount ? mergeInput(p, index - extractCount) : undefined;
      } catch (error) {
        p.state = "blocked";
        // Saved facts overflow one synthesis request: add merge steps sized from the measured text, keep every
        // saved extraction, and stop so the person confirms the extra requests before anything is sent.
        if (error instanceof FactsOverflowError && index === finalIndex && !p.merges?.length) {
          const groups = adaptiveMergeGroups(p);
          if (groups && m.jobs.length + groups.length + 1 <= MAX_JOBS) {
            p.mergeGroups = groups;
            p.merges = groups.map(() => null);
            await persist(checkpoint);
            throw new Error(MERGE_ADDED_MESSAGE, { cause: error });
          }
        }
        await persist(checkpoint);
        throw error;
      }
      const job: Job = {
        id: id(),
        stage: "memo",
        pipelineId: p.id,
        stepIndex: index,
        state: "in_flight",
        billing: "possibly_charged",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        requestId: null,
        inputRevision: p.sourceRevision,
        provider: p.provider,
        model: p.model,
        outputLanguage: p.outputLanguage ?? "meeting",
        message: `Memo step ${index + 1}/${finalIndex + 1}. Keep this page open.`,
        estimateUsd: null,
      };
      p.state = "running";
      await persist((value) => {
        if (value.jobs.some((j) => j.state === "in_flight"))
          throw new Error("Another tab is processing this meeting.");
        return checkpoint({ ...value, jobs: [...value.jobs, job] });
      }, true);
      let usage: Job["usage"] = null,
        requestId: string | null = null,
        cost: number | null = null;
      const timer = setTimeout(() => controller?.abort(), 9 * 60 * 1000);
      try {
        const memoContext = { source: leaf, template: p.template, prepared };
        const items = await generateMemo(
          leaf,
          key,
          signal,
          (u, r, c) => {
            usage = u;
            requestId = r;
            cost = c;
          },
          selection,
          prepared,
          prepared && index < finalIndex
            ? mergeInstructions()
            : prepared
            ? " Synthesize only the supplied candidate facts and their exact source quotations. Cite candidate item ids in source_segment_ids. Preserve contradictions and uncertainty; these candidates are not human-verified. Never resolve a conflict by guessing."
            : extractionInstructions(p),
          p.outputLanguage ?? "meeting",
          p.template,
          body => checkpointStandardReceipt(m.id, job, body, memoContext),
          memoWindowChars(selection.model),
        );
        await persist((value) => {
          const result = applyStandardMemoResult(value, job, memoContext, items);
          p = result.memoPipelines!.find(plan => plan.id === p.id)!;
          return {
            ...result,
            jobs: value.jobs.map((j) =>
              j.id === job.id
                ? {
                    ...j,
                    ...jobFieldsForOutcome("completed", cost !== null),
                    usage,
                    requestId,
                    reportedCostUsd: cost,
                    updatedAt: new Date().toISOString(),
                    message: `Saved memo step ${index + 1}/${finalIndex + 1}.`,
                  }
                : j,
            ),
          };
        });
      } catch (error) {
        if (error instanceof StandardReceiptSaveError) throw error;
        p.state = "blocked";
        const uncertain = !(error instanceof ProviderError) || error.uncertain;
        const sent = key !== null || !(error instanceof ProviderError) || error.uncertain || error.submitted || error.charged;
        // Do not persist an in-memory result when its atomic save failed.
        const saved = await getMeeting(m.id);
        const persisted = saved?.memoPipelines?.find((v) => v.id === p.id);
        if (persisted) p = { ...persisted, state: "blocked" };
        await persist((value) =>
          checkpoint({
            ...value,
            jobs: value.jobs.map((j) =>
              j.id === job.id
                ? {
                    ...j,
                    ...jobFieldsForOutcome(classifyPaidOutcome({ sent, successful: false, keyRejected: false, definiteFailure: !uncertain }), cost !== null),
                    usage,
                    requestId,
                    reportedCostUsd: cost,
                    updatedAt: new Date().toISOString(),
                    message: key === null && error instanceof ProviderError ? error.message :
                      "Memo plan stopped. Review this attempt and provider billing before a new generation.",
                  }
                : j,
            ),
          }),
        );
        throw error;
      } finally {
        clearTimeout(timer);
      }
    }
    return current!;
  };
  try {
    if (navigator.locks)
      return await navigator.locks.request(
        `meeting-memo-job:${m.id}`,
        { ifAvailable: true },
        (lock) => {
          if (!lock) throw new Error("Another tab is processing this meeting.");
          return execute();
        },
      );
    return await execute();
  } finally {
    controller = undefined;
    meetingId = undefined;
    window.dispatchEvent(new Event("memo-processing-changed"));
  }
}

/** Resume only saved successes; a prior submitted failure needs a separately confirmed generation. */
export function resumablePipeline(
  m: Meeting,
  selection: Selection,
  includeFailures = false,
  template?: MemoTemplate,
): MemoPipeline | undefined {
  return [...(m.memoPipelines ?? [])]
    .reverse()
    .find(
      (p) =>
        (p.template ?? "decision") === (template ?? "decision") &&
        p.state !== "completed" &&
        (includeFailures || p.state !== "blocked") &&
        p.sourceRevision === m.revision &&
        p.provider === selection.provider &&
        p.model === selection.model &&
        (includeFailures ||
          !m.jobs.some(
            (j) => j.pipelineId === p.id && j.state !== "completed",
          )),
    );
}

export function extractionItems(p: MemoPipeline): MemoItem[] {
  return p.results.flatMap((r) => r?.items ?? []);
}
