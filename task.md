## Current focus

As of the 2026-12-23 source review, the latest implementation area is Pomelo-backed AI and recording. Single-device recording and local recovery are in the app. Multi-device recording remains a local preview with a provisional service adapter. See [Pomelo integration](docs/POMELO-INTEGRATION.md) and [recording](docs/RECORDING.md).

Use [improvement.md](improvement.md) for the current improvement backlog and [bug.md](bug.md) for defect intake. The older [improvement register](IMPROVEMENTS.md) and [defect register](BUGS.md) preserve earlier IDs and their evidence. This file below the current-focus section is the execution history and prior checklists. [gap.md](gap.md) is a dated assessment, [goal.md](goal.md) defines the product target, and [roadmap](docs/ROADMAP.md#verification-matrix) owns the acceptance matrix. Find past run evidence in [validation](docs/VALIDATION.md) and the [implementation log](docs/IMPLEMENTATION-LOG.md).

# Audit and e2e follow-up — 2026-12-03

Baseline `3cbd7a9`. Findings are in [bug.md](bug.md) and [improvement.md](improvement.md); the older registers [BUGS.md](BUGS.md) and [IMPROVEMENTS.md](IMPROVEMENTS.md) remain the long-form history. Nothing here was run against a real provider.

- [x] AUD01 — Typecheck, lint, SSOT, `npm audit`, 805 unit tests and the production build all pass.
- [x] AUD02 — Full Chromium desktop e2e (450 cases) and a Pixel 7 run of the same suite. WebKit unavailable in the audit sandbox.
- [x] AUD03 — Repair 18 stale browser tests left behind by the unified memo pipeline (BUG-064); 24/24 affected cases pass.
- [ ] AUD04 — Investigate the reproducible 60 s timeout in `speaker-review.spec.ts:2797` (BUG-065).
- [x] AUD05 — Triage the mobile-viewport failures (BUG-072 closed 2026-12-04; phone-layout defects BUG-073 to BUG-076 open) and add the phone suite `tests/mobile` (`npm run test:e2e:mobile`).
- [x] AUD06 — Nightly full browser/catalogue/PWA run on `main` (never deploys); fixtures still to be sized from product constants (IMP-029).
- [x] AUD07 — Harden the key probe (BUG-066) and the chat overlap/lock and history cap (BUG-067, BUG-068). Chat shows and saves per-message usage and cost, and compacts history to the 75% window budget with a local digest (2026-12-04).
- [x] AUD08 — Gap-merged memos are now marked explicitly (BUG-069 fixed); the model window registry now covers gpt-6-luna and gpt-6.1-sol (BUG-070 fixed 2026-12-04).
- [ ] AUD09 — Owner-authorized real-provider smoke run with usage and prompt-cache evidence (IMP-035); WebKit and physical-device acceptance remain open under REL02.
- [x] AUD11 — Phone playback defects resolved 2026-12-04: BUG-073 (caption jitter) and BUG-065/074 (transcript panel state) fixed in the app; BUG-075/076 were test races/assumptions. Desktop Chromium speaker-review, playback and accessibility suites (96 cases) and the phone suites pass. Physical-device and WebKit checks remain open.
- [ ] AUD10 — 75% window-based compaction for the Pi review path (chat now has it; the review path's own ceiling work was done on `927dc69`, verify against a real provider).

# Quality-first delivery — 2026-11-17

Owner direction: **Pi-Orchestrated, Multi-Model, Evidence-Grounded Meeting Intelligence Platform**. [Goal](goal.md), [full implementation plan](docs/QUALITY-FIRST-PLAN.md), [quality evaluation contract](docs/QUALITY-EVALUATION.md). Quality determines necessary analysis; no cost-minimizing model routing. The later owner instruction sets a maximum of 100 cumulative Pi attempts per persisted plan; it supersedes the earlier unbounded request policy without making request count a quality score. Retain no-progress detection, explicit initial BYOK consent, no automatic resubmission of unknown outcomes and data preservation. Logical roles do not require eight independent runtime agents.

This is a new ten-deliverable workstream. No delivery is checked merely because its specification exists. Historical, optional and overlapping tasks below are separate; REC/VID/REL dependencies must not be double-counted. Documentation has been written; runtime status and verification are recorded separately. QF01–QF10 checklist: **1/10 complete (10%)**; the separate UI-TOKEN repair is also complete. This is workstream checklist progress, not a measured product-quality score.

- [x] QF01 — Remove the six-request and 32-cumulative-tool selective-review ceilings across execution/schema/UI. Verify >6 useful requests, >32 cumulative lookups, old checkpoint continuation, backup/reload, no-progress pause, unknown-outcome no-retry and unchanged evidence/human edits. Synthetic Chromium/WebKit completed nine requests and 40 lookups; legacy continuation, ZIP/reload, repeated-result pause and progress reset passed. See the 2026-11-17 quality-first validation record.
- [ ] QF02 — Establish consented, versioned, independently annotated meeting references and a frozen baseline; extend scoring for omitted important facts, decisions/actions and reviewer errors. Synthetic tests and LLM self-scores cannot close this task.
- [ ] QF03 — Implement measured model-capability profiles and browser-compatible Pi adapters for OpenAI/OpenRouter. Validate each promoted route's tools, reasoning, output, CORS, account access and no-retry behavior; no silent model/provider changes. Partial implementation: [manual Pi routes](docs/MODEL-ROUTING.md), frozen reasoning/output parameters and a pinned OpenRouter adapter. Both routes use Luna; benchmark-based model selection and real-provider acceptance remain open.
- [ ] QF04 — Implement durable task graph and paginated source/response/artifact stores, additive migration and checkpoint-complete backup. Verify crash/quota/multi-tab recovery; close applicable REC01–03 dependencies before long-recording claims.
- [ ] QF05 — Add full-source coverage ledger, topic partitioning, fact/evidence index and hierarchical synthesis that preserves important facts across context boundaries. No silent truncation.
- [ ] QF06 — Orchestrate Transcript, Speaker, Meeting, Decision and Action Analysts, Evidence Verifier, Critical Reviewer and Memo Editor with typed stage artifacts and deterministic permission/dependency checks.
- [ ] QF07 — Add independent fresh-context review and issue-driven repair; detect omissions/contradictions/unsupported claims and protect confirmed facts. Reverify affected outputs before completing.
- [ ] QF08 — Benchmark role-specific reasoning/model configurations on the frozen human reference set; promote by quality with protected precision/recall metrics and explicit uncertainty, never price.
- [ ] QF09 — Deliver stage/coverage/issue views, final human review packet and evidence-preserving browser exports; normal workflow requires initial consent and final review, not manual intermediate coordination.
- [ ] QF10 — Complete real-recording, actual-provider, browser E2E, physical-device, accessibility and recovery acceptance tied to exact build and benchmark evidence. Production acceptance stays open until applicable gates pass.
- [x] UI-TOKEN — Fix screenshot-reported residual colors in Settings API notice, library filters, transcript time labels and immersive playback. Shared semantic roles now own these surfaces. Both engines passed all four palettes in light/dark at 390/768/1440px, responsive screenshots and playback regression checks; 92 focused cases passed after corrections. Axe contrast-incomplete/manual-device acceptance remains explicitly separate in validation.

---

Speaker avatar follow-up: deterministic local default illustrations and user-selected local images are integrated with full ZIP backups and restoration; they are presentation only. Older builds cannot import ZIPs with the new avatar entry. Physical-device upload and restore remain unverified.

UI follow-up: a single speaker queue and manual comparison workspace, responsive playback alignment, reusable cursor/focus tooltip, sidebar build/update status, font-size preferences, and a topbar language selector are implemented. Malay coverage is partial with English fallback. Immersive captions auto-fit ordinary groups with a 16px minimum; unusually long groups can still require internal scrolling. Verify N-to-N+1 recovery, responsiveness, and real installed-device behavior before release.

Speaker review redesign: implemented a single searchable, filterable queue, selected-speaker inspector, bounded sample listening and manual second-speaker comparison. Saving and confirming remain separate, with confirmation advancing to another unconfirmed speaker. An audio-derived waveform and physical-device responsive acceptance remain open; do not represent synthetic graphics as audio evidence.

## Current modular UI and Pi follow-up — 2026-11-17

This bounded batch follows the owner screenshots and latest 100-request direction. It does not close QF02–QF10 or physical-device acceptance.

- [x] MOD-UI — Extract cohesive appearance, language-menu and speaker-review presentation modules while preserving feature-owned drafts, identity confirmation, playback and provider behavior.
- [x] DS10 — Centralize palette choices across types, validation, controls and startup; add Teal, Rose, Indigo and Slate alongside the four existing choices. Verify semantic state colors, keyboard access, light/dark and responsive layouts.
- [x] UI-LANGUAGE — Replace the invisible topbar select with a shared accessible menu; retain explicit locale persistence, failure feedback and unsaved-settings guards.
- [x] UI-SPEAKER — Align the speaker toolbar and improve queue/inspector hierarchy, keeping source IDs discoverable and all review/merge/undo behavior intact. Includes duplicate-name disambiguation and a WebKit layout-scroll follow fix; root speaker/playback/UI regression passed 169 cases with three existing capability skips. See docs/VALIDATION.md for the initial failure and final release evidence.
- [x] UI-FAVICON — Bind the browser-tab icon to the same brand tokens as the sidebar, including reload and cross-tab changes; preserve the static fallback and state installed-icon limitations separately.
- [x] PI100 — Enforce 100 cumulative provider attempts per persisted Pi plan, validate steps beyond nine, retain legacy checkpoints, block request 101 and preserve no-progress/no-retry safeguards. Verified with 519 unit tests and 34 Chromium/WebKit synthetic-provider cases, including no-key local recovery of full-history OpenAI/OpenRouter backups. Publication and PWA evidence are recorded in docs/VALIDATION.md; this does not establish live-provider quality.

This bounded follow-up has **6/6 implemented and automatically verified (100% of these six entries only)**. The exact sequential pushes, hosted readbacks, failed intermediate checks and native-clock timing limitation are recorded in [validation](docs/VALIDATION.md). This is not overall production readiness: QF01–QF10 remain **1/10 complete**, and real-provider, human-reference and physical-device acceptance remain open.

## Remaining work order — 2026-11-17

Use the [routing and delivery priority table](docs/MODEL-ROUTING.md#remaining-work-and-order): QF02 references in parallel with QF03 real-route evidence, then QF04 durable artifacts/full backup, QF05 complete coverage, QF06–07 role orchestration/review, QF08–09 benchmark promotion and review UI, and QF10 acceptance. The QF03 manual-route implementation is delivered; its real-provider and measured-model gates remain open.

Other unfinished entries below are not erased or counted twice: VID01b/03–14 include acoustic measurement, constrained clustering, scoring alignment, low-confidence handling, segmentation/model comparison and per-part processing. These require the speaker evaluation path and are not satisfied by routing a language model. DS06/REL02–03 and older V/R/immersive entries retain physical-device, screen-reader, model-license/delivery, live-provider and storage-memory acceptance. B01/B02 are later microphone/waveform/template/engine work, not additional completion credit for the ten-deliverable quality track. Historical owner acceptance for storage/recording results also remains open.

# Implementation tasks

## Long-recording recovery follow-up — 2026-11-17

At source revision `416198a3dd5eab5c5655cd023bf655c573aad427`, a synthetic Node 24.22.2 / fake-IndexedDB probe imported the same fabricated 26,271,000-byte MP3 before and after a ZIP restore. Its two chunk hashes matched, but its manifest hashes differed because the manifest includes the new meeting ID and creation time. Local Chromium 156.0.8078.4 and WebKit 27.2 then reproduced the identical-source rejection through the application UI using a static build and isolated profiles. Pinned-Node, production PWA, real-recording and physical-device behavior were not run. The investigation and its boundaries are recorded in [validation](docs/VALIDATION.md#long-recording-backup-and-reattachment-investigation--2026-11-17). Preserve existing local meetings and original recordings; no paid request is authorized by this finding.

- [x] REC01 (P0) — Stable content-backed long-recording identity and reattachment across restored meeting IDs. Identical legacy manifests retain live hashes/checkpoint references; JSON/ZIP export upgrades only the copied identity. Old backups without a verifiable original manifest require re-export from the original browser. Synthetic MP3, legacy fixture and Chromium/WebKit regression pass; practical device/codec limits remain separate. See [recovery validation](docs/VALIDATION.md#non-destructive-long-recording-recovery--2026-11-17).
- [x] REC02 (P0) — Non-destructive long-recording replacement: stage, validate expected content and meeting version, then atomically publish. Abort, unreadable input, wrong identity, staging/commit quota, missing staged rows and concurrent edits/deletion retain prior valid state in unit tests. Both browser engines verify wrong-file rejection preserves damaged originals and acoustic evidence. No claim of measured 4 GiB or phone quota support.
- [x] REC03 (P0) — Safe refusal for incomplete chunked backups: UI and runner block missing completed results before any request, with original-browser or deliberately separate-meeting recovery guidance. Mock-provider ZIP round trips retain unknown-outcome billing review and preserve completed transcripts, human corrections, source history and jobs without duplicate submission. The archive still excludes separate chunk speech/pages/attempts/acoustic stores; checkpoint-complete transfer remains QF04, not completed here.
- [x] DOC02 (P1) — Settings About now describes the conditional 24,000,000-byte split threshold, supported MP3/MPEG and M4A/MP4 variants, configured 4 GiB ceiling, available-storage/device limitations and 25 MB per-upload boundary. English/Chinese and partial-Malay fallback passed 18 Chromium/WebKit layout, keyboard and scoped Axe checks on Node 22.23.3; lint, type/build and artifact checks passed. Physical-device limits remain unmeasured. See [validation](docs/VALIDATION.md#settings-about-limit-copy-follow-up--2026-11-17).

Recovery/copy delivery: REC01–03 and DOC02 are **4/4 complete** within their contracts, shipped in `9f15879` and `49f47d6`. Final hosted Chromium/WebKit checks passed 26/26 on `49f47d6`; [validation](docs/VALIDATION.md#non-destructive-long-recording-recovery--2026-11-17) records local runs, corrected fixtures and publication evidence. REC03 uses explicit safe refusal; QF04 checkpoint-complete backup remains open. This follow-up does not close any additional QF02–QF10 or physical-device/provider/annotated-quality acceptance gate.

## Historical automated follow-up — 2026-11-16

**At that checkpoint, 146/182 were checked (80.2%); 36 remained unchecked.** This dated denominator excludes the later REC01–03 and DOC02 entries above and includes historical, overlapping, optional and acceptance-only entries. It is checklist progress, not a current quality or release-readiness score. Evidence recorded at that checkpoint: 472 unit tests, **497 browser cases passed / three existing skips**, both real-worker PWA lifecycle checks and fast gates. Recording-energy implementation and its combined automatic test task were complete at that checkpoint; [validation](docs/VALIDATION.md) owns exact Git/publication evidence and limitations.

The entries then unchecked are grouped once below; some combined entries contain several acceptance conditions:

| Remaining scope | Checkboxes | Dependency / next evidence |
| --- | ---: | --- |
| Voice implementation, licensing and real-recording evaluation: VID01b, VID03–VID08, VID10–VID14, REL03, acoustic continuity, V02 and V05 | 16 | Consented annotated recordings, model provenance and measured comparisons. Some algorithms remain unimplemented; follow the documented VID01b-before-comparison order rather than treating synthetic vectors as quality evidence. |
| Physical-device and combined responsive/accessibility/storage acceptance | 10 | Real iPhone/Android installed, audio/suspension, safe areas, zoom, screen readers and practical storage/resource limits. Desktop automated coverage is partial evidence only. |
| Live provider/account acceptance and reconciliation | 4 | Authenticated production-origin behavior, current account/model access and actual billing; no automatic paid retries. |
| Owner-specific and historical combined checks | 2 | The owner's meeting/storage/cost readback and remaining real-data/device conditions. Automated publication and broad browser checks do not complete these combined entries. |
| DS06 manual contrast acceptance | 1 | 60 automated cases / 528 scans pass, but 192 engine/state entries retain Axe contrast incompletes across 41 distinct targets. Review them before claiming complete contrast acceptance. |
| Optional B01/B02 and visual Phase 3 | 3 | B01 is deferred until core phone/storage acceptance; B02 needs measured benefit/engine evidence. Phase 3 has an audit note but no concrete meeting-detail mockup acceptance brief; it remains open rather than being reclassified as implemented. |

## Handoff — end of day 2026-11-16

The storage-monitor checkpoint `7b79d5a` was already on `origin/main`; its earlier live readback did not inspect Actions history. The final end-of-day checkpoint integrates that work with the DS01 source migration, reviewed exception register, reduced ratchet and fixed-reading-size regression. Exact final checks and hosted identity are recorded in `docs/VALIDATION.md`. Unaccepted feature work and the paid-flow defect below remain open; publishing this checkpoint does not complete them.

End-of-day local verification on pinned Node 22.23.3: lint, 376 unit tests, types/build, artifact and SSOT checks passed; Chromium/WebKit passed 157 browser cases with three existing platform skips, plus both real-worker PWA lifecycle runs. The reviewed baseline is now 107 (one duplicate-owner set unchanged). Application commit `06245e1` is on `main`, published successfully in run `43841546481` (73 seconds), and both fresh production browser cases matched its full SHA. The DS01 source checkpoint is included in this publication; remaining acceptance stays unchecked. Work is paused for the day. Next work starts with the P0 extraction defect, then the explicitly pending acceptance/feature items, without automatically retrying any paid request.

**P0 defect (fixed in `3be50ea`; incident history follows): a paid memo extraction was discarded.** Owner's meeting "123" (60:05, 12,584 word-level passages) planned into 3 extraction requests. After the size-limit fix let the plan proceed, the first live attempt ended with `Extraction exceeds 8,000 characters. Results were not truncated; review the paid attempt.` Cause (read in code, reproduced offline with the app's own planner; the owner's real response was not inspected): `captureExtraction` in `src/providers/memo-plan.ts` throws when `JSON.stringify({items, quotes}).length > 8000`. It runs after the provider was paid and the result is not saved (`src/jobs/memo-pipeline.ts` marks the job outcome unknown / possibly charged and the pipeline blocked). Each compact group holds up to 20 fragments and every cited group is expanded to one reference plus one quote per fragment: 1 item citing 1 group is about 2.9 KB, 6 items citing 1 group about 9.9 KB, 1 item citing 5 groups about 13.5 KB, so almost any real extraction exceeds the cap, every time. **Do not retry the memo on this meeting until the fix ships: a retry is charged again.** The owner should read the failed attempt's cost in the processing history (not yet read). The size-limit entry below said the memo blocker was fixed; that only covered the plan step, the extraction and synthesis steps need paid requests and were never exercised before this incident.

Fix design (implemented and locally verified in `3be50ea`; live provider quality remains unverified): (1) a valid paid response is always saved, no size throw after payment, stored `Extraction` shape unchanged; older builds still reject checkpoints above their former 8,000-character cap; (2) the synthesis payload sends each fact as `{id, type, text, ownerId, dueDate, dueOriginal, quote}` with `quote` an ordered array of the exact cited fragment strings (no ids, no revisions, no joining), while local `aliases` still expand to per-fragment references; (3) per-extraction budget `floor((80000 - 6000) / chunkCount)` characters and a stated maximum fact count in the extraction prompt; (4) an oversized total is refused before the synthesis request is sent, with the saved extractions kept; (5) no automatic retry or re-chunking, exactly one request per step. Acceptance: an incident test with 12,584 fragments / 3 chunks through the real pipeline with a mocked `fetch`, a saved-not-discarded test, and Chromium/WebKit. Known further post-payment failure point to check: a response with more than 100 facts or 10,000 distinct quotes fails schema validation.

- [x] Memo extraction budget fix (P0): preserve valid paid extractions above 8,000 characters; send exact ordered quote strings with synthesis facts; budget extraction prompts; block oversized synthesis locally without resubmission. Pinned Node 22.23.3: 379 unit tests and all fast gates passed; incident/recovery/browser cases passed 6/6 in Chromium/WebKit. See `docs/VALIDATION.md` for red/green evidence and compatibility limitations. No live paid request was made.
- [x] Memo output language setting: defaults to interface language; supports meeting language, English, Simplified Chinese and Malay. Confirmation captures the resolved choice, saved long plans keep it across pause/resume, and legacy plans retain meeting language. Pinned Node 22.23.3: 390 unit tests, fast gates, 38 Chromium/WebKit browser cases and both real-worker PWA lifecycle runs passed. Implemented afresh in this macOS worktree; the unaccepted Windows `task/memo-language` worktree was unavailable and untouched. See `docs/VALIDATION.md`.
- [x] DS01 remaining acceptance — Added native Single/rare-state binding coverage across 390/768/1440px, both themes, all four palettes and normal/maximum text in Chromium/WebKit. Overlap, confirmed/unconfirmed/unknown attribution, active/reduced-motion state, empty search, untimed evidence and unchanged stored data are covered. Ten focused cases passed including existing memo/theme role tests; representative screenshots reviewed. See `docs/VALIDATION.md`; DS06 and physical-device acceptance remain separate.
- [x] Pi (pi.dev) selective memo review implemented and automatically verified: pinned browser core/Responses transport, verified MIT notices and measured bundle increment, strict-CSP read-only search/range tools over frozen source references, optional confirmation with six paid attempts / 32 local calls, durable receipts, no SDK/application retry, local-only response recovery/export, pending evidence-linked originals and backup/revision preservation. Node 22.23.3: 455 unit tests, 28 Chromium/WebKit memo/agent cases and both real-worker PWA lifecycle runs passed. No live paid request; account/CORS, billing, quality and physical-device acceptance remain separate gates. See [limits](docs/PI-MEMO-READINESS.md) and [validation](docs/VALIDATION.md).
- [ ] Owner checks not yet done: Settings > Storage monitor numbers for meeting "123" (update the app first: a screenshot still showed build `e4a53625`); processing-history cost of the failed extraction; the voice evaluation on a real recording (confirm speakers, export, `node scripts/evaluate-voice-matching.mjs <file> --replay`).

Operating notes: under Windows PowerShell use `npm.cmd` / `npx.cmd`; Playwright's server uses port 4180 with `--strictPort`, so run one Playwright command at a time; stopping a background shell does not stop the Codex or test-server processes it started (they were ended by PID); the other worktrees (`-ci-fix`, `-delivery`, `-sidebar-confirm`, `-voice-hints`) belong to other tasks and were not touched. Detailed Codex task specs for the three queued items were kept only in the session scratchpad; the behaviour they require is summarised above.

## Meeting size limit and storage monitor — 2026-11-16

Reported by the owner on a 60-minute, 12,584-passage word-level meeting after Auto-match voices: "The memo checkpoint would exceed the safe backup budget. No request was sent." This is a guard, not a malfunction, and it is not an IndexedDB limit. Cause, reproduced with the app's own planner on synthetic data (the owner's real meeting was not measured): one automatic regrouping adds an undo copy and a history copy of every passage, so the meeting document grew from 5.0 MB to 10.6 MB, above the 10 MiB plan budget; a memo plan adds a further copy.

- [x] One shared limit `MAX_MEETING_JSON_BYTES` = 64 MiB replaces the separate 10 MiB (memo plan), 12 MiB (contextual suggestions), 12 MiB (memo review writes) and 12 MiB (backup `meeting.json` and JSON import) numbers. The owner asked for 1 GB; that cannot work because a meeting is one in-memory JSON document, a Chromium string holds about 512 MiB, and a backup is read whole, so 64 MiB was chosen. It is one constant if a different value is wanted. The 120 MB total backup cap is unchanged. Older builds cannot import a backup above 12 MiB (none could be created before).
- [x] Regression tests: the 10.6 MB meeting now gets a memo plan; a 13–14 MB meeting backs up and restores; a document over the limit is rejected for both JSON and zip; the two existing limit tests size themselves from the constant.
- [x] Settings storage monitor (read-only): browser usage and quota, persistence state, and per meeting the document size by section (passages, history, undo copies, provider runs, memos, memo plans, other), recording, voice data and images against the limit, with a warning from 75%. Reads only the meeting database, never settings or keys. 7 unit tests and 2 Chromium/WebKit browser cases (English and Simplified Chinese, no records changed, axe serious/critical clean).
- [x] Verification 2026-11-16 (Node 25.2.1): 376 unit tests, lint, typecheck, SSOT check, build, artifact check, storage monitor browser spec 4/4. Measured IndexedDB write for a 15 MB record on this desktop: Chromium 225 ms, WebKit 462 ms.
- [ ] Remaining storage-monitor acceptance: paid extraction/synthesis with actual result review; save time and memory near 64 MiB on a phone or iOS Safari; the owner's real meeting/storage figures and real recording with parts/voice data. Automated mock extraction/synthesis, the final full browser suite and hosted publication are now verified in [validation](docs/VALIDATION.md); those completed portions do not close this combined real-data/device entry.
- [x] Storage follow-up: new memo plans retain exact source revision references instead of another transcript copy; legacy full snapshots remain readable. Meeting details now offers a confirmed preview to clear transcript/speaker undo and redundant history only, retaining every distinct revision, provider originals, notes, citations and note-edit undo. Pinned Node 22.23.3: 416 unit tests, fast gates, targeted Chromium/WebKit pipeline/storage/cleanup/layout checks and both-engine PWA recovery passed. See `docs/VALIDATION.md` for compatibility and the corrected 320px layout regression.

## Voice ID production hardening — 2026-11-16

Current assessment: **working prototype, not production quality; no accuracy is measured.** [gap.md](gap.md#voice-identity-logic-gap-register--2026-11-16) owns the findings, evidence labels and acceptance criteria; this section owns execution status. The findings come from a code reading at `db9e5a5` and are not reproduced by tests unless stated. This documentation update changes no application code. Scope is meeting-scoped anonymous matching; cross-meeting recognition and REL03 licensing/download gates are separate.

- [x] Read the full voice pipeline (sample selection, decode, model worker, single-file and multi-part matching, projection, review hints) and record logic gaps VID01–VID14 in `gap.md`.
- [x] Voice hints in speaker review ("Most similar voices", `92f3eba`): 8 unit tests and one seeded Chromium/WebKit flow; back-to-back playback in Chromium only; not checked on a real recording.
- [x] VID01a (P0) — Offline evaluation harness: "Export voice evaluation data" in speaker review (pseudonyms only; no names, text or recording hash) and `scripts/evaluate-voice-matching.mjs`. Local verification on Node 25.2.1: 8 new unit tests, 336 unit tests in total, lint, typecheck, SSOT check, build, and one Chromium/WebKit export flow. Fake vectors only.
- [ ] VID01b (P0) — Measure real recordings: confirm speakers by ear, export, record per-recording results for at least two meetings. Inputs available outside Git: the 59:06 recording in the handoff and an owner-supplied four-speaker MP3 (60:05, 85.2 MB, 48 kHz stereo). Needs the owner: transcribing the new MP3 is a paid request, and confirming speakers is a listening task.
- [x] VID01c (P0) — `--replay` re-runs the app's matcher on exported vectors across settings and scores each (one unit test with the real matcher, one command run on a synthetic export).
- [x] VID02 (P0) — Saved vectors are reused across meeting revisions and have their own extraction version. Unit tests on the chunked and single-file paths show zero decodes and zero model runs on a re-run after a revision change. Not timed on a real recording.
- [ ] VID03 (P1) — Implemented 2026-11-16, measurement open: filtered 16 kHz conversion and a silence/clipping gate; `extractionVersion` v2 recomputes earlier vectors once. Signal-level unit tests only. Stays unchecked until a VID01 result on a real recording.
- [ ] VID04 (P1) — Implemented 2026-11-16, measurement open: up to 6 samples per label per part, spread across turns, kept 0.25 s inside turn edges. Length weighting and outlier rejection not done. Stays unchecked until a VID01 result.
- [ ] VID05 (P1) — Options implemented 2026-11-16, default unchanged: `centre` = samples / labels / voices in the matcher and in `--replay`. Switch the default only on real-recording evidence.
- [ ] VID06 (P1) — Implemented 2026-11-16, measurement open: a label whose samples side with another label of the same part is left ungrouped and counted in the notice. No guided split action yet. Stays unchecked until a VID01 result.
- [ ] VID07 (P1) — Global constrained clustering compared against the current greedy part-by-part matcher.
- [ ] VID08 (P1) — Implemented 2026-11-16, measurement open: a head count no longer joins voices of negative similarity or pairs a person rejected, and the notice says when the count was not reached. Estimating the count from data is not done. Stays unchecked until a VID01 result.
- [x] VID09 (P1) — "Not the same" is saved with the meeting, follows merges and re-keying, constrains multi-part matching together with confirmed speakers (also under a head count), is no longer suggested, and is exported for evaluation. Local verification on Node 25.2.1: 14 new unit tests, one end-to-end re-analysis test, 352 unit tests in total, lint, typecheck, SSOT check, build, artifact check; Chromium/WebKit voice and speaker-review specs: 123 passed, 3 skipped, 2 failed. Both failures are the immersive fullscreen spacing assertion (`speaker-review.spec.ts`, top space 14 px against an expected 30 px), which fails identically on unmodified `main` at `9839492` and is outside this change. Fake vectors only. Older builds cannot import a meeting that holds decisions.
- [ ] VID10 (P1) — Measure the raw-cosine single-file and one-label-per-part paths, then align their scoring.
- [ ] VID11 (P2) — Low-confidence suggestions for labels with too few samples.
- [ ] VID12 (P2) — Evaluate local segmentation against provider labels.
- [ ] VID13 (P2) — Compare speaker models and quantisation on the evaluation set.
- [ ] VID14 (P2) — Verify and plan each part once; time each stage.
- [x] Voice change verification 2026-11-16 (Node 25.2.1): 362 unit tests, lint, typecheck, SSOT check, build, artifact check; Chromium/WebKit voice analysis spec 12/12 after its fixture's audio levels were moved inside full scale (the old levels of 1 and 2 are rejected as clipped by design).
- [x] Immersive Focus mode on tablet widths: the stage fills the screen again (`d109629`); all 57 immersive Chromium/WebKit cases pass, 3 skipped. Root cause: the tablet separate-flow rule from `a65de10` also applied when no transcript sits below the stage.
- [x] VID06/VID08 verification 2026-11-16 (Node 25.2.1): 7 new unit tests, 369 in total, lint, typecheck, SSOT check, build, artifact check, Chromium/WebKit voice analysis spec 12/12. Fake vectors only.
- [x] Publication 2026-11-16: `9839492` (VID01a, VID02) and `45dfe3b`, `e2d0662`, `c6a13ec` (VID09, replay, Focus-mode fix, VID03–VID05) are on `origin/main`; `9471b4a` (VID06, VID08) is pushed with this documentation update. Hosted workflow results for these pushes were not checked. Only the main-branch fast gates (lint, unit, SSOT, types, build, artifact) were run locally before each push; the full browser suite was not run after the last commits.

Order: VID01 and VID02, then VID09, then VID03–VID05 as measured comparisons, then the rest. No item from VID03 onward may be checked on reasoning alone; each needs a VID01 result. Next: VID01b on at least two real recordings, then VID07 (global clustering), VID10 and VID14.

## Delivery execution — 2026-11-16

The owner authorized sequential completion, per-task commits, merge and push to `main`. Delivery uses the separate `PWA-AI-Meeting-Memo-BYOK-delivery` worktree; the original workspace is preserved. Checked items require the stated evidence; device/account/licence-dependent acceptance remains open until actually verified.

- [x] Publish the evidence-backed SSOT/PWA assessment and follow-up list (`91790d0`).
- [x] Protect manual and post-transcription local voice analysis with the existing meeting-level Web Lock through final save. Refuse unsafe analysis when locks are unavailable, preserve ordinary transcription, and recover explicitly after the owning tab closes. Local verification: 279 unit tests on Node 22.23.3, lint, production build and artifact check; 14 Chromium/WebKit chunked-transcription and voice-analysis browser cases, including preserved source/undo and unknown-billing behavior. PWA lifecycle checks are recorded in the delivery report; no voice-accuracy claim.

## Sidebar update button — 2026-11-16

- [x] Confirm updates in the initiating sidebar area, with local Cancel/error feedback and no jump to the main notice. Independent 10-case Chromium/WebKit sidebar checks, real two-engine protected PWA lifecycle and 369 unit tests passed. Main `e4a5362` published in successful run `43834561831`; eight fresh production scenarios matched its full SHA and verified responsive confirmation/Cancel/focus without activation. Physical-device acceptance remains open; see `docs/VALIDATION.md`.
- [x] Keep the update button at the sidebar's padded bottom with empty or visible feedback. Status messages appear above it, and the empty live region stays available without reserving a row. Independent Chromium/WebKit checks passed for expanded, collapsed, short-height and mobile drawer layouts, including recent-list scrolling. Publication is tracked in `docs/VALIDATION.md`.

## Faster GitHub publication — 2026-11-16

- [x] Implement the owner-requested fast main lane: lint, unit/contracts, SSOT, types/build and artifact checks before upload; full browser/catalogue/PWA checks on PRs and default manual dispatch. Manual runs never deploy. Skip documentation-only main pushes and preserve current-head, permissions and serialized-deployment guards. Hosted timing/readback is recorded in `docs/VALIDATION.md`; this supersedes REL01's earlier all-browser-before-main policy.
- [x] Verify hosted fast publication and the deployed sidebar: run `43816062043` published `4a1bfd5` in 63 seconds, including 328 unit tests and all fast gates. Fresh 390px Chromium readback matched the full SHA, with stable bottom button placement, feedback above it and no overflow/errors/provider requests. Full PR/manual execution and physical devices remain separate gates.
- [x] Correct the cost test fixture to select its WAV before meeting creation, preserving filename, duration, cost and reload assertions. Independent Chromium/WebKit rerun: 2/2 passed.

## SSOT and PWA gap follow-up — 2026-11-16

Current assessment: **partially aligned, not fully compliant**. [gap.md](gap.md) owns the versioned KB source references, applicability decisions, evidence, priorities and acceptance criteria. This section owns execution status. Historical checked SSOT work below remains a checkpoint, not evidence of complete current compliance. These tasks are follow-up recommendations; this documentation update does not authorize deployment or wholesale UI migration.

- [x] Assess the relevant KB token/component standards against current local code and record evidence-backed gaps and project-specific exceptions in `gap.md`.
- [x] REL01 — Require lint, unit/contracts, build/types, Chromium/WebKit, PWA and artifact verification before publication. Main `01dbe20` passed hosted run `43798887650` (281 unit tests, 297 browser cases passed / 3 skipped) and exact-build production readback. Negative dependency/failure-override mutations were rejected. PR trigger/permission wiring is contract-tested; live PR-trigger execution remains unverified because PR creation was denied by the integration (403). See `docs/VALIDATION.md`.
- [x] REL01 PWA fixture synchronization — Wait for the intentionally nonactivating worker's actual activation-request ACK before fast-forwarding the failure deadline. A controlled delayed-registration run exposed the prior readiness gap; independent Chromium/WebKit runs pass all original protection/failure/recovery assertions without changing application behavior or existing timeouts. See `docs/VALIDATION.md` for the original natural failure's remaining uncertainty.
- [x] DS05 — Parser-backed ratchet and CI gate delivered. Corrective main `b3de14c` passed hosted run `43806474049`: 301 unit tests, SSOT check, 297 browser cases passed / three skipped, both-engine PWA and artifact checks; verify/publish succeeded and exact 390px production readback passed. Initial failed run and fixture red/green evidence remain in `docs/VALIDATION.md`.
- [x] DS02 — Adopt authoritative handwritten CSS with disjoint base ownership and synchronized CSS/HTML/manifest/runtime browser chrome. Independent source/visual review, 314 unit tests, 30 two-engine browser cases, PWA/build/artifact and normal lint/type checks passed locally; hosted publication/readback is tracked in `docs/VALIDATION.md`. This is a local K1 adaptation, not a JSON-generator claim.
- [x] DS01 — Functional style-role migration and scoped acceptance complete: baseline reduced from 354 to 107, with retained literals documented individually. Historical native/owner/animation equality evidence is complemented by six Single/rare-state browser cases and existing memo/theme role regressions. This closes the migration/binding scope, not all UI contrast, responsive or physical-device acceptance; those stay under their owning tasks. See `docs/VALIDATION.md`.
- [x] Tablet stage containment — Fix the separately reproduced 601–1000px stage shrink/overlap before continuing DS01. Independent eight-case Chromium/WebKit checks, maximum text, Single/Table with Reading, real wheel/search/close and fast/PWA gates passed. Main `a65de10` published in run `43823405258` (79s); exact-SHA production containment/control checks passed in fresh Chromium/WebKit. Physical-device acceptance and semantic migration remain open.
- [x] DS04 — Document actual owners/contracts in `docs/UI-COMPONENTS.md` and add an isolated developer-only catalogue. Root visual review scored 90; integrated Chromium/WebKit tests passed 21/21, normal types/lint and 314 unit tests passed, and 15 app artifact hashes stayed unchanged. Catalogue type/lint/npm/CI wiring is included; hosted release evidence is tracked in `docs/VALIDATION.md`.
- [x] DS03 — Consolidated native-preserving Button/IconButton, described Field and controlled Tabs/Tab; Settings/workspace consume shared keyboard navigation and retain draft guards. 421 unit, 37 catalogue, 158 selected application checks passed (two WebKit fullscreen skips), plus four bilingual licence-link keyboard cases and both-engine PWA lifecycle. Full-suite native-playback limitations and pre-change comparison are recorded in `docs/VALIDATION.md`; this closes the bounded interactive-pattern scope, not physical-device or whole-application acceptance.
- [x] DS03 shared Modal focus — Centralize default post-unmount restoration and remove the catalogue's duplicate effect, preserving explicit feature targets. Independent final checks passed 33 catalogue cases, six application dialog/evidence/autosave cases, both-engine mobile keyboard/PWA recovery and all fast gates. Main `315cf89` published in hosted run `43818842320` (69s); exact production SHA and keyboard return passed in fresh 390px Chromium/WebKit. Remaining Button/IconButton/Field/Tabs work stays under DS03; detailed evidence is in `docs/VALIDATION.md`.
- [ ] DS06 — Automated matrix implemented: 60 Chromium/WebKit cases / 528 Axe and overflow state scans passed across ten workflows, 390/768/1440px, both themes and four palettes. Representative screenshots reviewed and named-container semantics repaired. **192 engine/state entries across 41 distinct targets still require manual contrast verification**, so complete contrast acceptance remains open; evidence and limits are in `docs/VALIDATION.md`.
- [x] DS07 — Reproduced missing dark theme while the main application module is delayed. Added a small parser-blocking same-origin, content-hashed bootstrap using the shared preference contract and CSS-owned chrome colors; CSP unchanged. Pinned Node 22.23.3: 395 unit tests, fast gates, 36 Chromium/WebKit startup/appearance/theme cases and both-engine PWA lifecycle checks passed. Physical installed launch remains under REL02/R07. See `docs/VALIDATION.md`.
- [x] DS08 — Added a shared typed Icon size API and migrated 97 application call sites with unchanged SVG dimensions/attributes. Lucide remains the glyph registry; generated speaker artwork stays in its documented decorative exception. Pinned Node 22.23.3: 411 unit tests, fast gates, focused browser checks, 33 catalogue cases and both-engine PWA lifecycle passed; one concurrent WebKit fixture failure and the isolated 6/6 rerun are retained in `docs/VALIDATION.md`.
- [x] DS09 — Retain the existing explicit theme/palette/font/size controls; defer optional system-theme following, density and design kits. The scope decision and future acceptance conditions are in `docs/PRODUCT.md`; no capability or migration is claimed.
- [ ] REL02 — Complete pinned Node 22 release checks and physical iOS/Android installed, offline, suspension, safe-area and screen-reader acceptance.
- [ ] REL03 — Close speaker-model licensing/delivery, labelled matching evaluation and deployed download/offline/mobile recovery gates; retain separate accuracy limitations.
- [x] REL03 evidence correction — Verify the upstream model card's CC BY-SA 3.0 link and reconcile the earlier blanket absence claim in the owning documents. This closes the evidence correction only; ONNX notices/derivation compliance, quality and device/download acceptance remain open.
- [x] REL03 consent copy — Share reviewed-source disclosure across local analysis and provider-transcription confirmation, preserving different data boundaries. Four integrated bilingual cases, original eight voice flows and fast/PWA gates passed. Main `458b2c6` published in run `43824913523` (63s); exact-SHA production read/cancel checks passed in eight Chromium/WebKit language/context scenarios. Windows WebKit sequential link Tab and full REL03 remain open; detailed evidence is in `docs/VALIDATION.md`.
- [x] DOC01 — Reconcile historical SSOT, immersive, fragment and release checklists against owning code and verified evidence; see the scoped 2026-11-16 reconciliation below. Other historical acceptance is retained rather than newly re-audited. Audio-energy delivery is now recorded separately; combined device and model-quality gates remain open.

## Checklist reconciliation — 2026-11-16

Current code and independent review establish the chunk-window stale-load repair (`src/audio/chunked-audio.ts`, `tests/chunked-audio-race.test.ts`), shared immersive player/fullscreen fallback and transcript controls (`src/features/ImmersivePlayback.tsx`), and copied exact fragment metadata/projection (`src/domain/playback.ts`, `src/features/SpeakerReview.tsx`). These implementation tasks are checked below. Hosted Node 22.23.3 run [43798887650](https://github.com/yapweijun1996/PWA-AI-Meeting-Memo-BYOK/actions/runs/43798887650) passed 281 unit tests, 297 browser cases with three explicit skips, PWA lifecycle and artifact checks. See [validation](docs/VALIDATION.md#sequential-task-delivery-and-publication-gate--2026-11-16) for failures, reruns and exact release readback.

Historical dated paragraphs retain their original evidence and are not current release summaries. The earlier token-consolidation checkbox is a checkpoint; current DS01/DS02 debt in [gap.md](gap.md) takes precedence over its claim of complete consolidation. Fragment preservation, group-chat layout, fragment projection and recording-energy halos are complete within their documented automated scope. Immersive attribution effects remain distinct from measured group-chat recording energy. Long synthetic transcripts, roster reachability and fullscreen/error races have automated evidence; combined responsive/device tasks remain open for physical iOS/Android, real screen readers, real-duration/audio/resource limits and physical safe-area/zoom behavior. Acoustic continuity remains open for licensing, labelled evaluation and deployed model recovery.

## Immersive playback — local implementation 2026-11-10

The owner approved the [fullscreen concept](fullscreen-playback-concept.png). The detailed [immersive playback plan](docs/IMMERSIVE-PLAYBACK-PLAN.md) defines scope, behavior, architecture, platform fallback and acceptance. The local implementation remains under validation and is not a claim of release. Preserve the current uncommitted workspace changes and existing playback, evidence, privacy and recovery contracts.

- [x] Establish the current player/fullscreen baseline and test the suspected asynchronous chunk-window switch race; if reproduced, correct it and verify pause, seek and stale-load handling before relying on it.
- [x] Add immersive entry and exit with a shared player, preserved position/rate/play state, native fullscreen when available, in-page fallback, and focus/scroll restoration.
- [x] Build the speaker-avatar and synchronized-caption stage with explicit pause, gap, unknown, overlap, buffering, error and untimed states; preserve source timing and multilingual fragment text.
- [x] Add accessible playback controls and a bounded transcript panel with seek, manual-follow suspension and explicit resume; preserve the existing reference-video exclusion and source correction paths.
- [ ] Complete desktop, tablet and mobile responsive layouts, safe areas, zoom, keyboard, screen-reader and reduced-motion behavior.
- [ ] Run the plan's focused unit/browser and long-recording regressions; verify real browser and physical iPhone Safari/standalone behavior, offline playback and unchanged data. Record versions, evidence and untested limitations.
- [x] Synchronize authoritative product and architecture documentation with the implemented immersive workflow. The current sequential-delivery instruction authorizes per-task commit, main merge and push; device and real-assistive-technology acceptance remains separate.

Local implementation checkpoint, 2026-11-10: the immersive view uses the existing player and clock, with native fullscreen and an in-page fallback, speaker/caption stage, playback controls and bounded transcript. The chunk-window race was reproduced and repaired locally. Chromium native fullscreen and synthetic Chromium/WebKit fallback, overlap, pagination and reference-video checks have been exercised; physical iPhone, installed mode and real screen-reader acceptance remain open. This checkpoint is not a claim of deployment or full completion.

### Immersive review follow-up — 2026-11-10

The [review findings](docs/IMMERSIVE-PLAYBACK-PLAN.md#immersive-review-findings--2026-11-10) distinguish screenshot and local code observations from risks requiring reproduction. The following are open tasks; the review itself did not run browser or device tests.

Local follow-up: a compact collapsible label list, current-position speaker cards, name-confirmation labels, fragment emphasis, visible follow state and separate untimed disclosure are implemented. Checks on Node 25.2.1: lint, typecheck, build and 15 focused playback unit tests passed; the initial immersive browser run passed 20, skipped native fullscreen on WebKit and found three failures. After correcting contrast and isolating the Windows WebKit fixture's media error, the four affected Chromium/WebKit cases passed again, including 320px bounds. The 19-speaker layout regression passed on both engines in the initial run. Physical devices, real screen readers, representative long-recording performance and the project's pinned Node 22 runtime remain unverified; the build reports a non-failing bundle-size warning. These results are local and do not establish publication.

Transcript positioning follow-up: automatic follow now aligns a whole preceding row when possible instead of leaving the first visible row clipped, and reserves room below the current row. Manual browsing still suspends follow. Build and lint passed on Node 25.2.1; six focused Chromium/WebKit cases passed for follow, paging and overlap. Physical devices and rows taller than the viewport remain acceptance items.

Avatar gap follow-up: local presentation retains short same-caption context, and otherwise shows the most recently completed timed caption and its speakers as previous context without marking speech active. Six focused Chromium/WebKit development-server cases cover playing and paused gaps, speaker changes, overlap, seeking before the first caption and source preservation; 15 playback unit tests and lint passed. The initial production build failed because a concurrently added acoustic model dependency was not installed in this workspace; the later integrated build passed.

Status text follow-up: at the owner's request, frequently changing speech/context status text is visually hidden while its descriptions remain available to assistive technology; buffering and playback errors remain visible. The avatar card height stays stable through a short gap. Local build, lint, 15 playback unit tests and eight Chromium/WebKit browser cases passed. Real screen-reader and physical-device checks remain open.

Highlight responsiveness follow-up: foreground media time is sampled on animation frames while retaining boundary-based projections and coarse player controls. Local synthetic native Chromium observation, with `timeupdate` suppressed, changed from 13 mismatched frames and 35.6 ms maximum boundary mismatch to zero mismatches in 154 frames in one post-change run; this does not validate provider timestamps or human-audible alignment. Lint, build, artifact check, 23 focused unit tests and nine Chromium/WebKit browser cases passed; native WAV clock probe was skipped on WebKit. The acoustic dependency is now installed and the local integrated build passed. Assess real recording timestamps, output-device latency and long-transcript/device performance before deciding whether a user-controlled offset or other correction is warranted.

Responsive UX follow-up: stage and dock layout, desktop transcript-width control, full-meeting transcript search, Jump to current, speaker-editor entry, Focus/Reading modes and stage-focused keyboard shortcuts are under local verification. Desktop/tablet/mobile automated coverage does not replace physical-device and screen-reader acceptance; see the immersive plan for exact behavior and outstanding gates.

- [x] Paused position and large-roster attribution: added keyboard-operable Relevant labels only, retaining every overlapping label, explicit unknown attribution, confirmed/unconfirmed names and inactive prior context. Fixed portrait zero-height roster collapse and preserved scroll access to captions. Synthetic 100-label desktop/portrait/landscape cases verify visible names, keyboard focus, playing/paused/gap/untimed states, manual scroll and unchanged sources. Final Chromium/WebKit playback regression: 142 passed / two existing native-fullscreen skips; 455 unit tests, fast gates and both PWA lifecycle runs passed. Native audio, physical devices, screen readers and voice identity quality remain separate gates; see `docs/VALIDATION.md`.
- [x] Improve central caption fragment emphasis using original timing, and validate readable overlap, gaps, multilingual text and stable layout without fabricating word timings.
- [x] Review transcript follow suspension, keyboard interaction, seek/resume behavior, overlap visibility and discoverability of untimed entries; preserve access to all source evidence and focus.
- [x] Reproduced and corrected obsolete play/fullscreen outcomes, delayed exit restoration, rejected-close recovery and preservation of newly focused drafts. Also removed the two-owner creation lifecycle that could replace an attachment input. Final Chromium/WebKit regression: 138 passed / two existing native-fullscreen skips, including 16 deferred-operation and four creation/attachment/reload cases; 421 unit tests, fast gates and both-engine PWA lifecycle passed on Node 22.23.3. Independent host-native audio and physical-device gates remain open; see `docs/VALIDATION.md`.
- [ ] Long-transcript automated measurements completed: 20,000 sources, 100 labels / 101 overlapping captions, bounded 40-row windows, 17,435-character captions, four viewports and both engines; fixed a nested caption scroll trap. Eight stress cases and 142 playback regressions passed, with two existing fullscreen skips. See [measurements and raw evidence](docs/PLAYBACK-PERFORMANCE.md). Remains open for nonzero physical safe areas, phone/zoom acceptance and the observed 16px long-caption fit floor; synthetic timing does not prove real recording duration or audio synchronization.
- [ ] Verify accessible state announcements, focus, touch, contrast and reduced motion with keyboard and real screen readers; complete physical iPhone Safari/standalone and Android acceptance. Record passed, failed and unrun checks separately.
- [ ] Keep automatic meeting-scoped acoustic speaker continuity tracked in [its separate plan](docs/ACOUSTIC-SPEAKER-CONTINUITY.md); do not treat matching labels or overlap words as proof of voice identity. Current state, pitfalls and next steps: [docs/HANDOFF.md](docs/HANDOFF.md). Open: model weight licence, model files in CI, labelled evaluation and threshold calibration, part-by-part comparison panel, Chromium/WebKit and physical-device acceptance.

Updated: 2026-11-06. The owner authorized the core follow-up plan, per-task commits/main merges/pushes and deployment, with final owner testing after delivery. Application code `ce8bd74` passed 85 unit tests, 102 Chromium/WebKit browser cases, both-engine PWA lifecycle and artifact checks; verification and publication succeeded in [run 42189291028](https://github.com/yapweijun1996/PWA-AI-Meeting-Memo-BYOK/actions/runs/42189291028). Exact-build production readback passed. The transferable synthetic owner backup adds one unit test (86 passed locally). See [validation](docs/VALIDATION.md#core-follow-up-delivery--2026-11-06). Production authenticated API validation has not resumed, no new paid request or reservation occurred, and protective reservations remain US$4.85. Physical-device, billing and annotated-quality gates remain open. The four newly added group-chat/audio-reactive tasks are separate from the approved core plan and remain unchecked.

## Handoff — 2026-11-09

Next owner (Codex): see the 2026-11-09 handoff entries at the end of [docs/IMPLEMENTATION-LOG.md](docs/IMPLEMENTATION-LOG.md). Open items: (1) owner runs the 17.5 MB 48 kbps mono file as a new meeting and reports the speaker count and any playback shake on the deployed build; (2) suggest compressing recordings above 24 MB to 48 kbps mono at import; (3) optional browser-side global voiceprint matching across parts (prototype first: sherpa-onnx WASM or Transformers.js, measure time, memory and agreement with the offline result); (4) WebKit chunked seek precision; (5) remaining playback reviewer items: phone padding/`svh`, per-caption aria-label, roving tabindex, `captionsAtTime` memoisation, CJK `line-break`. No billing or key work was done this session.

This file tracks execution. [Product requirements](docs/PRODUCT.md), [architecture](docs/ARCHITECTURE.md), [feasibility](docs/FEASIBILITY.md), [deployment](docs/DEPLOYMENT.md), and [the roadmap](docs/ROADMAP.md) define the detailed contracts. A checked task requires evidence, not just code or a proposed design.

## Working rules

Speaker-switch follow-up, 2026-11-06: reduce event-driven playback lag and short-word-gap flicker while preserving exact attribution. The isolated repair adds bounded foreground media-time sampling, explicitly inactive same-caption gap context, stable headings and numbered anonymous avatars. Source output and confirmation remain unchanged. See [validation](docs/VALIDATION.md#speaker-switch-responsiveness-follow-up--2026-11-06) for the native audio probe and the distinction between clock responsiveness and provider diarization accuracy. Concurrent unrelated workspace edits are excluded from this release.

- Keep the core browser-first, with runtime BYOK and static GitHub Pages hosting. A companion and backend remain optional future modes.
- Preserve speaker correction, original results, source references, and human edits throughout the workflow.
- The user selected unencrypted local browser persistence for keys; keep them out of Git, meeting exports, build artifacts, logs, and caches, and disclose the shared-origin trust boundary.
- Use synthetic fixtures in CI. Live API tests require explicit authorization for the data and potential charges.
- Persist completed work and distinguish provider polling from resubmitting a paid request. Never automatically retry an unknown paid outcome.
- Record app commit, environment, test procedure, and result when completing a validation task. Real-browser, physical-device, and mocked tests establish different things.

## Dashboard IA, playback stage, and SSOT Design System — 2026-11-06

See [product requirements](docs/PRODUCT.md#dashboard-information-architecture-and-ssot-design-system-2026-11-06) and [architecture](docs/ARCHITECTURE.md#stack-and-modules). Local commits `4587ea4`, `4f5d70b`, and `f3d11ee` implement the speaker-review playback layout refinement, dashboard information architecture redesign, and compact interactive topbar.

- [x] Refine `SpeakerReview` playback mode (`4587ea4`): two-column desktop split (`minmax(340px, 0.82fr) minmax(0, 1.18fr)`), compact speaker roster chips, direct jump-to-next-speech action during gaps, quick switch to `Edit speakers` with automatic input focus, and collapsible `Reference video` drawer with `Loaded` badge; verified by 74 unit tests and 24 Playwright speaker-review tests across Chromium and WebKit.
- [x] Reorder Dashboard information architecture and workspace UI/UX (`4f5d70b`): replace the oversized hero with a compact `welcome-banner`, elevate `Meeting library` above the fold, replace the storage KPI card with workflow KPIs (`Total meetings`, `Needs review`, `Completed notes`), unify meeting status badges/CTAs (`Recording`, `Transcribing`, `Needs review`, `Ready`, `Failed`), merge filter/search/sort into `.library-toolbar`, replace the sidebar promotional card with `Needs review` and `Recent meetings` navigation, and add live split-passage preview, drag-and-drop audio upload, sticky bulk bar, and pill-styled memo review actions; verified by 75 unit tests and 64 Playwright browser cases across Chromium and WebKit.
- [x] Implement compact interactive sticky topbar (`f3d11ee`): reduce desktop topbar height from `77px` to `52px`, convert `Workspace` into a clickable home breadcrumb link (`.breadcrumb-root`), and surface the current meeting workflow status `<Pill>` in the breadcrumb on meeting routes; verified by `lint`, `typecheck`, `build`, `check:artifact`, and 14 Playwright layout/accessibility/localization tests on Chromium and WebKit.
- [x] Consolidate remaining scattered CSS hex literals and font-size values into `:root` SSOT Design Tokens (`--text-xs` through `--text-display`, `--bg-*`, `--status-*`, `--speaker-1` through `--speaker-5`) and extract shared speaker-palette/workflow-status helpers so no feature module duplicates visual or status constants.
- [x] Preserve sub-segment fragment metadata (`PlaybackCaption.fragments`: `id`, `start`, `end`, `speakerIds`, `text`, `untimed`) inside `src/domain/playback.ts` when merging consecutive short turns (`gap <= 350 ms`, up to `220` chars) from the same speaker, enabling word/phrase-level highlighting when `fragments.length > 1` and sentence-level highlighting when `fragments.length === 1` without character-count time interpolation.
- [x] Add Web Audio `AnalyserNode` smoothed audio-energy sampling (`energy = prev * 0.75 + current * 0.25`, clamped `0.0–1.0`) in `src/features/usePlaybackClock.ts` to drive bounded `scale(1.00–1.12)` avatar pulse halos exclusively on active speakers while `playing === true`, with graceful fallback when `AudioContext` is unavailable or `prefers-reduced-motion: reduce` is active. Exact silence resets the halo; overlapping labels share recording-level energy, not isolated voice loudness. Native Chromium/WebKit WAV and bounded unit/UI checks are recorded in [energy ownership and limits](docs/PLAYBACK-ENERGY.md).
- [x] Redesign `SpeakerReview` playback view into the WhatsApp-style sequential group-chat stream (`docs/PRODUCT.md#group-chat-playback-stage-audio-reactive-avatars-and-synchronized-captions-planned-2026-11-06`): persistent top 5-speaker avatar stage (`S1`–`S5`, `Idle` vs. live `·|·|·` waveform), centered `Meeting transcript` pill divider, left-aligned chronological chat bubbles with bottom-left speaker avatars, `150–200ms` active bubble color transition, click-to-seek timestamps, multi-speaker overlap support, and smart auto-scroll with `Jump to live` / `Follow playback` pause-on-manual-scroll.
- [x] Add unit and Playwright browser tests (Chromium + WebKit) covering `PlaybackCaption.fragments` word vs. sentence highlighting, active speaker avatar pulse gating (`playing` vs. `paused`/gap/overlap), click-to-seek on group-chat bubbles, smart auto-scroll manual interruption, and `prefers-reduced-motion: reduce` compliance. Ten energy unit cases and six new browser cases complement the existing fragment/follow/source regressions; the final complete application run passed 465 cases with three existing skips. PWA/fast gates and 470 unit tests passed; physical-device/audio-output and real-voice quality acceptance remain separate.

## Synchronized playback improvement — owner authorized 2026-11-06

The owner approved the supplied Playback/Naming mockups and authorized coding, per-task commits, main merges/pushes and deployment. Final owner testing follows delivery. This work uses synthetic fixtures; paid provider validation and independent diarization quality evaluation remain separate.

- [x] Implement and locally verify the core audio-clock synchronization: one `HTMLAudioElement.currentTime` timeline drives active speakers, live captions and transcript highlighting, including pause, seek, speed, end, overlap, gaps and missing timestamps.
- [x] Provide Playback and Edit Speakers modes with a persistent player, desktop two-column/mobile single-column layout, adjustable captions, explicit follow controls and a bounded long-transcript view; preserve source IDs, edits, identity confirmation and CAS.
- [x] Commit/merge/push the independently verified core, publish through the existing trusted-main workflow and read back the served build. Implementation `71c6303` passed 74 unit tests, 90 browser cases and the existing PWA/artifact gates in [run 42167745778](https://github.com/yapweijun1996/PWA-AI-Meeting-Memo-BYOK/actions/runs/42167745778); verify and publish succeeded. Exact-commit production readback and all 18 independent native playback checks passed without provider calls. See [validation](docs/VALIDATION.md#synchronized-playback-workspace--2026-11-06) for scope and remaining device/quality gates.
- [x] Assess the visual/privacy follow-up: numbered/color placeholders and reduced-motion-aware emphasis are included; custom photo upload remains future work with separate storage/backup semantics. Reference video remains explicit, collapsible and excluded from AI input.
- [x] Complete local browser/PWA/artifact checks: 74 unit tests, a 90-case broad browser pass, 20 focused two-engine cases after the final manual-window guard, 18 native Chromium checks and both-engine update checks. Physical-device, native Windows WebKit codec certification and real screen-reader checks remain unrun.

The earlier UI-only follow-up run [42150925350](https://github.com/yapweijun1996/PWA-AI-Meeting-Memo-BYOK/actions/runs/42150925350) was cancelled at its 20-minute browser-dependency installation limit; publication was skipped. Its local 80-case pass remains local evidence only.

## Meeting workspace UI review — screenshot observations 2026-11-05

These are preliminary observations from a user-provided desktop screenshot of a populated meeting workspace. They are not verified defects or evidence of mobile, keyboard, screen-reader, contrast, or runtime behavior. Reproduce with synthetic data before choosing changes; coordinate with the bilingual UX and preset/cost tasks below.

- [x] Review and reduce vertical space without hiding meeting context or actions. In the paired synthetic comparison, first memo text moved upward by 32.45 px on desktop, 98.41 px on English 390px layouts and 63.50 px on Chinese 390px layouts. Six browser cases verify normal-layout text visibility, controls, touch targets and reflow; native zoom, physical devices and screen readers remain separate gates.
- [x] Check the readability and actual contrast of secondary text and status information, including meeting details, audio metadata, version, model, and local-save status; representative English desktop and Simplified Chinese 390px QA at CSS zoom 2× passed with a minimum measured contrast of 5.32:1. Physical-device zoom remains open.
- [x] Review the stale-notes warning and make the available next steps understandable while preserving accepted human edits and source revision history; browser checks cover the warning, current-transcript/generate-another actions and preserved revisions.
- [x] Clarify that generating a new memo creates a new version and may incur a charge; retain the existing explicit confirmation of recipient, data, and estimated or unknown cost. The fee notice and confirmation boundary are browser-tested.
- [x] When a transcript already exists, clarify what the transcription action will do to existing evidence and corrections; browser checks cover source-unchanged replacement/history behavior and preservation of prior evidence.
- [x] Explain the units behind transcript, speaker, and meeting-note counts, including accessible names where needed; recording, history and tab labels are covered by browser assertions.
- [x] Check the discoverability and accessible names of icon-only meeting settings and delete actions; title/name, confirmation and keyboard interaction paths are covered by browser checks. Physical screen-reader certification remains open.
- [x] Review privacy and local-save wording so users can distinguish local storage from data sent to a provider after authorization, including the documented shared-origin boundary; settings/workspace copy and destination confirmation are covered, while physical-device behavior remains open.
- [ ] Complete the combined follow-up across representative desktop and narrow layouts, keyboard and screen-reader access, English and Simplified Chinese, and synthetic states; physical screen-reader and installed-device validation remain separate release gates below.

## Speaker listening and bilingual UX — implemented/local validation 2026-11-05

See the [product requirements](docs/PRODUCT.md#4-review-speakers) and [interactive concept](docs/design/speaker-review-prototype.html). The application path is implemented and locally tested; the concept remains illustrative and neither is proof of diarization accuracy.

- [x] Investigate and implement sample selection on word-level and sentence-level provider responses: 10/20/30-second bounded context windows, distinct example turns, recording-end limits, overlap context and explicit missing-audio/timing states.
- [x] Implement a playback-synchronized, dynamically sized speaker stage using supported transcript timestamps and current assignments; display simultaneous speakers, unknown gaps, untimed data and unconfirmed identity without inventing attribution.
- [x] Connect seek and contextual listening to existing speaker correction, revision invalidation and undo; retain original model output and evidence. Context is labelled as potentially containing other voices.
- [x] Add English and Simplified Chinese controls, translated labels/errors/dialogs and automated accessible-name coverage for the implemented speaker/video review path; UI language remains separate from meeting language and data survives switching. Full screen-reader/device acceptance remains open.
- [x] Validate synthetic word-level, long-turn, overlap, missing-timing and corrected-assignment cases on desktop, narrow layouts, keyboard and both UI languages; the global reduced-motion processing regression is covered separately. Validate the real recording path in Chrome and document limitations.
- [ ] Validate iOS standalone, physical screen-reader behavior and Android installed mode; these require user devices and are retained as release gates.

## Settings persistence amendment — 2026-11-05

The user selected unencrypted storage in this browser for API keys, provider/model selections, and the speech rate. Settings are kept separately from meeting backups; see [provider support](docs/PROVIDERS.md) and [architecture](docs/ARCHITECTURE.md).

- [x] Persist and restore provider keys, model selections and rate in a separate local IndexedDB database.
- [x] Provide persistent key removal and disclose the unencrypted shared-origin trust boundary.
- [x] Detect stale-tab writes and storage failures without silently overwriting saved settings.
- [x] Verify reload, backup exclusion, provider pairing and PWA update protections with synthetic data.

## Provider/model change — 2026-11-05

- [x] Select OpenAI or OpenRouter independently for speech and memo, with editable model IDs and OpenAI defaults.
- [x] Remove direct Deepgram requests while retaining historical provider runs and backups.
- [ ] Complete the remaining live acceptance matrix: production-origin authenticated CORS/account access, current model availability, reconciled provider billing and annotated speaker quality. Exact authorized browser calls and their limitations are recorded in [validation](docs/VALIDATION.md).

## Requested preset and cost usage — 2026-11-05 (implementation and validation)

Requirements: [product](docs/PRODUCT.md#requested-preset-and-cost-visibility-planned-2026-11-05) and [provider contracts](docs/PROVIDERS.md#planned-preset-and-usage-evidence--2026-11-05). The requested preset selects OpenRouter `elevenlabs/scribe-v2` for transcription and OpenAI `gpt-6-luna` for notes. Local/offline checks exercise bounded compaction on one long recording; the paid long-recording memo request predates the current fragment-array transport and does not validate it. See [validation](docs/VALIDATION.md) for scope and limitations. The input cap, semantic review and remaining acceptance checks still apply.

- [x] Add the requested pair as the recommended preset/default for fresh settings. Provider/model customization, independent keys, stale-tab protection and recovery remain preserved; selecting a preset sends no request and has no silent fallback.
- [x] Show each stage’s provider, model, recipient and estimated cost or unknown before the existing send confirmation, with dated rate source, unit and assumptions where available.
- [x] Normalize, validate and persist allowlisted per-attempt usage/cost fields independently of transcript/memo validation, including provider/model, USD reported versus estimate, rate provenance, cache counts and request/billing state. Invalid or absent fields remain distinguishable as unknown; old jobs/backups remain readable.
- [x] Show per-stage usage/cost and meeting-level summaries in processing history. Reported amounts and estimates remain separate; unknown or possibly charged attempts make totals incomplete; restored copies and duplicate attempts are not silently combined.
- [x] Provide English and Simplified Chinese for the implemented preset, usage, cost, errors, unknown and accessible status text; narrow-layout and browser accessibility checks are recorded.
- [x] Add focused synthetic coverage for fresh/upgraded settings, custom models, missing keys, no paid call on preset selection, independent credentials, zero/missing/malformed usage, cache counts, partial totals, old backups, failure/cancellation/timeout and no duplicate submission. Current official pricing remains documentation evidence, not a hard-coded account cap.
- [ ] Validate provider billing reconciliation and current account/model behavior with the user’s keys on the finished deployed site; no automatic retry is permitted.
- [x] Continue the evidence-preserving long-recording path above the serialized input limit with a bounded, confirmed extraction/synthesis pipeline, per-request checkpoints/accounting and reviewed recovery. Synthetic unit/browser/backup/source-revision coverage is recorded in [validation](docs/VALIDATION.md#bounded-long-memo-execution-and-acceptance-tools--2026-11-06). Real multi-stage provider and semantic acceptance remain open; arbitrary-length support and audio splitting are not claimed.

## Completed foundation

- [x] D01 — Retrieve the original KB product design and record the user's browser-first direction.
- [x] D02 — Document product scope, browser architecture, feasibility evidence, deployment, and release gates.
- [x] D03 — Inspect Pages configuration: workflow-based publishing and HTTPS enabled; no working app deployment established by that inspection.
- [x] D04 — Prepare an inactive, pinned Actions example with PR checks and trusted-main publication.
- [x] D05 — Validate documentation links, whitespace, example YAML, embedded shell syntax, and referenced action commits.
- [x] D06 — Commit and push the design package to `main`: `48b706a9a61e76782b0a5f430c149e72d0f9f8e9`.

## Phase 0 — validate the browser speech route

Dependency: the agreed product contract. Use a minimal browser harness; application foundation work can proceed with synthetic data while live evaluation prerequisites are pending. A real speech provider remains a gate for the speaker-aware release.

- [x] V01 — Define the candidate speech/memo provider matrix, including separate key requirements, metadata, limits, lifecycle, and pricing basis.
- [ ] V02 — Prepare and annotate a small private, consented evaluation set covering Chinese/English, Singlish, ERP terms, 2–5 speakers, noise, overlap, short replies, silence and a long recording.
- [ ] V03 — Complete authenticated production-origin CORS, request-header, supported-format, response-visibility and account-access verification for each candidate. Unauthenticated preflight probes are recorded as partial evidence only.
- [x] V04 — Demonstrate real speaker/time evidence from the durable Scribe candidate in the user’s MP3: five anonymous labels and preserved word timing were delivered and reviewed in Chrome. Independent identity/accuracy remains unresolved.
- [ ] V05 — Measure transcription errors, speaker confusion, unknown coverage, number/date errors, human correction time, runtime, and actual cost against an annotated subset.
- [ ] V06 — Measure device memory and practical input limits; verify valid audio chunks, source offsets, and cross-chunk speaker mapping when needed.
- [x] V07 — Test timeout, disconnect, broken stream, cancellation, and provider-job recovery without hidden resubmission or SDK retries.
- [x] V08 — Record the selected provider, supported browsers, observed limitations, and remaining blockers in the feasibility document.

Acceptance: direct browser operation and usable speaker/time output are demonstrated with recorded evidence. An imported or text-only transcript does not satisfy automatic speaker separation. The proposed 10–15-minute review target per hour of audio is evaluated against a manual baseline, not reported as an achieved capability.

## Phase 1 — scaffold the PWA and build checks

Dependency: product and architecture decisions. Synthetic UI/storage work does not depend on paid provider access.

- [x] F01 — Create the TypeScript/Vite app, choose compatible dependency versions, commit the npm lockfile, and pin the local/CI Node major.
- [x] F02 — Implement project-base configuration and hash navigation for `/PWA-AI-Meeting-Memo-BYOK/`.
- [x] F03 — Build Meeting Library, New Meeting/Import, Processing, Speaker Review, Transcript Editor, Memo Review, and Settings screen foundations.
- [x] F04 — Establish accessible controls, responsive layout, compact evidence player, safe areas, opaque theme-aware system chrome, and mobile form sizing.
- [x] F05 — Add manifest identity, start URL/scope, application icons, and install guidance matched to the deployment base.
- [x] F06 — Implement scoped/versioned app-shell caching and a truthful offline state; bypass provider traffic and user content in response caches.
- [x] F07 — Implement waiting-worker notification, draft-safe user-controlled activation, visible update progress, and failure recovery.
- [x] F08 — Add the documented lint, typecheck, unit, build, and production-path browser scripts using synthetic fixtures.
- [x] F09 — Verify local clean install/build, hash-link refresh, manifest/assets/worker paths, offline shell, and update from build N to N+1.

Acceptance: a runnable static app and repeatable checks exist. Provider quality and full meeting processing may still be pending; those capabilities are not advertised as complete.

## Phase 2 — local meetings, evidence, and speaker corrections

Dependency: F01–F04. Begin with validated synthetic/imported evidence; preserve the distinction from real provider output.

- [x] S01 — Define versioned schemas and stable IDs for meetings, audio, runs, speakers, segment revisions, review operations, memo versions, and jobs.
- [x] S02 — Implement short IndexedDB transactions and revision-checked multi-tab writes with a supported writer-lock/lease strategy.
- [x] S03 — Add meeting creation/edit/delete and audio import, metadata, persistence state, playback, and object-URL cleanup.
- [x] S04 — Import plain text and structured transcripts with schema/resource validation; leave absent speaker/time/audio evidence explicit.
- [x] S05 — Build speaker samples, naming/confirmation, unknown identity, overlap indicators, and independent run/chunk label namespaces.
- [x] S06 — Implement transcript text edits, source playback, single/bulk reassignment with impact preview, speaker merge, segment split, and undo.
- [x] S07 — Preserve immutable original outputs and revision lineage; ensure historical citations survive merge/split and source changes mark memo review stale.
- [x] S08 — Handle quota/persistence denial, missing audio, interrupted writes, and deletion of this meeting's related records without touching unrelated origin storage.
- [x] S09 — Add versioned JSON/full backup export and validated restore, including ID collisions, absent audio, migrations, and exclusion of credentials.
- [x] S10 — Verify real-browser transactions, reload/restore, multi-tab conflicts, quota failures, corrections, and undo using meaningful fixtures.

Acceptance: meeting data and corrections survive reload and backup/restore. Original and revised evidence remain distinguishable and replayable where audio exists.

## Phase 3A — BYOK audio processing and recovery

Dependency: Phase 0 provider decision and Phase 2 storage/evidence contracts.

- [x] I01 — Implement provider-specific key selection, explicit forget, safe rendering, and redacted errors. The original memory-only store was later replaced by user-requested local IndexedDB persistence.
- [x] I02 — Implement the selected speech adapter with verified capability checks, normalized output, sanitized provenance, and explicit SDK retry settings.
- [x] I03 — Add data-destination confirmation, dated stage estimates, unknown-rate handling, and explicit authorization before submission.
- [x] I04 — Implement supported audio preparation in bounded workers; preserve independent channels and source offsets and reject unsupported inputs gracefully.
- [x] I05 — Persist job intent, per-chunk results, provisional stream state, and separate execution/billing status.
- [x] I06 — Implement pause/cancel/reload recovery, key re-entry, verified file re-selection, and polling of recorded provider job IDs where supported.
- [x] I07 — Handle ambiguous paid outcomes through review; prevent automatic resubmission from the scheduler, SDK, worker, or connectivity event.
- [x] I08 — Run authorized browser integration and failure tests for the recorded OpenRouter Scribe and OpenAI/OpenRouter memo calls; provider/model, browser, usage and outcomes are recorded without storing private recordings or keys in Git. Production-origin and account-wide reconciliation remain separate gates.

Acceptance: a real supported recording produces usable local evidence, completed results survive interruption, and uncertain requests are never silently resubmitted.

## Phase 3B — memo generation, human review, and export

Dependency: Phase 2 reviewed evidence. Real audio-to-memo acceptance also depends on Phase 3A.

- [x] M01 — Implement the memo adapter with bounded input, structured validation, refusal/truncation handling, and source-preserving extraction/synthesis when needed.
- [x] M02 — Generate summary, discussion, decisions, action items, open questions, and risks with validated segment/revision references.
- [x] M03 — Keep owner/date/amount unknowns nullable; preserve relative date wording, meeting timezone, and the distinction between suggestions and decisions.
- [x] M04 — Add item accept/edit/reject and transcript/audio navigation; validate that a reference is both resolvable and appropriate for human review.
- [x] M05 — Propagate source changes to stale review state; regenerate into a new version without overwriting accepted human edits.
- [x] M06 — Export Markdown, TXT, and versioned JSON with review/unknown state; verify the complete recording-to-reviewed-memo-to-backup/restore flow.

Acceptance: users can inspect the evidence behind every supported memo claim, correct it, preserve their edits, and export a faithful result. Valid JSON and existing source IDs alone do not establish factual accuracy.

## Phase 4 — GitHub Actions publication and release hardening

Dependency: runnable app, passing documented checks, and authorization for publication. An initial synthetic-data scaffold can be published after Phase 1; a speaker-aware product release requires all applicable P0 gates above.

- [x] R01 — Documented acceptance of the shared owner-hostname trust boundary for this personal GitHub Pages Beta; a dedicated hostname remains recommended before sensitive production use.
- [x] R02 — Review the inactive workflow against the real package/scripts and current action/runtime compatibility, then activate `.github/workflows/pages.yml`.
- [x] R03 — Verify that PRs only check, failed checks prevent publication, only trusted `main` publishes, stale commits are skipped, and only `dist/` is uploaded.
- [x] R04 — Configure/recheck the `github-pages` environment branch restrictions; keep provider keys out of workflow and build inputs.
- [x] R05 — Complete an authorized deployment and record the source commit, successful Actions run, deployment URL, and deployed asset/build identity.
- [ ] R06 — Complete authenticated production-origin CORS/account access and installed-launch checks; HTTPS, hash refresh, worker scope, cache behavior and static unexpected-network checks are already recorded as PASS.
- [ ] R07 — Test physical iPhone Safari/standalone and Android Chrome/installed behavior, including phone suspension, keyboard, safe areas, touch, zoom, accessibility, and overflow.
- [ ] R08 — Exercise the full storage, audio, billing/recovery, evidence, memo, and privacy matrix in the roadmap; establish measured supported file/device limits.
- [x] R09 — Verify deployed N-to-N+1 update behavior, active-draft/request protection, old-client assets, migration compatibility, and revert/forward-fix recovery.
- [x] R10 — Update README and provider/support documentation to match shipped behavior and report PASS/FAIL/NOT RUN/N/A with evidence for every applicable release gate.

Acceptance: a verified deployed version completes the real speaker-aware workflow on its declared browser/device set. Unsupported cases remain visible, and a successful deployment is distinguished from an installed client's update.

## Later work

These items are outside the first P0 release and must not become hidden prerequisites.

- [ ] B01 — Microphone capture with clearly documented sources and permissions.
- [ ] B02 — Richer waveform, ERP templates, glossary, and additional browser-validated engines.
- [x] B03 — Evaluate optional encrypted backups and their recovery/key design; design evaluation complete, implementation deferred. See [optional capability evaluation](docs/FUTURE-EVALUATION.md).
- [x] B04 — Evaluate browser-local inference or an optional companion with explicit installation, authentication, and data ownership; evaluated and deferred pending measured device/quality evidence. No runtime added.
- [x] B05 — Evaluate live transcription/diarization, meeting-platform audio access, collaboration, and cross-device synchronization as separate scopes; four distinct scopes assessed and deferred. No capability shipped.

## Group-chat playback delivery checkpoint - 2026-11-06

The sequential group-chat view is implemented: fixed N-speaker roster above the bounded transcript, left-aligned bubbles with names/avatars/timestamps, exact fragment emphasis, overlap attribution, 180ms active color transition, state-preserving seek, explicit follow recovery and separately paged untimed evidence. Audio-energy halos were open at this historical checkpoint; the 2026-11-16 delivery above now owns their evidence. Local checks: 88 unit tests, 28 existing two-engine speaker/language cases and four updated/new group-chat cases passed; lint/type/build/artifact and both-engine PWA checks passed. Publication still requires the trusted-main workflow and served-build readback. Physical-device and real-provider gates remain open.

## Current next action and evidence

Fragment projection checkpoint (2026-11-06): `dcb2ef1` retains copied source IDs, nullable times, speaker IDs, text and explicit untimed status. The renderer now highlights exact source fragments; bubble/gap navigation seeks while preserving play/pause state and clears old bounded sample cues. Local verification: 88 unit tests, 26 Chromium/WebKit speaker-review cases, lint/type/build/artifact and both-engine PWA checks passed. Historical integration and publication status at this checkpoint is superseded by the 2026-11-16 reconciliation above. Subsequent audio-energy delivery is recorded above; physical-device and real-media limits remain separate acceptance gates.

The browser application, bounded long-memo pipeline and automatic Pages publication workflow are implemented and published. Exact source identities, successful runs and the latest scoped production readback are maintained in [validation](docs/VALIDATION.md); historical dated checkpoints below are not the current release identity. Real provider, annotated quality and physical-device acceptance remain separate open gates. Use [the owner test pack](docs/RELEASE-ACCEPTANCE.md), including its synthetic full-backup generator; optional B01-B05 decisions are in [the evaluation](docs/FUTURE-EVALUATION.md). The owner selected BYOK entry on the finished website; development does not create or transfer keys automatically. Use a private, consented recording and keep recordings/keys out of Git and CI.

| Evidence | Current result |
| --- | --- |
| Design and implementation on `main` | Each completed task has its own committed/pushed checkpoint in [implementation evidence](docs/IMPLEMENTATION-LOG.md) and Git history |
| Latest scoped application release | `4e8a413`, [run 44078416649](https://github.com/yapweijun1996/PWA-AI-Meeting-Memo-BYOK/actions/runs/44078416649): verify and publish PASS on Node 22.23.3. Local: 520 unit tests, 39 catalogue cases, both-engine PWA and artifact PASS. Full browser run: 608 PASS / 3 skipped / 1 timing FAIL; unchanged timing case passed three isolated reruns. See [validation](docs/VALIDATION.md). |
| Production readback | Exact served `4e8a413cbcc4ab6602a8528964692e7ad1f7c23f`; fresh Chromium/WebKit passed 38/38 hosted cases, including favicon palette/reload/cross-tab synchronization, responsive language/appearance controls, draft preservation and local-only recovery. Provider/model traffic blocked; real-worker evidence is the separate local PWA run. |
| Historical additional local acceptance | Earlier v1/v2 compatibility, native Chromium playback and synthetic-owner-archive checks remain checkpoint evidence in validation; they are not fresh device or codec acceptance |
| Active auto-deployment | [Trusted-main workflow](.github/workflows/pages.yml) checks before publishing only `dist/`; no provider keys are used |
| Historical releases and observed failures | Preserved in [validation](docs/VALIDATION.md), including the current full-suite timing excursion and its passing isolated reruns; historical checkpoints are not current release identities. |
| Live provider/device evaluation | Exact authorized browser calls and Chrome speaker/time delivery are recorded; annotated model quality, production account/CORS reconciliation and physical-phone acceptance remain NOT RUN |

Remaining acceptance gates are deliberate and stay unchecked:

| Tasks | Required external evidence |
| --- | --- |
| V02–V03, V05–V06 | Consented annotated recordings, authenticated provider/account checks, quality/cost/review-time measurements and real device/resource limits |
| I08 | Authorized browser integration is recorded; future provider/account changes still require a fresh run |
| R01 | The personal Beta accepts the shared owner-hostname trust boundary; a dedicated hostname remains an optional hardening step before sensitive production use |
| R06 | Hosting/static/offline checks PASS; authenticated production-origin provider CORS and installed launch still NOT RUN |
| R07 | Physical iPhone/Android Safari/Chrome and installed-mode tests |
| R08 | Complete release matrix, including the outstanding real provider and physical-device evidence |

B01-B05 remain optional beyond P0; B03-B05 checkmarks record design evaluations, not implementation. B01 and B02 remain unimplemented. A deployed beta and passing mocked tests do not replace real speaker-aware product acceptance.

When starting work, confirm current repository state. When finishing a task, add the relevant commit or sanitized verification reference, update the checkbox, and identify any failed or unrun acceptance check. Keep detailed verification procedures in the linked documents rather than duplicating them here.

## UI redesign phases (mockup v1.1) - 2026-11-07

Visual direction only; no business logic, storage schema, provider or pricing change. Mockup-only content (recording, Templates, notifications, duration/storage statistics, user name) is intentionally not implemented.

- [x] Phase 1 - app shell: collapsible desktop sidebar (icon rail, accessible names, `localStorage` preference), tablet rail by default below 1024px, mobile drawer unchanged. Mobile bottom navigation and design-token realignment were deliberately not done: the existing drawer is retained and tokens need a contrast review first.
- [x] Phase 2 - dashboard and library: empty library hides KPI cards, toolbar and banner and keeps one primary action; populated library keeps real counts only; search clear control.
- [ ] Phase 3 - meeting detail and AI states: audited only, no change; existing stages already map to real workflow states and `MeetingWorkspace.tsx` is high risk.
- [x] Phase 4 (partial historical checkpoint) - 7 viewports from 320x568 to 1440x900 on both engines: no horizontal overflow and no axe wcag2a/2aa/22aa violations on the empty dashboard. Physical devices and real screen readers remain NOT RUN. Dark theme is now implemented; selected theme-role checks do not establish complete DS06 contrast/visual acceptance.

## Screenshot UI batch — 2026-11-17

The sidebar footer, provider confirmation alignment and Chinese labels, four Settings tabs, global error dismiss alignment and Evidence Review layout are implemented and automatically verified. Final local regression: 472 unit tests; 497 browser passes, three existing skips, zero failures; both real-worker PWA lifecycle checks pass. See [the scoped report](docs/UI-FOLLOWUP-2026-11-17.md). This adds no checklist completion: the 146/182 denominator and 36 unchecked acceptance/implementation items remain unchanged. Owner visual acceptance and physical-device/provider/voice/manual-contrast gates remain open.

## 2026-11-22 release and follow-up

This record tracks release evidence and remaining work. The earlier checklist and its historical denominator remain intact. No aggregate percentage is assigned to this set of implementation, validation and follow-up rows.

| Work item | Status | Evidence or dependency |
| --- | --- | --- |
| Real baseline transcription | PASS | One 80:39 recording, 11,865 passages, 14 labels, `9da7bcf`. Speaker accuracy is NOT_RUN. |
| Real baseline Pi completion | FAIL | Stopped at 17 attempts and 704/11,865 passages. The next-request 256 KiB failure was reproduced offline. The original live trigger remains unconfirmed. |
| Pi memo fixes release | PASS | `7bedb94`, Actions `44912511932`, build `3ed33be58ef5256d`. R8 approved receipt, recovery and update changes. |
| Topbar and weekly notice release | PASS | `be16b1c`, Actions `44946603638`, build `24a6a6ae6d249583`. RUI2 approved; the palette button is separate. |
| Released-main local compile, unit, lint, SSOT, build, artifacts and PWA | PASS | 681 unit passes and Chromium/WebKit PWA pass on Node 25.5.0. Project and CI use 22.23.3. |
| Released-main full browser suite | FAIL | 819 passed, 7 failed, 5 skipped. Same seven failures as the original baseline on this Mac. |
| Compaction branch verification | PASS | `task/b2-c2` at `cf38e8a`, 710 unit passes and 12,000-passage/60-round mocked browser pass in both engines on host Node 25.5.0. Full suite reported no new failures. |
| Compaction final review and merge | BLOCKED | R9–R13 findings were addressed on the branch. R14 aborted without a verdict. Obtain a completed independent review, integrate on `be16b1c` or newer main, and verify the integrated diff before publication. |
| Pi default-on | BLOCKED | Owner wants it with the compaction release and updated readiness text. Pi remains optional and unchecked. Keep explicit BYOK, data and charge confirmation. |
| Pi on the owner's long meeting with the released build and future compacted context | NOT_RUN | Separate the released-build regression retest from measuring completion and output quality with compaction. |
| Voice precision branch unit verification | PASS | `task/b3-voice` at `41ab4f0`, 702 unit passes on host Node 25.5.0. BUG-008 fixed on branch; BUG-009 partially addressed. |
| Voice precision independent review and real-recording evaluation | BLOCKED | Review the branch and use the owner-confirmed production meeting JSON as a local reference outside the repository. Prioritize fewer wrong merges and score missed/unresolved pairs separately. |
| Cited speaker-name suggestions | BLOCKED | `task/v2-intro-ui` has a partial panel based on the detector spike with 17 synthetic test passes. Portable rejection metadata requires a schema change and compatibility checks. |
| Topbar palette button acceptance | NOT_RUN | `task/b3-palette` is in progress. Existing palette controls remain in Settings. |
| Physical phone and screen-reader acceptance | NOT_RUN | Browser responsive scope is desktop, WebKit 390×844 and Chromium 412×915. Device installation, suspension, safe areas and assistive technology need physical/manual evidence. |

See [the validation record](docs/VALIDATION.md#2026-11-22-live-baseline-audit-and-releases) and [production checklist](docs/PRODUCTION-CHECKLIST.md) for release evidence and open gates.
