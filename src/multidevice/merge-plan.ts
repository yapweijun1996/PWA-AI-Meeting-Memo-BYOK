// Planning the merge of several devices' recordings of one meeting (pure functions, no audio decoding here).
// Each device sends parts stamped with the server clock; the plan says, for every moment, which device's audio the
// transcription should use ("best channel": one transcript, one charge). Signal levels decide, never text.

export type DevicePart = { deviceId: string; index: number; startedAtServerMs: number; durationMs: number };

export type TimelineSpan = { deviceId: string; startMs: number; endMs: number };

/** Where each device has audio on the shared (server) timeline, merged across its consecutive parts. */
export function deviceSpans(parts: readonly DevicePart[], joinGapMs = 1500): TimelineSpan[] {
  const byDevice = new Map<string, DevicePart[]>();
  for (const part of parts) byDevice.set(part.deviceId, [...(byDevice.get(part.deviceId) ?? []), part]);
  const spans: TimelineSpan[] = [];
  for (const [deviceId, list] of byDevice) {
    const sorted = [...list].sort((a, b) => a.startedAtServerMs - b.startedAtServerMs);
    let current: TimelineSpan | undefined;
    for (const part of sorted) {
      const startMs = part.startedAtServerMs;
      const endMs = startMs + part.durationMs;
      if (current && startMs - current.endMs <= joinGapMs) current.endMs = Math.max(current.endMs, endMs);
      else {
        if (current) spans.push(current);
        current = { deviceId, startMs, endMs };
      }
    }
    if (current) spans.push(current);
  }
  return spans.sort((a, b) => a.startMs - b.startMs || a.deviceId.localeCompare(b.deviceId));
}

/** RMS per step, in the same 0-1 scale as the samples. */
export function levelEnvelope(samples: Float32Array, sampleRate: number, stepMs: number): number[] {
  const stepSamples = Math.max(1, Math.round((sampleRate * stepMs) / 1000));
  const levels: number[] = [];
  for (let at = 0; at < samples.length; at += stepSamples) {
    const end = Math.min(samples.length, at + stepSamples);
    let sum = 0;
    for (let i = at; i < end; i += 1) sum += samples[i]! * samples[i]!;
    levels.push(Math.sqrt(sum / (end - at)));
  }
  return levels;
}

/**
 * How many steps `other` should be shifted later (negative: earlier) to line up with `reference`, from their level
 * envelopes. Server-clock stamps are good to tens of milliseconds; this removes what is left (a few hundred ms)
 * when both devices heard the same room. Returns null when there is too little structure to trust the result.
 */
export function refineLagSteps(reference: readonly number[], other: readonly number[], maxLagSteps: number): { lag: number; score: number } | null {
  const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
  const a = reference.map((v) => v - mean(reference));
  const b = other.map((v) => v - mean(other));
  const energyA = Math.sqrt(a.reduce((s, v) => s + v * v, 0));
  const energyB = Math.sqrt(b.reduce((s, v) => s + v * v, 0));
  if (energyA < 1e-6 || energyB < 1e-6) return null;
  let best = { lag: 0, score: -Infinity };
  let second = -Infinity;
  for (let lag = -maxLagSteps; lag <= maxLagSteps; lag += 1) {
    let dot = 0;
    for (let i = 0; i < a.length; i += 1) {
      const j = i - lag;
      if (j >= 0 && j < b.length) dot += a[i]! * b[j]!;
    }
    const score = dot / (energyA * energyB);
    if (score > best.score) {
      second = Math.max(second, best.score);
      best = { lag, score };
    } else second = Math.max(second, score);
  }
  // A weak or ambiguous peak means the two recordings do not share enough sound: keep the server-clock alignment.
  if (best.score < 0.4 || best.score - second < 0.05) return null;
  return best;
}

export type ChannelChoice = { deviceId: string; startMs: number; endMs: number };

export type BestChannelOptions = {
  /** Width of one level step. */
  stepMs: number;
  /** A device must beat the current one by this factor to take over. */
  switchRatio?: number;
  /** Never switch again within this long of the last switch. */
  holdMs?: number;
  /** Below this level a step counts as silence for every device. */
  floor?: number;
};

/**
 * Chooses one device per moment from per-device level envelopes (all starting at timeline start 0, same stepMs; null
 * where a device has no audio). Switching has hysteresis so the chosen audio does not hop between phones mid-sentence.
 */
export function planBestChannel(envelopes: ReadonlyMap<string, readonly (number | null)[]>, options: BestChannelOptions): ChannelChoice[] {
  const { stepMs, switchRatio = 1.6, holdMs = 3000, floor = 0.003 } = options;
  const devices = [...envelopes.keys()].sort();
  const steps = Math.max(0, ...devices.map((d) => envelopes.get(d)!.length));
  const choices: ChannelChoice[] = [];
  let current: string | undefined;
  let lastSwitchStep = -Infinity;
  for (let step = 0; step < steps; step += 1) {
    const levels = devices.map((d) => ({ deviceId: d, level: envelopes.get(d)![step] ?? null }));
    const present = levels.filter((l): l is { deviceId: string; level: number } => l.level !== null);
    if (!present.length) {
      current = undefined;
      continue;
    }
    const loudest = present.reduce((best, l) => (l.level > best.level ? l : best));
    const holding = current !== undefined ? present.find((l) => l.deviceId === current) : undefined;
    let pick = holding?.deviceId ?? loudest.deviceId;
    if (holding && loudest.deviceId !== holding.deviceId && loudest.level >= floor
      && loudest.level > holding.level * switchRatio && (step - lastSwitchStep) * stepMs >= holdMs) pick = loudest.deviceId;
    if (pick !== current) {
      // The hold also protects a device that has only just been chosen (after a gap, or at the very start).
      lastSwitchStep = step;
      current = pick;
    }
    const startMs = step * stepMs;
    const last = choices[choices.length - 1];
    if (last && last.deviceId === pick && last.endMs === startMs) last.endMs = startMs + stepMs;
    else choices.push({ deviceId: pick, startMs, endMs: startMs + stepMs });
  }
  return choices;
}
