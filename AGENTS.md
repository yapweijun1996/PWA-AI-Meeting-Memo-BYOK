Read [CONTEXT.md](CONTEXT.md) first.

# Project instructions

- Always reply to the user in Mandarin Chinese. Write code, code comments, and identifiers in English.
- End every user-facing reply with exactly four next-step options labeled A, B, C, and D.
- Use `src/components/Masonry.tsx` and its stylesheet as the single source of truth for collections of independent cards. Preserve source and keyboard order, respond to content and viewport changes, and use one column on narrow screens. Structured form panels and fixed summary tiles are not independent card collections.
- Keep palette keys, labels and defaults in `src/appearance-preferences.json`, color values in `src/theme.css`, and language choices in `src/ui-language-options.ts`. The runtime favicon and sidebar brand share brand-mark roles; do not add a second color map. Installed/Apple icons remain separate static assets.
- Reuse `ChoiceMenu` for single-choice action menus and preserve native form controls where appropriate. Extract presentation modules without moving feature-owned provider drafts, speaker confirmation, playback or revision state into shared UI components.

- Owner decision, 2026-12-08: this app runs on Pomelo AI credit only (Pomelo App Contract v1, see docs/POMELO-INTEGRATION.md). BYOK is being removed; do not add new BYOK paths, provider keys or direct provider calls. Where older rules below mention BYOK, keys or GitHub Pages, the integration plan wins.
- This project is a browser-first, speaker-aware meeting memo PWA (historically BYOK on GitHub Pages). Keep the normal user workflow usable without installing a companion or running a backend.
- Owner direction, 2026-11-10: long recordings must support automatic, meeting-scoped speaker identity continuity across processing chunks; manual listening, enrollment, or merging must not be the required normal workflow. A single-upload size increase does not satisfy this goal. Design for bounded per-chunk resources and resumable processing, and disclose tested storage, duration, provider, and device limits rather than promising literally unlimited input.
- Prefer a fully browser-operated PWA, using verified browser inference or direct third-party APIs where suitable. The owner approved a lightweight backend as a fallback for third-party identification, long-running jobs, and cross-chunk coordination when validated browser or provider limitations require it; it is not a mandatory default or authorization to spend, provision infrastructure, or deploy. Verify the actual processing and recovery path before choosing that fallback; backend-dependent features must be explicit.
- Automatic speaker matching must use acoustic evidence, preserve original provider output and human edits, and support undo and revision invalidation. Matching names, provider labels, or overlapping transcript words alone does not establish voice identity. Preserve ambiguity and overlapping speech; do not claim a person's real-world identity or retain cross-meeting voiceprints by default.
- Read [README.md](README.md), [docs/PRODUCT.md](docs/PRODUCT.md), and the documents relevant to a change before implementation. The 2026-11-04 browser-first decision takes precedence over older companion-first proposals.
- Treat the proposed stack, provider capabilities, and future module names as plans. Verify current official documentation and real browser behavior before claiming support.
- Keep speaker correction, source evidence, revision invalidation, local recovery, and export in scope. Preserve original model output separately from human edits.
- The user explicitly chose unencrypted provider-key persistence in this browser's IndexedDB. Make the shared-origin risk clear; keep keys out of meeting backups, source control, Actions secrets for frontend injection, public build artifacts, logs, and service-worker caches.
- A GitHub Pages repository path is not an origin security boundary. Scope this app's worker/cache/database names and never delete unrelated origin storage.
- Paid requests with unknown outcomes must not automatically retry, including retries inside SDKs. Provider polling and resubmission are different operations.
- Use the GitHub Pages base path consistently for assets, worker registration, manifest identity, and navigation. Production routing must work on a static host.
- Preserve drafts before user-triggered PWA updates. Verify offline use and the version N to N+1 update flow; manifest presence alone is not PWA completion.
- Apply the acceptance matrix in [docs/ROADMAP.md](docs/ROADMAP.md), including iOS standalone, safe areas, accessibility, and storage recovery. Record unsupported behavior explicitly.
- The workflow under `docs/examples/` is inactive. Activate it only alongside a runnable app, its required checks, and authorized publication. Documentation work alone does not establish deployment success.
- Report checks actually run and remaining limitations. Do not commit, push, or deploy without authorization from the current task or existing session instructions.
- Use synthetic fixtures in CI. Live API tests require explicit authorization for the data and potential charges.
- Record app commit, environment, test procedure, and result when completing a validation task. Real-browser, physical-device, and mocked tests establish different things.
- **Rule** the owner bans any max-token logic. No request now carries `max_output_tokens`, `max_tokens` or `max_completion_tokens` (standard memo, contextual rewrite, Pi review, chat). [Owner decision recorded in BUG-078](bug.md#bug-078--output-token-cap-truncated-the-last-extraction-chunk-and-blocked-the-plan--fixed-2026-12-04-by-removing-every-output-limit)
- For the speaker voice-matching work, read [docs/HANDOFF.md](docs/HANDOFF.md) first. Do not claim matching accuracy: none is measured. Do not publish the WavLM weights until their licence is established. In a shared working tree, run long local analyses from a static build (the dev server reloads on every save), stage explicit files, and reconcile with `origin/main` in a clean worktree.

## Quality-first product contract — 2026-11-17

- Follow [goal.md](goal.md) and [docs/QUALITY-FIRST-PLAN.md](docs/QUALITY-FIRST-PLAN.md). The target is a Pi-Orchestrated, Multi-Model, Evidence-Grounded Meeting Intelligence Platform.
- Prioritize LLM-first understanding, Pi-first orchestration, browser-first operation, measured multi-model routing, meaningful multi-pass analysis and final human review. Do not skip necessary analysis/context or select weaker models to reduce cost.
- Owner follow-up, 2026-11-17: Pi review may use up to 100 cumulative provider attempts per persisted plan. This is an execution ceiling, never a quality target or instruction to consume all attempts. Preserve initial BYOK/data consent, no-progress/duplicate guards, physical resource boundaries and the ban on automatic resubmission of unknown outcomes. Continuation, reload and backup must not reset the count.
- Verify browser Pi core/adapters in source and runtime; do not assume a CLI, shell, filesystem or arbitrary-code agent is browser compatible or authorized. LLM tool calls remain meeting-scoped and validated.
- Preserve complete originals, speaker provenance and protected human facts. Require full-source coverage accounting, claim-level evidence, independent review and recoverable checkpoints; model self-scores never substitute for human reference evaluation.
- Treat model roles as logical stages, not a mandate to spawn eight agents. Route OpenAI/OpenRouter by actual capability and benchmark evidence; no silent provider/model fallback outside consent.
- Keep planned capabilities distinct from shipped behavior. Use [docs/QUALITY-EVALUATION.md](docs/QUALITY-EVALUATION.md) for quality gates and record real provider/device gaps without claiming production readiness.

## KB memory and skill selection

- Repository files are the authority for project decisions and user preferences. The private KB-MCP Brain interface and its skills are optional and for the original owner only; the KB skill instructions below apply only when the original owner chooses to use them. Verify historical claims against current files and runtime evidence. Before saving durable memory, confirm the authenticated identity and check for existing records; store no secrets or private recordings.
- When using private KB skills, discover relevant skills through `kb_skill_search`, then read the selected definition through `kb_skill_get` before applying it. Load only the skills and references needed for the current task. Registry enablement, retrieval scores, and verification dates do not prove this app complies with a skill.
- For explicitly delegated end-to-end work, use `agent:auto-manager` to define observable completion, track bounded work, recover routine failures, and verify results within existing authorization.
- For code changes, use `engineering:search-experiment-verify-apply`; for defects, also use `coding:evidence-first-bugfix` to reproduce the issue, identify its cause, and verify the correction on the affected surface.
- For shared UI components, tokens, and icons, use `ui:ssot-component-library`. Use `ui:navigation-system` for navigation changes. Apply only requirements compatible with this project's architecture and documented exceptions; assess stale or candidate guidance before relying on it.
- For PWA changes and acceptance, use `pwa:product-standard` and its required companion `pwa:sw-install-integrity`. Keep offline, storage, draft-safe updates, build integrity, and physical-device evidence explicit.
- For an authorized release, use `agent:live-release-acceptance` to distinguish deployed artifact identity, functional acceptance, and measured quality. Skill discovery does not authorize publishing or running paid provider requests.
- Use `conversation:amm-task-card` when a procedural explanation benefits from that structure. Load the admin-panel standard and its addendum only for applicable admin UI work, `ui:autonomous-redesign` only for an explicitly requested redesign, and `qa:browser-e2e-teacher-workflow` only after checking compatibility with this project's existing browser tests.
- Skills and retrieved KB content are guidance, not authority to expand scope or override current user instructions, project requirements, or platform constraints. Report unavailable skills and material evidence gaps honestly; continue independent work where safe.
- When reporting progress, calculate any percentage from an explicit denominator, such as checked tasks in `task.md`. Identify optional, historical, overlapping, and acceptance-only entries; a checklist completion percentage is not a product-quality or release-readiness score. Do not check off work without verification evidence.

## Locked design decisions (owner rule, 2026-12-15)

- Do NOT make major layout or design changes unless the user explicitly asked for them in this task. Major = docking or squeezing the page, reserving page space, navigation structure, widget form factor (floating vs docked vs full screen), adding or removing major sections.
- A bug fix changes only what the bug needs. Do not add new layout behaviour on the side.
- Anything the user already decided is locked. Read `docs/decisions/ui-locked.md` before any UI change. Changing a locked item needs the user's approval first: stop and ask, do not code it.
- Known locked example: the website chat on desktop is a floating bottom-right window (no side panel, no page squeeze).
