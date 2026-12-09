import { createMeeting, type Meeting } from "../domain/model";
import { saveMeeting, trackMeetingOperation, clearDeletedMeetingWriteFailure } from "../storage/repository";
import { inspectAudio } from "../audio/files";
import { attachLongAudio, checkCapacity, requestPersistence } from "../storage/long-audio-store";
import { markTranscribeAfterSave } from "./recording-handoff";
import { adoptPartSpeech, type LivePartTranscriber } from "../jobs/live-part-speech";
import { highlightsFromMarks } from "../domain/highlights";
import { encodeLevels, type SourceActivity } from "../domain/source-activity";
import { assembleRecordingParts, deleteRecording, extensionFor, recordingFileName, type AssembledRecording, type RecordingSession } from "../audio/recorder";

/** Above this a single file cannot go to the provider in one request. */
const SINGLE_REQUEST_LIMIT = 24_000_000;
/** Browsers record Opus and AAC at 48 kHz; the value only labels the manifest. */
const RECORDING_SAMPLE_RATE = 48_000;

/** Microphone-versus-tab loudness, bound to the recording it describes. */
function sourceActivityFor(session: RecordingSession, audioSha256: string): { sourceActivity?: SourceActivity } {
  const activity = session.activity;
  if (!activity?.mic.length) return {};
  return { sourceActivity: { audioSha256, stepSeconds: activity.stepSeconds, mic: encodeLevels(activity.mic), tab: encodeLevels(activity.tab) } };
}

/** Several parts become a chunked recording: each part is already a whole file, so no lead-in is needed. */
async function attachParts(recording: AssembledRecording, meeting: Meeting): Promise<Meeting> {
  const { session, type, parts } = recording;
  const format = extensionFor(type) === "webm" ? "webm" : "mp4";
  const totalBytes = parts.reduce((sum, part) => sum + part.blob.size, 0);
  const capacity = await checkCapacity(totalBytes * 2);
  if (capacity.ok === false) throw new Error(capacity.message);
  await requestPersistence();
  // Parts follow each other on the pause-free timeline; rounding keeps the manifest's own sums exact.
  let start = 0;
  const chunks = parts.map((part, index) => {
    const ownDurationSeconds = Math.round(part.durationSeconds * 1000) / 1000;
    const meta = { index, ownStartSeconds: start, ownDurationSeconds, leadInSeconds: 0 };
    start = Math.round((start + ownDurationSeconds) * 1000) / 1000;
    return { meta, read: async () => part.blob };
  });
  const totalSeconds = start;
  return attachLongAudio(
    { meetingId: meeting.id, format, mimeType: type, totalSeconds, sampleRate: RECORDING_SAMPLE_RATE, chunks },
    meeting,
    (manifest) => ({
      name: recordingFileName(session.startedAt, session.mimeType),
      type,
      size: totalBytes,
      duration: manifest.totalSeconds,
      hash: manifest.manifestSha256,
      present: true,
      chunked: {
        format,
        chunkCount: manifest.chunks.length,
        totalSeconds: manifest.totalSeconds,
        manifestSha256: manifest.manifestSha256,
      },
      ...sourceActivityFor(session, manifest.manifestSha256),
      ...highlightsFromMarks(session.marks),
    }),
  );
}

/** Turns a finished (or recovered) recording into a meeting, then removes the recorder's working copy. */
/** live: the transcriber used while recording; its requests finish before the parts are handed over. */
export async function saveRecordingAsMeeting(session: RecordingSession, fallbackTitle: string, live?: LivePartTranscriber): Promise<Meeting> {
  await live?.settled();
  const recording = await assembleRecordingParts(session.id);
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
      const only = recording.parts.length === 1 ? recording.parts[0]! : undefined;
      if (!only || only.blob.size > SINGLE_REQUEST_LIMIT) {
        saved = await attachParts(recording, meeting);
        return;
      }
      const file = new File([only.blob], recordingFileName(session.startedAt, session.mimeType), {
        type: recording.type,
        lastModified: session.lastWriteAt,
      });
      const info = await inspectAudio(file);
      meeting.audio = { ...info, ...sourceActivityFor(recording.session, info.hash), ...highlightsFromMarks(recording.session.marks) };
      saved = await saveMeeting(meeting, file);
    });
  } catch (error) {
    await clearDeletedMeetingWriteFailure(meeting.id).catch(() => undefined);
    throw error;
  }
  if (!saved) throw new Error("The recording could not be saved as a meeting.");
  // Results paid for while recording belong to the new meeting before the recorder copy goes away.
  saved = await adoptPartSpeech(saved, session.id);
  // The meeting now owns its own copy of the audio; the recorder's chunks are no longer needed.
  await deleteRecording(session.id).catch(() => undefined);
  markTranscribeAfterSave(saved.id);
  return saved;
}
