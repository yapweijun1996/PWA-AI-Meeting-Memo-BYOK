# Meeting Memo repository context

Last checked: 2026-12-23 (source and repository checks).

Meeting Memo is a browser-first PWA for recording or importing meetings, reviewing speakers and transcripts, and producing evidence-linked notes. The browser owns meetings and recovery data in IndexedDB. Visitors have a device-scoped allowance for a short transcription and standard memo. Signed-in cloud AI uses Pomelo account credit. OpenAI and OpenRouter labels identify model families or adapter choices behind the gateway.

Read [AGENTS.md](AGENTS.md) for shared rules and [README.md](README.md) and [product requirements](docs/PRODUCT.md) before implementation. Use [FEATURES.md](FEATURES.md) to find implementation status and [task.md](task.md#current-focus) to locate current work. Dated records describe the builds they name.

## Repository map

| Location | Owns |
| --- | --- |
| [src/App.tsx](src/App.tsx), [src/features/](src/features/), [src/components/](src/components/) | Hash navigation, workspace, UI and shared components |
| [src/domain/](src/domain/), [src/storage/](src/storage/) | Evidence and revisions, schemas, IndexedDB, backups |
| [src/audio/](src/audio/), [src/multidevice/](src/multidevice/) | Capture, audio import/playback, voice inference, recording session preview |
| [src/pomelo/](src/pomelo/), [src/providers/](src/providers/), [src/jobs/](src/jobs/) | Sign-in and gateway, request adapters, billing and recovery |
| [src/pwa/](src/pwa/), [public/](public/), [hosting/](hosting/) | Install/update, static assets, production HTTP server |
| [tests/](tests/), [scripts/](scripts/), [catalogue/](catalogue/) | Contracts, browser tests, build/evaluation tooling and component catalogue |

## Run, test and release

- Run and test using [README development](README.md#development). Match the checked-in [.node-version](.node-version).
- For a release, read the [hosting runbook](docs/HOSTING.md), [verification matrix](docs/ROADMAP.md#verification-matrix) and [owner acceptance pack](docs/RELEASE-ACCEPTANCE.md). Search `Device and accessibility cases` or `Production provider and billing cases` for the relevant procedure. [Deployment controls](docs/DEPLOYMENT.md) include the retained Pages workflow and PWA build/update rules. Live deployment and physical-device acceptance need their own evidence and authorization.

## What to read by task

| Task | Read |
| --- | --- |
| Common UI, appearance or navigation | [UI components](docs/UI-COMPONENTS.md) and [architecture's SSOT section](docs/ARCHITECTURE.md#ssot-design-system-protocol). Read [locked UI decisions](docs/decisions/ui-locked.md) and search `Locked design decisions` in AGENTS.md before changing UI. |
| Capture, interruptions, live parts or multi-device preview | [Recording](docs/RECORDING.md). Search `Transcribe while recording`, `On start-up`, or `Multi-device recording`. |
| Playback, speaker review or audio timing | [Product requirements → Review speakers](docs/PRODUCT.md#4-review-speakers) and [playback performance](docs/PLAYBACK-PERFORMANCE.md). In architecture, search `Playback synchronization boundary`. |
| Automatic voice continuity or model assets | Start with [speaker handoff §4](docs/HANDOFF.md#4-how-it-works) and search `Code map` and `Risks and blockers`. Read [acoustic continuity](docs/ACOUSTIC-SPEAKER-CONTINUITY.md) and [speaker asset delivery](docs/DEPLOYMENT.md#local-speaker-model-assets) for the affected path. |
| Sign-in, model choice, destinations or credits | [Pomelo integration](docs/POMELO-INTEGRATION.md) and [provider support](docs/PROVIDERS.md). |
| Memo generation, Pi, chat or evidence review | [Product requirements → Generate and review a memo](docs/PRODUCT.md#6-generate-and-review-a-memo), [product goal](goal.md), and [quality-first plan](docs/QUALITY-FIRST-PLAN.md) sections 4, 7 and 8. For older Pi behavior search `2026-11-22 released behavior` in [Pi readiness](docs/PI-MEMO-READINESS.md). |
| Storage, revisions, long import or restore | [Architecture → Storage and transaction rules](docs/ARCHITECTURE.md#storage-and-transaction-rules), [backup design](docs/REC03-BACKUP-RESTORE-DESIGN.md), and the backup and processing limits in [README](README.md#processing-boundaries). |
| PWA, offline use or hosting | [Architecture → PWA lifecycle](docs/ARCHITECTURE.md#pwa-lifecycle), [hosting](docs/HOSTING.md), and [verification matrix](docs/ROADMAP.md#verification-matrix). |
| Defect, acceptance or earlier evidence | [Current focus](task.md#current-focus) points to issue intake. In [validation history](docs/VALIDATION.md), search for the affected feature, build SHA or date. In `task.md`, search for a task ID or the dated heading. |

## External dependencies

| Service | What stops without it | Replacement or handoff |
| --- | --- | --- |
| Pomelo issuer and AI gateway | Account and balance, cloud transcription, live-part speech, memo generation, chat and rewrites | Register the new origin with an authorized issuer and configure the public endpoints. A replacement service must implement the browser-facing identity, gateway and accounting contracts. [Pomelo integration](docs/POMELO-INTEGRATION.md) |
| HTTPS static host | First visit and new PWA artifacts | Use a new dedicated origin and a matching base path. Plan backup/restore for old-origin data. Cloud Run and GitHub Actions are deployment choices. [Hosting](docs/HOSTING.md) |
| Hugging Face model delivery | Voice embedding on a fresh browser when weights are missing locally | Use a verified local model cache or adapt the pinned asset source and verify size, integrity and distribution rights. [Speaker asset delivery](docs/DEPLOYMENT.md#local-speaker-model-assets) |
| YouTube | Optional explicitly loaded video comparison | Adapt the URL parser, player and hosting policy for another source, or omit video references. [Reference video requirements](docs/PRODUCT.md) |
| npm registry and Playwright downloads | Clean builds or browser provisioning without a populated cache | Use a mirror or pre-populated cache compatible with the lockfile and Playwright browser versions. [Development](README.md#development) |

The optional Pomelo OS embedded mode relies on its host bridge. The multi-device preview uses a same-browser mock. The provisional network adapter would need a recording-session service, Turnstile and signed object storage before it can support real devices. [Pomelo integration](docs/POMELO-INTEGRATION.md#embedded-mode) · [Recording preview](docs/RECORDING.md#multi-device-recording-preview)

Repository files are the authority for project decisions and contain the orientation, rules, code and checks used for local work. The private KB-MCP memory and skills are optional and for the original owner only. Production access to the issuer, credit account, DNS, hosting and release environments must be arranged separately for the new owner.
