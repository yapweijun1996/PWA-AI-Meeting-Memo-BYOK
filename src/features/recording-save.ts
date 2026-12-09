import { createMeeting, type Meeting } from "../domain/model";
import { saveMeeting, trackMeetingOperation, clearDeletedMeetingWriteFailure } from "../storage/repository";
import { inspectAudio } from "../audio/files";
import { attachLongRecording, isLongRecordingCandidate } from "../audio/long-import";
import { assembleRecording, deleteRecording, type RecordingSession } from "../audio/recorder";

/** Turns a finished (or recovered) recording into a meeting, then removes the recorder's working copy. */
export async function saveRecordingAsMeeting(session: RecordingSession, fallbackTitle: string): Promise<Meeting> {
  const file = await assembleRecording(session.id);
  const started = new Date(session.startedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const meeting = createMeeting({
    title: session.title.trim() || fallbackTitle,
    date: `${started.getFullYear()}-${pad(started.getMonth() + 1)}-${pad(started.getDate())}`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  });
  let saved: Meeting | undefined;
  try {
    await trackMeetingOperation(meeting.id, async () => {
      if (isLongRecordingCandidate(file)) {
        saved = (await attachLongRecording(file, meeting)).meeting;
        return;
      }
      meeting.audio = await inspectAudio(file);
      saved = await saveMeeting(meeting, file);
    });
  } catch (error) {
    await clearDeletedMeetingWriteFailure(meeting.id).catch(() => undefined);
    throw error;
  }
  if (!saved) throw new Error("The recording could not be saved as a meeting.");
  // The meeting now owns its own copy of the audio; the recorder's chunks are no longer needed.
  await deleteRecording(session.id).catch(() => undefined);
  return saved;
}
