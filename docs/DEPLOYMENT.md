# Deployment controls and legacy GitHub Pages workflow

For the root-path image and new-owner setup use [hosting](HOSTING.md). The retained [Pages workflow](../.github/workflows/pages.yml), PWA build rules and recovery checks are documented here. Recorded Pages releases in [validation](VALIDATION.md) establish only those builds. The reference under `docs/examples/` is inactive.

## Initial verified configuration (before implementation)

Read-only GitHub API inspection returned:

```json
{
  "build_type": "workflow",
  "html_url": "https://yapweijun1996.github.io/PWA-AI-Meeting-Memo-BYOK/",
  "https_enforced": true,
  "status": null,
  "active_workflow_count": 0
}
```

The last field summarizes the separate Actions workflows API call; it is not a Pages API field. The screenshot and live result agree that Settings > Pages > Build and deployment > Source is GitHub Actions. This initial snapshot predates the runnable app. Later publication must be established independently by a successful run and served-build checks.

## Build and release contract

Use a static Vite build producing `dist/`, an npm lockfile, and the same pinned Node major locally and in CI (Node 22.23.3 is the tested runtime). The package defines these scripts:

| Script | Expected responsibility |
| --- | --- |
| `npm run lint` | Application/catalogue source, tests and explicitly maintained build/config helpers |
| `npm run typecheck` | Application, tests and catalogue/config type checking without emitting JavaScript |
| `npm run test:unit` | Noninteractive domain/storage-adapter tests |
| `npm run build` | Production static assets and generated PWA files |
| `npm run test:e2e` | Browser smoke and critical recovery tests against the production build at its project base path |
| `npm run check:ssot` | Parser-backed per-file/rule design-debt and simple-class owner ratchet; no baseline writes |
| `npm run catalogue:build` / `catalogue:preview` | Developer reference in ignored `private-fixtures/catalogue-dist`, previewed locally on 4183 |
| `npm run test:catalogue` | Independent Chromium/WebKit shared-component contracts, including type check and isolated catalogue build |
| `npm run test:pwa` | Two-engine lifecycle checks: request/editor protection, activation/progress/failure, saved draft, previous assets and forward recovery |
| `npm run check:artifact` | Static-only dist contents, manifest identity/scope and known credential/fixture pattern checks |

The E2E script must start a static preview server and shut it down, with Playwright configured for the same base path. Offline/update flows need dedicated tests; a dev-server run is insufficient. These scripts and Playwright tests are present; `test:pwa` additionally checks update activation and `check:artifact` checks the release boundary.

The active workflow uses one read-only `verify` status. Every selected run performs lint, unit/contracts, the SSOT ratchet, build (including TypeScript), and the static artifact check. Main pushes use this fast lane without installing test browsers. Pushes changing only `docs/**` or Markdown skip the workflow; PRs have no path filter, so documentation PRs still receive their verification status.

PRs targeting `main` also run Chromium/WebKit application tests, independent catalogue contracts and PWA lifecycle checks. Manual dispatch runs those full checks by default; clear `run_full` for fast checks only. Scheduled nightly runs also select full checks. Scheduled and manual runs are check-only. The catalogue build does not replace `dist`. Browser regressions can therefore reach a direct-main deployment before a full run detects them; run affected browser checks locally before pushing UI or lifecycle changes.

Only a successful **push** to `main` uploads `dist/` and can publish. The `publish` job requires `verify` and retains the latest-main-head check. Failed prerequisites skip publication, with no failure override. Verification concurrency is scoped by event and ref, preventing a manual check from cancelling a main-push check; deployment remains serialized without cancellation. The existing `github-pages` environment restriction remains `main` only. The workflow under [examples](examples/github-pages.yml) remains an inactive reference.

Wait for an active code publication to finish before pushing a documentation-only closeout. The current-head guard requires an exact SHA: a newer skipped documentation head would otherwise suppress that older run's publication without starting a replacement run. The release owner must verify publication before the closeout, as in the sequential delivery workflow.

Full runs install the locked Playwright Chromium/WebKit versions and OS dependencies before executing the built app. Provider requests remain mocked/synthetic; this does not validate authenticated account access or physical phones. `tests/release-workflow.test.ts` protects fast/full selection, verification order, documentation filtering, absence of failure overrides, PR/manual isolation and deployment permissions/head guard. Static contracts do not substitute for hosted execution and release readback.

The example uses action commit pins taken from the official Vite deployment guidance and checked for existence against their official repositories on 2026-11-04. Review pin updates and transitive dependencies normally; a resolvable commit alone is not a security audit.

## Project path and navigation

The default deployment base is:

```text
/PWA-AI-Meeting-Memo-BYOK/
```

The workflow supplies the public `VITE_BASE_PATH` setting. Vite reads it as `base`, defaulting to the repository path. Derive app asset URLs and service-worker registration from `import.meta.env.BASE_URL`. This variable contains only a public path, never a key.

Use hash routing initially, such as `/PWA-AI-Meeting-Memo-BYOK/#/meetings/<id>`, so static-host navigation and refresh do not need server rewrites. A custom 404 router workaround is unnecessary for this design.

Derive manifest `id`, `start_url`, and `scope` from that base. For the default deployment they are `/PWA-AI-Meeting-Memo-BYOK/`; resolve manifest icons under the same directory. Register the worker at `<base>sw.js` with `<base>` scope. A root-path deployment uses `/sw.js` on its own origin.

Build and lifecycle-test scripts derive public asset paths relative to `dist/` and convert native filesystem separators to `/`. Precache URLs never include the build directory itself. The canonical URL list participates in cache identity, so a path-only change produces a new release cache. The artifact checker parses the generated list as JSON and requires canonical, unique, in-scope URLs matching every actual artifact file except the worker, including the app index. This prevents a Windows build from silently caching fallback HTML at incorrect `dist\\...` URLs.

Test the built app with the trailing-slash project URL, direct hash links, reload, assets, manifest, installed launch, offline launch, and worker scope. If a dedicated hostname is later used at its root, change the base and plan a storage/identity migration.

## Credential and artifact rules

CI needs GitHub's scoped deployment token/OIDC permissions; it does not need an OpenAI, OpenRouter, or user key. Never inject provider credentials through `VITE_*`, other build substitutions, an HTML file, or a bundled configuration.

Upload only `dist/`. Do not upload the repository root, `.env` files, recordings, backups, logs, or real transcripts. Tests use synthetic fixtures and mocked provider responses; paid integration evaluations are separate explicit runs, never every pull request.

Keep build jobs at `contents: read`. Grant `pages: write` and `id-token: write` only to the deploy job, tied to the `github-pages` environment and the successful build artifact. Preserve the verified `main` environment restriction. Do not use `pull_request_target` to execute contributor code with deployment permissions.

The workflow does not cancel an already running deployment. Pending-run ordering is not a release chronology guarantee, so the deploy job also verifies that its commit is still the current `main` head before publishing. Use a normal revert/new commit for rollback rather than redeploying an old arbitrary run.

## Origin isolation and browser policy

`https://yapweijun1996.github.io/PWA-AI-Meeting-Memo-BYOK/` and other project paths on `https://yapweijun1996.github.io` have the same origin. Database/cache names reduce accidental collisions but do not prevent same-origin scripts from accessing storage. This follows from the default Pages project URL and browser origin rules. [GitHub URL layout](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages), [MDN origin storage](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy)

Use a dedicated hostname for production isolation before storing sensitive meetings, or explicitly accept the whole owner-hostname trust boundary for a personal prototype. Changing hostnames does not move existing local data; offer export/import. This is a production hosting gate, not a requirement to install a companion.

Bundle scripts locally and use a tested CSP appropriate to the selected provider hosts, workers, and media. Static Pages does not provide an application server for arbitrary response-header configuration. A CSP meta tag can enforce a useful subset but cannot supply every header directive, and cannot create COOP/COEP isolation. Do not rely on multithreaded WASM or a service-worker header shim to make the first visit work. Verify actual hosting headers and `crossOriginIsolated` before enabling optional capabilities. [MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy), [MDN cross-origin isolation](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated)

## Publication and installed-client updates

Actions deployment and an installed PWA update are separate events. A new site artifact may be live while an open client still uses the previous worker.

When an update is confirmed and pending writes have finished, resolve the registration's current waiting worker before requesting activation. A newer waiting worker can replace the one shown when the prompt first appeared; an obsolete worker must not receive the activation request. If no current worker is waiting, either reload an already-activated update or report the activation failure without discarding drafts.

The source commit appears under Settings as the public build identity; production assets are content-hashed. A waiting-worker prompt offers user-triggered activation. Active requests and open editors block activation, pending local writes must finish, and local save errors prevent reload. A rollback also needs a new build identity and a compatible storage schema; never repair an update by deleting all origin storage.

The build embeds a SHA-256 digest for each app-shell file in the worker. At install, the worker fetches the canonical URLs with `cache: "reload"` and the expected integrity values in one `Cache.addAll()` operation. A stale HTML, script or other shell response rejects the install. Failure discards only a newly created candidate cache and preserves an existing cache of the same version during rollback. Navigation uses the active worker’s cached index. The local two-build test covers rejection, offline launches and explicit upgrade in Chromium and WebKit. [Acceptance evidence](RELEASE-ACCEPTANCE.md#local-browser-release-checks)

Retain or deliberately handle assets used by old open tabs. Test missing old lazy chunks after a deployment and show a recoverable update prompt. Avoid introducing extra lazy splits in the first version before their recovery path exists.

## Release verification and rollback

Before first publication, confirm all build/check scripts work, the environment permits `main`, and the production path passes local smoke tests. After an authorized deployment, record the commit, successful run URL, artifact, deployment URL, and browser checks separately.

Verify HTTPS, JS/CSS/worker/icon responses, base path, provider CORS, no unexpected third-party requests, offline/reload behavior, and N-to-N+1 update recovery. Test with synthetic data before a real meeting and record actual browser/device versions.

For a bad release, revert its code on `main` and pass the same pipeline. Check storage backward compatibility first. A destructive migration may require a forward fix or explicit backup/restore; reverting JavaScript alone cannot undo a database migration.

## Diagnose a failed provider request

1. In the meeting, expand **Processing history**. Record the stage, displayed outcome, billing state and HTTP status if present. An HTTP 401 confirms an authentication rejection. Check the Pomelo session and gateway account access in Settings. A connection that ends without a result is recorded as **outcome unknown**. Check Pomelo billing before authorizing any new submission.
2. Read the full **Build** value under **Settings → About** and the engine or browser version from the browser’s About screen. For a Pages release, match the full build value to the Git commit in the deployment run. Local builds can use a separate label. A worker cache ID identifies the static shell and is recorded separately.
3. The support record needs only the build, browser/version, stage, outcome, billing state and HTTP status or a short error category. A maintainer can reproduce this tuple against the matching artifact with synthetic inputs. Keep API keys, meeting and speaker names, screenshots, recordings, transcripts, raw responses and meeting backups local.

## Official deployment references

- [GitHub custom Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- [Vite static deployment and pinned example](https://vite.dev/guide/static-deploy.html)
- [Vite environment variables](https://vite.dev/guide/env-and-mode.html)
- [Service-worker registration and scope](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register)

The sidebar displays the package version and build identity and can check the current registration for a waiting update. Manual checks do not activate a worker. Activation remains user-confirmed and uses the same draft/request guards as the main update notice. Development mode and unavailable registrations report that checks cannot be completed.

## Local speaker model assets

Voice matching needs a pinned WavLM model (about 101.7 MB q8 ONNX plus three small configuration files) and a single-thread ONNX WASM runtime (about 26.9 MB). The build handles them in one of three states, written to `speaker-assets/manifest.json`:

| Status | When | What ships |
| --- | --- | --- |
| `ready` | `SPEAKER_ASSET_SOURCE` points at a verified source directory | Runtime and model, all hash-verified |
| `remote_model` | No source set and `onnxruntime-web` is installed (the Pages build) | **Only the runtime** (MIT, from the installed package, hash-verified). The browser downloads the weights from Hugging Face after consent |
| `unavailable` | The runtime cannot be found or does not match the pinned hashes | Nothing; the feature reports itself unavailable |

- All of `speaker-assets/` is deferred and never precached. `public/speaker-assets/` is git-ignored; the model files are not in the repository.
- Route B (see [SPEAKER-MODEL-DOWNLOAD-DESIGN.md](SPEAKER-MODEL-DOWNLOAD-DESIGN.md)): after the user confirms, the browser fetches the four model files from `huggingface.co` at the pinned revision, verifies size and SHA-256, and stores them in an app-scoped cache that Settings can delete. The CSP `connect-src` lists `https://huggingface.co https://*.hf.co` for this. The service worker ignores cross-origin requests.
- `scripts/prepare-speaker-assets.mjs --source <verified-probe-public> --output public/speaker-assets` prepares a full local set for development. `SPEAKER_ASSETS_REQUIRED=1` makes anything other than `ready` a build error.
- **The published demo's voice matching is not yet verified end to end.** A CI-style local build produced `remote_model` and passed the artifact check; the download itself has not been run from the deployed site, and WebKit, offline reload and phone memory are untested.
- The upstream card links CC BY-SA 3.0. Consent links the reviewed sources and states that the pinned ONNX conversion's notices/derivation compliance remains open; runtime downloading does not settle it. Exact evidence is in [SPEAKER-MODEL-SELECTION.md](SPEAKER-MODEL-SELECTION.md#licence-evidence-correction--2026-11-16).
- The Pages artifact now carries about 27 MB of runtime files. GitHub rejects files over 100 MiB; the ONNX weights are about 97 MiB and are not committed.
