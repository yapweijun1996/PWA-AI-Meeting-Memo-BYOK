# Meeting Memo

Meeting Memo is a browser-first PWA for recording and importing meetings, correcting speaker attribution, and reviewing meeting notes against original evidence. Meetings and drafts live in this browser. Visitors get 100 free AI points for a short transcription and standard memo. Pomelo accounts use company AI credit for cloud processing.

Start with [repository context](CONTEXT.md) for agent orientation, [features](FEATURES.md) for implementation status, and [current focus](task.md#current-focus) for backlog ownership.

## Use the workspace

1. Create a meeting and attach a recording, paste a transcript, or import a supported transcript file. **Record meeting** captures from the microphone and offers optional tab audio on supported desktop browsers. Read [recording](docs/RECORDING.md) for interruptions, local recovery and transcription while recording.
2. Review what will be sent before confirming transcription. Free transcription provides text. Sign in under **Settings → AI & models** to choose speech and note models, use other AI workflows, or continue after the free points run out. Local audio, editing and export remain available as you switch accounts. Use **How it works → Explore a synthetic example** to try local review.
3. Use **Transcript** to correct passages and **Speakers** to listen, confirm names, merge or undo. Playback follows source timing. Allow automatic voice continuity when timed speaker labels and the local model are available. Short, conflicting or overlapping evidence can leave identities unresolved. Names remain optional.
4. Choose a memo type and select **Generate meeting notes**. Review cited revisions and the saved original items. Changed sources require re-review. A new generation preserves earlier human versions. Eligible requests can use Pi selective review. See the [provider guide](docs/PROVIDERS.md) and [memo requirements](docs/PRODUCT.md#6-generate-and-review-a-memo).
5. Export notes as Markdown/TXT or a meeting as JSON or ZIP. **Restore backup** makes a separate copy. Keep the original recording and check the recovery limits below before relying on a backup.

The multi-device flow behind `?preview=multidevice` demonstrates guest joining and part uploads in the same browser. The provisional service adapter has no active cross-phone UI path. [Recording preview](docs/RECORDING.md#multi-device-recording-preview)

## What stays local

Meeting documents, source revisions, recordings and recovery state live in app-scoped IndexedDB. Standalone Pomelo session data uses origin local storage. Embedded Pomelo OS tokens stay in memory. Keep session credentials out of exports, logs and app artifacts. The browser's origin and profile are the storage trust boundary. Data does not migrate automatically between hostnames.

After the PWA shell is cached, saved meetings, local audio, editing, review and export can work offline. Cloud operations need a Pomelo connection and either free points or a signed-in session. Optional YouTube references connect only after an explicit load and are excluded from AI input.

## Processing boundaries

- File import has a configured 4 GiB ceiling. Supported MP3/MPEG and M4A/MP4 above 24,000,000 bytes are split locally. Supported fragmented AAC has additional restrictions. Imported WebM above this size needs conversion, while the in-app recorder saves long WebM recordings as independent parts. Real storage, codec and device limits depend on the environment.
- Voice analysis uses browser Web Locks and a pinned, cached speaker model. With the remote-model build it downloads model assets after consent. Matching is meeting-scoped and uses acoustic evidence. There is no established accuracy score. Read the [speaker handoff](docs/HANDOFF.md#4-how-it-works) and [model delivery requirements](docs/DEPLOYMENT.md#local-speaker-model-assets).
- Standard, multi-stage and Pi runs maintain explicit local checkpoints and request bounds. An interrupted paid request can have an unknown outcome and still be chargeable. Review billing before explicitly authorizing another attempt. No automatic resubmission. Pi selective review accounts for consulted ranges, and those ranges alone cannot establish semantic completeness.
- Meeting documents are limited to 64 MiB and ZIP backups to 120 MiB. ZIP can include eligible single-file audio, speaker images and completed chunk speech results. Chunk audio and per-meeting acoustic data are excluded. Reattach the identical original file for long audio. Restored meetings with missing completed speech results block resubmission. Older clients can reject newer records and ZIP entries. See [backup design](docs/REC03-BACKUP-RESTORE-DESIGN.md) and [reattachment evidence](docs/VALIDATION.md#non-destructive-long-recording-recovery--2026-11-17).

## Development

Use the Node version in [.node-version](.node-version) and npm.

```bash
npm ci
npm run dev
```

Open the URL printed by Vite. The default base is `/PWA-AI-Meeting-Memo-BYOK/`. For an installable static build, use `npm run build` and `npm run preview`. The dev server does not register the production worker. The local workflow needs no credentials. See [Pomelo integration](docs/POMELO-INTEGRATION.md#local-development-and-tests) for sign-in mocks and gateway tests.

```bash
npm run lint
npm run typecheck
npm run test:unit
npm run check:ssot
npm run build
npx playwright install chromium webkit
npm run test:e2e
npm run test:e2e:mobile
npm run test:catalogue
npm run test:pwa
npm run check:artifact
```

Application browser tests use synthetic fixtures and mock cloud requests in covered flows. Device, provider, billing and quality acceptance are separate. To inspect actual shared components, build and preview the [developer catalogue](docs/UI-COMPONENTS.md) with `npm run catalogue:build` and `npm run catalogue:preview`. Its output is separate from `dist/`.

## Release

Use the [hosting runbook](docs/HOSTING.md) for the root-path static server and [deployment controls](docs/DEPLOYMENT.md) for the retained Pages workflow, artifact and worker requirements. Follow the [verification matrix](docs/ROADMAP.md#verification-matrix) and record exact-build results in [validation](docs/VALIDATION.md). The source configuration does not establish the current deployment or production readiness.
