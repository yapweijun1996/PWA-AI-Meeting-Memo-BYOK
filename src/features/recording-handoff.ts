/**
 * Hands a freshly saved in-app recording to its meeting page so the transcription
 * confirmation opens by itself. Nothing is sent to a provider here: the person still
 * reviews the cost and confirms in the usual dialog.
 */
const pending = new Set<string>();

export function markTranscribeAfterSave(meetingId: string) {
  pending.add(meetingId);
}

/** True once per marked meeting; later calls return false. */
export function takeTranscribeAfterSave(meetingId: string) {
  return pending.delete(meetingId);
}
