# Open bugs and audit findings (current)

Audit date: 2026-12-03, baseline `3cbd7a9` on `main`. This file is the **current, short index**. The long historical register with evidence, fix directions and BUG-001…BUG-063 stays in [BUGS.md](BUGS.md); do not duplicate entries between the two. New IDs continue from BUG-064. Related plans: [improvement.md](improvement.md), [task.md](task.md).

Evidence labels: **confirmed** (reproduced by running code in this audit), **source-reading** (seen in code, not reproduced at runtime), **untriaged** (observed, cause not analysed). Nothing here was run against a real provider; there is no API key in the audit environment.

## Verification run summary (2026-12-03)

| Check | Result |
| --- | --- |
| `tsc -b`, `eslint`, SSOT check, `npm audit --omit=dev` | clean (0 vulnerabilities, 49 debts within baseline) |
| Vitest | 805/805 passed (87 files) |
| `npm run build` + PWA build | passed (largest chunk 956 kB, above the 500 kB warning) |
| Playwright Chromium desktop (450 cases, 3 workers) | 431 passed, 19 failed on first run; 18 were stale tests (fixed below), 1 still fails |
| Playwright Chromium mobile, Pixel 7 profile (desktop suite at phone width) | 94 failed first, 82 on a calmer re-run; classified in BUG-072. A dedicated phone suite (12 cases, Pixel 7 and iPhone SE size) now passes |
| Playwright WebKit | **not run**: the cloud environment cannot download WebKit and only Chromium 1243 (Playwright 1.64.1 wants 1248, worked around with a symlinked browser path) is present |
| Pages workflow | run for `5e8e0c0` completed with success (verify and publish); the earlier push `a537145` was cancelled by the newer one, as the workflow intends. `a537145` had one lint error (unused variable) that `5e8e0c0` fixed |

## Open

### BUG-065 — "Single and rare immersive states bind semantic roles at 390px" times out
- **Severity** test / possible UX. **Status** confirmed, reproduced in isolation on desktop Chromium (`tests/browser/speaker-review.spec.ts:2797`, exceeds 60 s even with one worker).
- **Cause** unknown: it could be a slow fixture or an immersive-player hang at 390 px. Related to the open BUG-001 family.
- **Next** run with trace on, find which step stalls, then fix the app or the fixture.

### BUG-066 — Pre-send key probe can report a valid key as rejected — FIXED 2026-12-03
- **Fix** the keyed request is retried once before the no-cors reachability probe runs, so a single transient failure is no longer reported as a rejected key (`key-check.ts`, unit test added).
- **Severity** UX / availability. **Status** source-reading ([key-check.ts](src/providers/key-check.ts)).
- If the keyed GET fails for any network reason and the unauthenticated `no-cors` GET then succeeds, the result is `invalid` and the run is blocked with "key was rejected". A transient failure, a proxy that strips `Authorization`, or a CORS preflight failure all take that path. The probe also sends `Content-Type: application/json` on a GET, which forces a preflight that is not needed.
- **Fix direction** retry the keyed request once; report `blocked` (not `invalid`) unless OpenAI's known no-CORS 401 pattern is met; drop the JSON header on GET; show a "retry check" action instead of "update the key".

### BUG-067 — "Ask the meeting" chat spend is not tracked or locked — FIXED 2026-12-03 (locking, overlap and per-message usage display)
- **Fix** a chat message now registers as a running request through the shared runner (blocks memo jobs, navigation guards and a second request) and takes the same cross-tab Web Lock as memo jobs. Browser test added. Update 2026-12-04: each chat message now ends with a usage line (requests, input/cached/output tokens, cost). Cost is labelled "est." unless the provider reported it, and a request that returned no usage counts as "cost not reported". Update 2026-12-04 (later): each message's usage is also saved into the meeting record (`chatUsage`, newest 200, schema version 2, included in backups; older builds cannot import such a backup). The chat text itself is still not saved.
- **Severity** billing visibility. **Status** source-reading ([meeting-chat.ts](src/jobs/meeting-chat.ts), [MeetingChat.tsx](src/features/MeetingChat.tsx)).
- Chat requests create no `Job`, no usage or cost record and no unknown-outcome state, so spend does not appear in the meeting's accounting. The "busy" guard uses in-tab state only, so a memo pipeline running in another tab can overlap with chat. A saved `propose_memo` draft has no provider usage attached.
- **Fix direction** record per-message usage in accounting, take the same Web Lock as the memo jobs, and say in the UI that chat is not counted if that stays so.

### BUG-068 — Chat history grows without bound — FIXED 2026-12-03 (cap only; model-window compaction still open)
- **Fix** (2026-12-04, replaces the first 120,000-character cap) `compactChatHistory` keeps the newest whole turns that fit the budget (the route's 75% request ceiling minus the system prompt and a 256 KiB turn reserve) and replaces older turns with one local digest of what was asked and answered. The digest is deterministic, makes no paid request, carries forward across repeated compactions and is announced in the chat. Since 2026-12-04 the default budget is also capped at 90% of the model's 272K-token long-context price tier (2x input pricing above it), a best-effort limit because bytes per token is estimated; a checkbox in the chat panel switches to the full 75% window ceiling. Tool results of dropped turns are not kept in the digest.
- **Severity** availability. **Status** source-reading. The whole in-memory history is resent on every turn; there is no compaction or window check, so a long chat will eventually fail at the provider with a context error. This is the same gap as the open "75% window compaction for Pi" item.
- **Fix direction** compaction at about 75% of the declared window, shared with the Pi review path.

### BUG-069 — Gap-fill coverage union keys off a display string — FIXED 2026-12-03
- **Fix** memo versions now carry `mergedFromMemoId`; coverage uses it and only falls back to the label for versions saved before this change. Unit test covers a relabelled version.
- **Severity** wrong-result risk. **Status** confirmed by reading ([coverage-ledger.ts](src/domain/coverage-ledger.ts)). `agentCoverage` merges base coverage only when `memo.model.includes("merged gap-fill")`. If that label changes or is localized, merged memos silently report lower coverage.
- **Fix direction** store an explicit `mergedFromMemoId` or `kind: "gap-merge"` field on the memo version and test it.

### BUG-070 — Model window table has one entry — FIXED 2026-12-04
- **Fix** declared windows now live in `src/domain/model-windows.ts`, keyed by normalized model id (`openai/` prefix and letter case ignored). Both `gpt-6-luna` and `gpt-6.1-sol` list 1,050,000 tokens on the OpenAI model pages (read 2026-12-04; max input 922,000, higher price above 272K input tokens). Unknown models still fall back to the 80,000-character budget on purpose. The 105,000-character budget itself remains an uncalibrated planning value.

### BUG-071 — Failure path can mask the original provider error
- **Severity** UX / recovery. **Status** source-reading ([memo-pipeline.ts](src/jobs/memo-pipeline.ts)). The `catch` block calls `persist` before rethrowing. If that save fails (quota, concurrent write) its error replaces the provider error and the job may stay `in_flight`. Reload recovery exists and is tested, but the message the user sees will be wrong.
- **Fix direction** wrap the recovery save, keep the original error and attach the save failure as a secondary note.

### BUG-072 — Mobile viewport run: classified (82 failures on re-run, not 94)
- **Severity** mostly test-only. **Status** classified 2026-12-03. Re-running the failing files on a Pixel 7 profile with 2 workers and a 90 s timeout gave 141 passed / 82 failed.
- **~70 are desktop-only selectors timing out.** At phone width the persistent sidebar is a drawer, so tests that click "New meeting" or a sidebar link wait forever; the page itself is correct (it shows "Create your first meeting" and an "Open navigation" button). These are not product bugs. A separate phone suite now covers the mobile shell (see task AUD05 and `tests/mobile`).
- **~12 need a look and stay open:** `memo-density.spec.ts` (note block measures 110.8 px against a desktop limit of 100 px), `evidence-review-race.spec.ts` and `memo-reading.spec.ts` (transient "Saving…" / "Saved locally" text never visible, probably too brief to observe on a phone), `settings-appearance.spec.ts:158` (sidebar version text hidden behind the drawer), and five `speaker-review.spec.ts` layout cases (offsets 357/375 px and a 9.5 px drift at phone width, lines 2310, 2490, 2985, 3027, 1717). They may be desktop-sized expectations rather than defects; decide case by case.

## Fixed in this audit

### BUG-064 — Stale browser tests after the unified memo pipeline (18 cases)
- **Severity** test-only. **Status** fixed in this commit, 24/24 affected cases pass.
- `memo-pi-recovery.spec.ts` (13 cases) treated the new free key probe (`GET /v1/models`, `GET /api/v1/key`) as an unexpected request; the helper now answers the probe and still rejects any other call.
- `memo-pipeline.spec.ts` capped a request at 80,000 characters although the model window is now 105,000; the size check for retained word-level data was loosened accordingly.
- `memo-standard-recovery.spec.ts` seeded 1,500 passages, which no longer split into several chunks with the larger window; it now seeds 4,000.
- `providers.spec.ts` (2 cases) expected "Pending confirmation" text inside the editable action note; commit `5b963ad` moved those fields into a read-only summary line.
- **Why it mattered** these failures existed on `main` and were not detected because the Pages workflow runs the full browser suite only on pull requests and manual runs (see IMP-028).

## Not a bug, but a limit of this audit
- WebKit and physical iOS/Android were not exercised. Real-provider behavior, prompt-cache hits and live UI screenshots are still unverified.
