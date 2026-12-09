import { z } from "zod";
import type { Meeting, Segment } from "./model";

/**
 * Loudness of each recorder input over time, recorded when an online meeting is captured as microphone plus
 * meeting tab. It is acoustic evidence about where a voice came from (this device's microphone or the other
 * participants' audio), shown to a person beside a speaker; it never renames or confirms anyone by itself.
 */
export const SourceActivitySchema = z.object({
  audioSha256: z.string().regex(/^[a-f0-9]{64}$/),
  stepSeconds: z.number().finite().positive().max(10),
  /** One byte per step: sqrt-scaled RMS of the microphone (0..255), base64. */
  mic: z.string().max(8_000_000),
  /** Same for the shared meeting tab. */
  tab: z.string().max(8_000_000),
}).strict();
export type SourceActivity = z.infer<typeof SourceActivitySchema>;

export const ACTIVITY_STEP_SECONDS = 0.25;

/** sqrt scale keeps quiet speech distinguishable in one byte. */
export function quantizeRms(rms: number): number {
  return Math.round(Math.min(1, Math.sqrt(Math.max(0, rms))) * 255);
}
function rmsOf(level: number): number {
  return (level / 255) ** 2;
}

export function encodeLevels(levels: ArrayLike<number>): string {
  let binary = "";
  for (let i = 0; i < levels.length; i++) binary += String.fromCharCode(levels[i]! & 0xff);
  return btoa(binary);
}
export function decodeLevels(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Evidence for the recording that is attached now, or nothing when the recording changed. */
export function recordingSourceActivity(audio: Meeting["audio"]): SourceActivity | undefined {
  const activity = audio?.sourceActivity;
  return activity && audio && activity.audioSha256 === audio.hash ? activity : undefined;
}

/** Below about -50 dBFS a step holds no voice. Uncalibrated, like the acoustic window floor. */
const VOICE_FLOOR_RMS = 0.003;
/** One input must be this much louder (RMS ratio, about 6 dB) for the step to count as coming from it. */
const DOMINANCE_RATIO = 2;

export type SourceShares = { mic: number; tab: number; unclear: number; voicedSeconds: number };

/** Share of a speaker's timed speech in which the microphone or the meeting tab was clearly louder. */
export function speakerSourceShares(activity: SourceActivity, segments: readonly Segment[], speakerId: string): SourceShares | undefined {
  const mic = decodeLevels(activity.mic);
  const tab = decodeLevels(activity.tab);
  const steps = Math.min(mic.length, tab.length);
  const counted = new Set<number>();
  let micSteps = 0;
  let tabSteps = 0;
  let unclear = 0;
  for (const segment of segments) {
    if (segment.start === null || segment.end === null || segment.end <= segment.start) continue;
    // Shared passages say nothing about one person's source.
    if (segment.speakerIds.length !== 1 || segment.speakerIds[0] !== speakerId) continue;
    const first = Math.max(0, Math.floor(segment.start / activity.stepSeconds));
    const last = Math.min(steps - 1, Math.ceil(segment.end / activity.stepSeconds) - 1);
    for (let i = first; i <= last; i++) {
      if (counted.has(i)) continue;
      counted.add(i);
      const m = rmsOf(mic[i]!);
      const t = rmsOf(tab[i]!);
      if (Math.max(m, t) < VOICE_FLOOR_RMS) continue;
      if (m >= t * DOMINANCE_RATIO) micSteps++;
      else if (t >= m * DOMINANCE_RATIO) tabSteps++;
      else unclear++;
    }
  }
  const voiced = micSteps + tabSteps + unclear;
  if (!voiced) return undefined;
  return { mic: micSteps / voiced, tab: tabSteps / voiced, unclear: unclear / voiced, voicedSeconds: voiced * activity.stepSeconds };
}
