# Improvement backlog (current)

Audit date: 2026-12-03, baseline `3cbd7a9`. This is the **current short list**. The detailed backlog IMP-001…IMP-027 with prerequisites and effort stays in [IMPROVEMENTS.md](IMPROVEMENTS.md); new items continue from IMP-028. Bugs are in [bug.md](bug.md), execution in [task.md](task.md). P0 protects data or billing or gates acceptance, P1 advances a core workflow, P2 improves an established one, P3 optional. S / M / L is relative effort.

| ID | Pri | Effort | Item |
| --- | --- | --- | --- |
| IMP-028 | P0 | S | **DONE 2026-12-03 (nightly schedule added).** **Run the full browser suite on `main`.** The Pages workflow skips it on push, so 18 failing tests sat on `main` unnoticed (BUG-064). Add a nightly `schedule` and a post-deploy full run, or run Chromium on every push and keep WebKit/catalogue/PWA for PRs. Keep the deploy gate fast. |
| IMP-029 | P1 | S | **Derive test fixtures from product constants.** Tests hard-code 80,000 characters and 1,500 passages. Import `memoWindowChars` and size fixtures from it so a window change cannot silently stop chunking. |
| IMP-030 | P1 | M | **PARTLY DONE:** `tests/mobile` with Pixel 7 and iPhone SE-size projects (16 cases) exists; BUG-072 is closed and the remaining phone-layout defects are BUG-073 to BUG-076. **Add a real mobile project.** Add Pixel 7 and iPhone profiles to `playwright.config.ts` with an explicit mobile-only spec list (shell, workspace, memo reading, new meeting, settings) instead of running the desktop suite at phone width. Triage BUG-072 first. |
| IMP-031 | P1 | S | **Reproducible browser provisioning.** The audit sandbox had Chromium 1243 while Playwright 1.64.1 needs 1248, and WebKit could not be downloaded. Document the pinned browser path, or cache browsers in CI/cloud images, so WebKit coverage is not environment-dependent. |
| IMP-032 | P1 | S | **DONE (retry before rejecting).** **Harden the key probe** (BUG-066): retry once, distinguish "blocked" from "rejected", no JSON header on GET, "retry check" action. |
| IMP-033 | P1 | M | **DONE 2026-12-04:** chat is a running request with the cross-tab lock, shows and saves per-message token/cost usage, and compacts history to the 75% window budget with a local digest. The default budget also stays under 90% of the 272K long-context price tier, with a panel checkbox to use the full window. **Chat accounting, locking and compaction** (BUG-067, BUG-068): usage per message in accounting, shared Web Lock with memo jobs, 75% window compaction shared with the Pi review path. |
| IMP-034 | P1 | S | **DONE:** explicit `mergedFromMemoId` marker and a shared declared-window registry (luna and sol). **Explicit gap-merge marker** on memo versions (BUG-069) and a per-model window table with a calibration note (BUG-070). |
| IMP-035 | P0 | M | **Real-provider smoke run.** One paid, bounded run per route covering chunked extraction, hierarchical merge, Pi gap-fill, `read_known_notes` dedupe and chat. Record usage to verify prompt-cache hits (`sessionId`), the window estimate and the auto output limit. Needs owner authorization and a key. |
| IMP-036 | P2 | M | **Screenshot verification on live-shaped data.** Capture desktop and 390 px screenshots of the memo layout, coverage view and chat panel with a long synthetic meeting; review them before further layout work. |
| IMP-037 | P2 | L | **Split the largest modules.** `MeetingWorkspace.tsx` is 2,756 lines and `memo-agent.ts` 1,009. Extract cohesive panels (memo reader, evidence, chat host) with their existing tests as the safety net. |
| IMP-038 | P2 | S | **Code-split the main bundle.** `index-*.js` is 956 kB (Vite warns above 500 kB). Lazy-load the speaker review, immersive playback and Pi/agent paths; chat already loads on demand. |
| IMP-039 | P3 | S | **Surface the coverage ledger in the memo header** with the unread ranges as a one-click "review these passages" action, once BUG-069 is fixed. |

## Recommended order
1. IMP-028, IMP-029 (cheap, stop silent regressions). 2. IMP-032, IMP-034 (small correctness fixes). 3. IMP-035 (needs the owner's key and approval). 4. IMP-033, IMP-030, IMP-036. 5. The rest.
