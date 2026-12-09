# In-app recording (P1, single device)

Design: Pomelo project artifact "Memo 会议录音设计" (v0.1, 2026-12-09). Owner chose all recommendations; P1 shipped first.

## What it does

- **Record meeting** (sidebar and library header) opens the recorder. The user confirms everyone knows about the recording, then records from the microphone, or on desktop Chrome/Edge from the microphone plus a shared meeting tab (`getDisplayMedia`, "Share tab audio").
- One `MediaRecorder` runs over a Web Audio mix (`src/audio/recorder.ts`), 24 kbps, `timeslice` 1 s. Every chunk is written to its own IndexedDB database `meeting-memo-recorder` as it arrives.
- Pause/resume use `MediaRecorder.pause/resume`, so one file results. Highlights are stored as offsets (not yet shown in the transcript).
- Screen Wake Lock is requested while recording. When iOS ends the microphone in the background, the recorder re-opens it on return and re-attaches it to the same mix; the interruption is counted in the UI.
- Stop assembles the chunks into one file, inserts a WebM Duration (Chrome writes none), and creates a meeting through the normal attach path (`src/features/recording-save.ts`). The recorder copy is deleted afterwards.
- On start-up, a session still marked "recording" with no write for 5 s is offered for recovery: save as meeting, later, or discard (two-step confirm).

## Known limits

- iOS/iPadOS web apps cannot record in the background or with the screen locked. Keep the app in front.
- Tab audio needs desktop Chrome or Edge; Safari and phones record the microphone only.
- A Chrome WebM recording above 24 MB (about two hours at 24 kbps) cannot yet be split for transcription; the long-import splitter supports MP3 and MP4 only.
- Recovery saves the recording; continuing the same recording after a crash is not offered yet.
- Verified: unit tests (`tests/recorder.test.ts`) and headless Chromium with a fake microphone (record, pause, resume, highlight, stop and save; reload mid-recording and recover). Not yet verified on a physical iPhone.
