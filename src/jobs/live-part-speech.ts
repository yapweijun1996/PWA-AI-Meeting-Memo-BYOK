// Transcription while recording: each finished recorder part is sent once, one at a time, and the result is kept
// with the recording. Saving the recording hands completed results to the meeting's chunked run (see
// adoptPartSpeech), so a part is never paid for twice. Nothing here retries a request.
import type { Job, Meeting } from "../domain/model";
import { id } from "../domain/model";
import { ProviderError, transcribe, type NormalizedSpeech } from "../providers/api";
import { getKey, getSpeechEstimate, type Selection } from "../providers/credentials";
import { assembleFinishedPart, listPartSpeech, putPartSpeech, type PartSpeechRecord } from "../audio/recorder";
import { putChunkSpeech } from "../storage/chunk-speech-store";
import { getLongAudioManifest } from "../storage/long-audio-store";
import { saveMeeting } from "../storage/repository";

export type LiveSpeechStatus = { done: number; running: number | null; queued: number; problems: number };

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class LivePartTranscriber {
  private chain: Promise<void> = Promise.resolve();
  private readonly controller = new AbortController();
  private state: LiveSpeechStatus = { done: 0, running: null, queued: 0, problems: 0 };

  constructor(
    private readonly sessionId: string,
    private readonly selection: Selection,
    private readonly onChange: () => void,
  ) {}

  status(): LiveSpeechStatus {
    return { ...this.state };
  }

  /** Queue a finished part. Parts go one at a time so a slow request never overlaps the next. */
  enqueue(part: number) {
    this.state.queued += 1;
    this.onChange();
    this.chain = this.chain.then(() => this.send(part)).catch(() => undefined);
  }

  /** Resolves when every queued part has an outcome. */
  settled(): Promise<void> {
    return this.chain;
  }

  /** Discarding a recording stops a request in progress; its outcome stays unknown and is never resubmitted. */
  abort() {
    this.controller.abort();
  }

  private async send(part: number) {
    this.state.queued -= 1;
    this.state.running = part;
    this.onChange();
    try {
      const record = await transcribePart(this.sessionId, part, this.selection, this.controller.signal);
      if (record?.state === "completed") this.state.done += 1;
      else if (record) this.state.problems += 1;
    } finally {
      this.state.running = null;
      this.onChange();
    }
  }
}

/** Sends one finished part. The "submitted" record is written before the request, so a closed tab leaves evidence. */
export async function transcribePart(sessionId: string, part: number, selection: Selection, signal: AbortSignal): Promise<PartSpeechRecord | undefined> {
  if ((await listPartSpeech(sessionId)).some((r) => r.part === part)) return undefined;
  const file = await assembleFinishedPart(sessionId, part);
  if (!file) return undefined;
  const now = new Date().toISOString();
  const base: PartSpeechRecord = {
    sessionId,
    part,
    sha256: await sha256Hex(file.blob),
    durationSeconds: file.durationSeconds,
    provider: selection.provider,
    model: selection.model,
    state: "submitted",
    billing: "possibly_charged",
    requestId: null,
    usage: null,
    reportedCostUsd: null,
    estimateUsd: getSpeechEstimate(file.durationSeconds)?.amount ?? null,
    message: "Sent while recording.",
    createdAt: now,
    updatedAt: now,
  };
  await putPartSpeech(base);
  let accountingData: { usage: PartSpeechRecord["usage"]; requestId: string | null; cost: number | null } | undefined;
  let record: PartSpeechRecord;
  try {
    const speech = await transcribe(
      file.blob,
      getKey(selection.provider),
      signal,
      selection,
      `recording-${String(part + 1).padStart(4, "0")}.${file.extension}`,
      (account) => { accountingData = account; },
    );
    record = {
      ...base,
      state: "completed",
      billing: accountingData?.cost == null ? "possibly_charged" : "provider_reported",
      speech,
      requestId: accountingData?.requestId ?? speech.requestId,
      usage: accountingData?.usage ?? null,
      reportedCostUsd: accountingData?.cost ?? null,
      message: "Transcribed while recording.",
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    const failure = error instanceof ProviderError ? error : new ProviderError("Completion could not be confirmed.", true);
    record = {
      ...base,
      state: failure.uncertain ? "outcome_unknown" : failure.submitted ? "failed" : "failed_before_send",
      billing: accountingData?.cost != null ? "provider_reported" : failure.uncertain || failure.charged || failure.submitted ? "possibly_charged" : "not_submitted",
      requestId: accountingData?.requestId ?? null,
      usage: accountingData?.usage ?? null,
      reportedCostUsd: accountingData?.cost ?? null,
      message: failure.message.slice(0, 1000),
      updatedAt: new Date().toISOString(),
    };
  }
  await putPartSpeech(record);
  return record;
}

/**
 * Gives a newly saved chunked meeting the results paid for while recording. A result is used only for the chunk whose
 * stored bytes have the same SHA-256. Every request that may have been charged is listed in the meeting's jobs; an
 * unknown outcome blocks that chunk until the person reviews it, exactly like an interrupted chunked run.
 */
export async function adoptPartSpeech(meeting: Meeting, sessionId: string): Promise<Meeting> {
  const records = await listPartSpeech(sessionId);
  if (!records.length) return meeting;
  const manifest = meeting.audio?.chunked ? await getLongAudioManifest(meeting.id) : undefined;
  const jobs: Job[] = [];
  for (const record of records) {
    if (record.state === "failed_before_send") continue;
    const chunk = manifest?.chunks.find((c) => c.sha256 === record.sha256);
    const completed = record.state === "completed" && chunk !== undefined && record.speech !== undefined;
    if (completed) await putChunkSpeech(meeting.id, chunk.index, record.speech as NormalizedSpeech);
    const state: Job["state"] = completed
      ? "completed"
      : record.state === "completed"
        ? "failed"
        : record.state === "submitted" ? "outcome_unknown" : record.state;
    jobs.push({
      id: id(),
      stage: "speech",
      state,
      billing: record.billing,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      requestId: record.requestId,
      usage: record.usage,
      estimateUsd: record.estimateUsd,
      provider: record.provider,
      model: record.model,
      reportedCostUsd: record.reportedCostUsd,
      inputRevision: meeting.revision,
      message: (completed
        ? "Transcribed while recording; no new request is needed for this part."
        : record.state === "completed"
          ? "Transcribed while recording, but the saved part no longer matches; the result was not used."
          : record.state === "submitted"
            ? "Sent while recording; the page closed before the outcome arrived. Review billing before sending this part again."
            : `Sent while recording: ${record.message}`).slice(0, 1000),
      ...(chunk && manifest ? { chunk: { index: chunk.index, total: manifest.chunks.length } } : {}),
    });
  }
  if (!jobs.length) return meeting;
  return saveMeeting({ ...meeting, jobs: [...meeting.jobs, ...jobs] });
}
