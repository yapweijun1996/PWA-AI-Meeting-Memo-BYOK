import { deviceSpans, levelEnvelope, planBestChannel, refineLagSteps } from "./merge-plan";
import type { BestChannelOptions, ChannelChoice, TimelineSpan } from "./merge-plan";
import type { RecordingSessionApi, SessionPart } from "./session-api";

export type DecodedEnvelope = { levels: readonly number[]; durationMs: number };
export type PartDecoder = (blob: Blob, part: Readonly<SessionPart>, stepMs: number) => Promise<DecodedEnvelope>;
export type EnvelopePart = { part: Readonly<SessionPart>; envelope: DecodedEnvelope };
export type PartReference = {
  /** Original metadata, including content identity and format. */
  part: Readonly<SessionPart>;
  /** Half-open meeting interval, relative to timelineOriginServerMs. */
  startMs: number;
  endMs: number;
  /** Half-open decoded time range within the existing part; never byte offsets. */
  offsetStartMs: number;
  offsetEndMs: number;
};
export type TranscriptionSegment = ChannelChoice & { parts: PartReference[] };
export type HostMergeOptions = Omit<BestChannelOptions, "stepMs"> & {
  hostDeviceId: string;
  stepMs?: number;
  maxLagMs?: number;
  /** Bounds correlation work per device. Default: 2,000 steps; maximum: 10,000. */
  alignmentWindowSteps?: number;
  /** Additional residual corrections only. Upload timestamps already include measured clock offsets. */
  clockCorrectionsMs?: ReadonlyMap<string, number>;
  /** Bounds the aggregate device timeline grid, including empty intervals. Default: 1,000,000 cells. */
  maxEnvelopeCells?: number;
};
export type HostMergePlan = {
  sessionId: string;
  hostDeviceId: string;
  timelineOriginServerMs: number | null;
  alignments: { deviceId: string; clockCorrectionMs: number; acousticLagMs: number; score: number | null }[];
  spans: TimelineSpan[];
  segments: ChannelChoice[];
  transcriptionPlan: TranscriptionSegment[];
};

/** Decode only: no playback, rendering, encoding, upload or paid request. Stereo phase cannot cancel RMS. */
export const decodePartEnvelope: PartDecoder = async (blob, _part, stepMs) => {
  if (typeof OfflineAudioContext === "undefined") throw new Error("Offline audio decoding is unavailable in this browser.");
  const context = new OfflineAudioContext(1, 1, 48_000);
  const audio = await context.decodeAudioData(await blob.arrayBuffer());
  const levels: number[] = [];
  for (let channel = 0; channel < audio.numberOfChannels; channel += 1) {
    const channelLevels = levelEnvelope(audio.getChannelData(channel), audio.sampleRate, stepMs);
    channelLevels.forEach((level, index) => { levels[index] = (levels[index] ?? 0) + level * level / audio.numberOfChannels; });
  }
  return { levels: levels.map(Math.sqrt), durationMs: audio.length / audio.sampleRate * 1000 };
};

type Window = EnvelopePart & { start: number; end: number; sourceStart: number };

function settings(options: HostMergeOptions) {
  const stepMs = options.stepMs ?? 100;
  const maxLagMs = options.maxLagMs ?? 500;
  const maxCells = options.maxEnvelopeCells ?? 1_000_000;
  const alignmentWindowSteps = options.alignmentWindowSteps ?? 2000;
  if (!options.hostDeviceId || !Number.isSafeInteger(stepMs) || stepMs <= 0
    || !Number.isSafeInteger(alignmentWindowSteps) || alignmentWindowSteps < 3 || alignmentWindowSteps > 10000
    || !Number.isFinite(maxLagMs) || maxLagMs < 0 || !Number.isSafeInteger(maxCells) || maxCells <= 0
    || (options.holdMs !== undefined && (!Number.isFinite(options.holdMs) || options.holdMs < 0))
    || (options.switchRatio !== undefined && (!Number.isFinite(options.switchRatio) || options.switchRatio <= 0))
    || (options.floor !== undefined && (!Number.isFinite(options.floor) || options.floor < 0))) {
    throw new Error("Invalid host merge options.");
  }
  for (const correction of options.clockCorrectionsMs?.values() ?? []) {
    if (!Number.isFinite(correction)) throw new Error("Invalid clock correction.");
  }
  if (Math.floor(maxLagMs / stepMs) * 2 + 1 > alignmentWindowSteps) throw new Error("Lag exceeds the alignment window.");
  return { stepMs, maxLagMs, maxCells, alignmentWindowSteps };
}

function validateParts(parts: readonly Readonly<SessionPart>[]) {
  const keys = new Set<string>();
  for (const part of parts) {
    const key = JSON.stringify([part.deviceId, part.index]);
    if (!part.deviceId || !Number.isSafeInteger(part.index) || part.index < 0
      || !Number.isFinite(part.startedAtServerMs) || !Number.isFinite(part.durationMs) || part.durationMs <= 0
      || !Number.isFinite(part.startedAtServerMs + part.durationMs) || keys.has(key)) {
      throw new Error("Invalid or duplicate session part.");
    }
    keys.add(key);
  }
}

function checkGrid(windows: readonly Window[], stepMs: number, maxCells: number) {
  const origin = windows.reduce((min, w) => Math.min(min, w.start), Infinity);
  const end = windows.reduce((max, w) => Math.max(max, w.end), -Infinity);
  const devices = new Set(windows.map((w) => w.part.deviceId)).size;
  const steps = Math.ceil((end - origin) / stepMs);
  if (windows.length && (!Number.isSafeInteger(steps) || steps <= 0 || devices * steps > maxCells)) throw new Error("Session exceeds the host merge envelope grid limit.");
  return { origin, steps };
}

/** Earlier-starting parts own overlaps; equal starts use the lower part index. Gaps stay gaps. */
function ownedWindows(parts: readonly EnvelopePart[], corrections: ReadonlyMap<string, number>): Window[] {
  const windows = parts.map((entry) => {
    const start = entry.part.startedAtServerMs + (corrections.get(entry.part.deviceId) ?? 0);
    return { ...entry, sourceStart: start, start, end: start + Math.min(entry.part.durationMs, entry.envelope.durationMs) };
  }).sort((a, b) => a.part.deviceId.localeCompare(b.part.deviceId) || a.start - b.start || a.part.index - b.part.index);
  const ends = new Map<string, number>();
  const owned: Window[] = [];
  for (const window of windows) {
    const start = Math.max(window.start, ends.get(window.part.deviceId) ?? -Infinity);
    if (start < window.end) {
      owned.push({ ...window, start });
      ends.set(window.part.deviceId, window.end);
    }
  }
  return owned;
}

function grid(windows: readonly Window[], stepMs: number, maxCells: number) {
  const { origin, steps } = checkGrid(windows, stepMs, maxCells);
  const envelopes = new Map<string, (number | null)[]>();
  for (const window of windows) {
    let levels = envelopes.get(window.part.deviceId);
    if (!levels) {
      levels = Array<number | null>(steps).fill(null);
      envelopes.set(window.part.deviceId, levels);
    }
    for (let i = Math.floor((window.start - origin) / stepMs); i < Math.ceil((window.end - origin) / stepMs); i += 1) {
      const time = Math.max(window.start, origin + i * stepMs);
      const level = window.envelope.levels[Math.floor((time - window.sourceStart) / stepMs)]!;
      // Only used for coarse selection/alignment. Exact availability is restored below.
      levels[i] = Math.max(levels[i] ?? 0, level);
    }
  }
  return { origin, envelopes };
}

function refine(reference: readonly (number | null)[], other: readonly (number | null)[], maxLag: number, windowSteps: number) {
  // Compare a contiguous shared interval, never padded silence or concatenated gaps.
  let start = 0;
  let bestStart = 0;
  let bestEnd = 0;
  for (let i = 0; i <= reference.length; i += 1) {
    if (i === reference.length || reference[i] == null || other[i] == null) {
      if (i - start > bestEnd - bestStart) { bestStart = start; bestEnd = i; }
      start = i + 1;
    }
  }
  if (bestEnd - bestStart < Math.max(3, maxLag * 2 + 1)) return null;
  const end = Math.min(bestEnd, bestStart + windowSteps);
  return refineLagSteps(reference.slice(bestStart, end) as number[], other.slice(bestStart, end) as number[], maxLag);
}

/** Pure planner. All returned times are half-open; every available instant has at most one source reference. */
export function planHostMerge(sessionId: string, parts: readonly EnvelopePart[], options: HostMergeOptions): HostMergePlan {
  const { stepMs, maxLagMs, maxCells, alignmentWindowSteps } = settings(options);
  validateParts(parts.map((entry) => entry.part));
  for (const { envelope } of parts) {
    if (!Number.isFinite(envelope.durationMs) || envelope.durationMs <= 0
      || envelope.levels.length !== Math.ceil(envelope.durationMs / stepMs)
      || envelope.levels.some((level) => !Number.isFinite(level) || level < 0)) throw new Error("Invalid decoded level envelope.");
  }
  const result: HostMergePlan = { sessionId, hostDeviceId: options.hostDeviceId, timelineOriginServerMs: null, alignments: [], spans: [], segments: [], transcriptionPlan: [] };
  if (!parts.length) return result;
  if (!parts.some(({ part }) => part.deviceId === options.hostDeviceId)) throw new Error("The host has no recording parts for alignment.");
  const corrections = new Map(options.clockCorrectionsMs);
  const coarse = grid(ownedWindows(parts, corrections), stepMs, maxCells);
  const reference = coarse.envelopes.get(options.hostDeviceId)!;
  for (const deviceId of [...coarse.envelopes.keys()].sort()) {
    const clockCorrectionMs = corrections.get(deviceId) ?? 0;
    const match = deviceId === options.hostDeviceId || maxLagMs < stepMs ? null
      : refine(reference, coarse.envelopes.get(deviceId)!, Math.floor(maxLagMs / stepMs), alignmentWindowSteps);
    const acousticLagMs = (match?.lag ?? 0) * stepMs;
    corrections.set(deviceId, clockCorrectionMs + acousticLagMs);
    result.alignments.push({ deviceId, clockCorrectionMs, acousticLagMs, score: match?.score ?? null });
  }
  const windows = ownedWindows(parts, corrections);
  const { origin, envelopes } = grid(windows, stepMs, maxCells);
  result.timelineOriginServerMs = origin;
  result.spans = deviceSpans(windows.map((w) => ({ ...w.part, startedAtServerMs: w.start - origin, durationMs: w.end - w.start })), 0);
  const choices = planBestChannel(envelopes, { ...options, stepMs });
  const boundaries = [...new Set([
    ...windows.flatMap((w) => [w.start - origin, w.end - origin]),
    ...choices.flatMap((choice) => [choice.startMs, choice.endMs]),
  ])].sort((a, b) => a - b);
  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const startMs = boundaries[i]!;
    const endMs = boundaries[i + 1]!;
    const midpoint = (startMs + endMs) / 2;
    const present = windows.filter((w) => w.start - origin <= startMs && w.end - origin >= endMs);
    if (!present.length) continue;
    const preferred = choices.find((choice) => choice.startMs <= midpoint && midpoint < choice.endMs)?.deviceId;
    // Partial grid cells may contain disjoint device coverage. Fill only from an actually present source.
    const selected = present.find((w) => w.part.deviceId === preferred) ?? present.reduce((best, w) => {
      const level = (item: Window) => item.envelope.levels[Math.floor((origin + midpoint - item.sourceStart) / stepMs)]!;
      return level(w) > level(best) ? w : best;
    });
    const offsetStartMs = origin + startMs - selected.sourceStart;
    const offsetEndMs = origin + endMs - selected.sourceStart;
    const last = result.transcriptionPlan.at(-1);
    const segment = last?.deviceId === selected.part.deviceId && last.endMs === startMs ? last
      : { deviceId: selected.part.deviceId, startMs, endMs, parts: [] };
    if (segment !== last) result.transcriptionPlan.push(segment);
    segment.endMs = endMs;
    const previous = segment.parts.at(-1);
    if (previous?.part.index === selected.part.index && previous.endMs === startMs) {
      previous.endMs = endMs;
      previous.offsetEndMs = offsetEndMs;
    } else segment.parts.push({ part: { ...selected.part }, startMs, endMs, offsetStartMs, offsetEndMs });
  }
  result.segments = result.transcriptionPlan.map(({ deviceId, startMs, endMs }) => ({ deviceId, startMs, endMs }));
  return result;
}

/** MOCK-only orchestration. Decode sequentially so PCM/blobs for the whole meeting are never retained. */
export async function buildHostMergePlan(sessionId: string, api: RecordingSessionApi, options: HostMergeOptions, decode: PartDecoder = decodePartEnvelope): Promise<HostMergePlan> {
  if (api.kind !== "mock") throw new Error("Host merge is available only with the mock session API.");
  const { stepMs, maxCells } = settings(options);
  const metadata = (await api.listParts(sessionId)).map((part) => ({ ...part }));
  validateParts(metadata);
  // Reject an oversized timeline before downloading or decoding audio.
  checkGrid(metadata.map((part) => {
    const start = part.startedAtServerMs + (options.clockCorrectionsMs?.get(part.deviceId) ?? 0);
    return { part, envelope: { levels: [], durationMs: part.durationMs }, sourceStart: start, start, end: start + part.durationMs };
  }), stepMs, maxCells);
  const parts: EnvelopePart[] = [];
  for (const part of metadata) {
    const blob = await api.downloadPart(sessionId, part.deviceId, part.index);
    parts.push({ part, envelope: await decode(blob, part, stepMs) });
  }
  return planHostMerge(sessionId, parts, options);
}
