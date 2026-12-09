# In-app recording (P1, single device)

Design: Pomelo project artifact "Memo 会议录音设计" (v0.1, 2026-12-09). Owner chose all recommendations; P1 shipped first.

## What it does

- **Record meeting** (sidebar and library header) opens the recorder. The user confirms everyone knows about the recording, then records from the microphone, or on desktop Chrome/Edge from the microphone plus a shared meeting tab (`getDisplayMedia`, "Share tab audio").
- One `MediaRecorder` runs over a Web Audio mix (`src/audio/recorder.ts`), 24 kbps, `timeslice` 1 s. Every chunk is written to its own IndexedDB database `meeting-memo-recorder` as it arrives.
- Pause/resume use `MediaRecorder.pause/resume`, so one file results. Highlights are stored as offsets and saved as `audio.highlights` (seconds, `src/domain/highlights.ts`); the transcript shows them as a jump list and flags the passage that contains each one (or the next passage). Memo generation receives them as `recording_highlights` (time plus segment or compact group id, `src/providers/memo-input.ts`); the model decides how they matter.
- Safari only starts an `AudioContext` inside the tap, and the microphone permission prompt uses the tap up, so the context is created and started before anything is awaited. If it still is not running after 2 s, the microphone is recorded directly (no mix, no level meter) instead of recording silence.
- A silence watchdog (`silentMs`, near-digital silence for 20 s) warns that another app or a call may have taken the microphone and offers "Reconnect microphone". Track `mute`/`unmute` (iOS calls, Siri) are logged; a track left muted is re-opened when the page becomes visible. Recording start asks for persistent storage.
- Screen Wake Lock is requested while recording. When iOS ends the microphone in the background, the recorder re-opens it on return and re-attaches it to the same mix; the interruption is counted in the UI.
- Long recordings rotate into self-contained parts (WebM every 30 min, MP4 every 15 min) on one pause-free timeline. A one-part recording under 24 MB is saved as a single file; anything longer becomes a chunked meeting (`format: "webm"` or `"mp4"`, no lead-in) that transcribes part by part with the existing chunked runner and speaker continuity.
- `src/audio/webm-split.ts` cuts a WebM part into windows of whole clusters, so local voice analysis decodes about a minute at a time (also enables voice analysis for single WebM recordings).
- Microphone + meeting tab recordings also keep per-input loudness every 0.25 s (`session.activity`, saved as `audio.sourceActivity`, bound to the recording hash, `src/domain/source-activity.ts`). The Speakers tab (Edit speakers) shows each speaker's share of microphone / meeting tab / unclear and offers "Fill in Me" when the microphone dominates; naming and confirmation stay with the person.
- Stop assembles each part's chunks into a file, inserts a WebM Duration (Chrome writes none), and creates a meeting through the normal attach path (`src/features/recording-save.ts`). The recorder copy is deleted afterwards.
- The saved meeting opens with the transcription confirmation already shown (`src/features/recording-handoff.ts`), so the person reviews the cost and confirms once. Nothing is charged before that confirmation.
- **Transcribe while recording** (setup checkbox, on by default when signed in with Pomelo): parts rotate every 5 min (`LIVE_PART_MS`) and each finished part is sent once, one at a time (`src/jobs/live-part-speech.ts`). A `submitted` record is written to the recorder database (`partSpeech` store) before each request; the result or failure replaces it. Stop waits for a request in progress. On save, `adoptPartSpeech` gives the chunked meeting each completed result whose part SHA-256 equals the stored chunk's SHA-256 (`chunkSpeech`) and lists every possibly charged request as a meeting job. The chunked run then skips those chunks, so a part is never paid for twice. A request whose outcome is unknown (tab closed mid-request) becomes an `outcome_unknown` job that blocks that chunk until the person reviews billing; a refused request is recorded and the part is sent again only through the normal confirmation. Nothing is retried automatically.
- Interruptions: on `visibilitychange` to hidden the recorder calls `requestData()` so the last second is written before iOS freezes the page. "Reconnect microphone" also resumes an AudioContext that a call or Siri interrupted (it runs inside the tap). Without the Web Audio mix, a re-opened microphone is recorded as a new part.
- On start-up, a session still marked "recording" with no write for 5 s is offered for recovery: save as meeting, continue recording (a new part after the saved audio, same session, `MeetingRecorder.continue`), later, or discard (two-step confirm).

## Known limits

- iOS/iPadOS web apps cannot record in the background or with the screen locked. Keep the app in front.
- Tab audio needs desktop Chrome or Edge; Safari and phones record the microphone only.
- Safari MP4 parts use the existing MP4 path; local voice analysis on them is unverified (no WebKit in the cloud test environment).
- Imported WebM files above 24 MB are still not split (only recorder parts are).
- Not yet built: near-live transcription during recording. "Me / others" evidence is shown to people only; the memo AI does not read it yet.
- Recovery saves the recording; continuing the same recording after a crash is not offered yet.
- Verified: unit tests (`tests/recorder.test.ts`, `tests/webm-split.test.ts`), headless Chromium: 3-part recording saved, played across part boundaries and seeked; WebM acoustic window decodes 4.0 s at 16 kHz; and headless Chromium with a fake microphone (record, pause, resume, highlight, stop and save; reload mid-recording and recover). Not yet verified on a physical iPhone.

## Multi-device recording (preview)

Open the app with `?preview=multidevice`. The recorder then offers "Invite other phones to record too": it shows a QR code and a 6-digit code (`src/features/multidevice/HostPanel.tsx`) and lists joined devices with their received parts. Guests open `#/join/<code>` (`JoinPage.tsx`), give a name and consent, measure the server clock offset, and record their microphone in 5-minute parts; each finished part is declared and uploaded with its server start time (`src/multidevice/guest-uploader.ts`). Afterwards a guest can keep a copy as a meeting on the phone or delete it.

The service is `src/multidevice/session-api.ts`. It follows Pomelo tickets TK-1547 (session/join API) and TK-1546 (temporary GCS relay, 1-day lifecycle). Until those ship, `mockSessionApi` keeps sessions in this browser's localStorage (tabs of one browser only) and stores no audio. Not built yet: downloading guest parts on the host, aligning them by server time, and the "best channel" merge before transcription.
