/**
 * Pomelo AI credit estimates shown before a paid request. Pomelo bills 700 points per US$1 of provider cost
 * (owner decision 2026-12-04). Per-minute speech prices are the providers' published list prices, checked 2026-12-09;
 * the gateway's actual charge is authoritative and may differ slightly. OpenRouter lists audio models per second of
 * audio (scribe-v2 US$61.11 and gpt-transcribe US$75 per million seconds).
 */
export const POINTS_PER_USD = 700;
const SPEECH_USD_PER_MINUTE: Record<string, number> = {
  "scribe-v2": 0.22 / 60,
  "gpt-transcribe": 0.0045,
  "gpt-4o-transcribe-diarize": 0.006,
  "gpt-4o-transcribe": 0.006,
  "gpt-4o-mini-transcribe": 0.003,
  "whisper-1": 0.006,
};
const bareModel = (model: string) => model.replace(/^[a-z0-9-]+\//i, "").toLowerCase();

/** Estimated points for transcribing `seconds` of audio, or null when the model or duration is unknown. */
export function estimateSpeechPoints(model: string, seconds: number | null | undefined): number | null {
  const rate = SPEECH_USD_PER_MINUTE[bareModel(model)];
  if (rate === undefined || seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  return Math.max(1, Math.ceil((rate * seconds / 60) * POINTS_PER_USD));
}
