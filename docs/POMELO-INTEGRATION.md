# Pomelo AI integration

Owner decision, 2026-12-08: use Pomelo sign-in and Pomelo AI credit for Meeting Memo. The checked-in browser client implements the integration locally in [src/pomelo/](../src/pomelo/). This document describes the checked-in boundaries. Live service readiness, account access and a successful paid production run require separate verification.

## Browser contract

| Surface | Request or behavior | Source |
| --- | --- | --- |
| Standalone sign-in | Public app ID `meeting-memo`. OAuth authorization code with PKCE, issuer `/apps/meeting-memo/oauth/authorize`, `/oauth/token` and `/oauth/revoke` under the same app prefix. Register the full origin plus Vite base path as the redirect URI, including the trailing slash. | [session.ts](../src/pomelo/session.ts) |
| Account | Bearer-authenticated `/apps/api/v1/me` reads company/account and available credit. Sign-in tokens, refresh state and account data use browser local storage in standalone mode. | [session.ts](../src/pomelo/session.ts) |
| Visitor | After the visitor confirms a transcription or standard memo, `POST /v1/anon/session` with `app: "meeting-memo"` and a browser-local UUID v4 obtains a 100-point grant. Bearer-authenticated `GET /v1/anon/session` checks the existing grant. The gateway matches the app ID to the request origin. | [visitor-session.ts](../src/pomelo/visitor-session.ts) |
| Speech and standard notes | Gateway `/v1/audio/transcriptions` and `/v1/responses`. The selected adapter and model determine the request shape. | [api.ts](../src/providers/api.ts) |
| Pi, chat and rewrite | Pi selects the Responses or chat-completions adapter against the same gateway. Contextual rewrite uses Responses. | [memo-agent-transport.ts](../src/providers/memo-agent-transport.ts), [meeting-chat.ts](../src/jobs/meeting-chat.ts), [contextual-rewrite.ts](../src/providers/contextual-rewrite.ts) |
| Credit and recovery | Account balance and top-up are issuer features. Speech point estimates are model- and duration-dependent. Local intent, attempt and result records preserve explicit review of interrupted paid submissions. | [pricing.ts](../src/pomelo/pricing.ts), [jobs/](../src/jobs/) |

Defaults and public build overrides are defined in [config.ts](../src/pomelo/config.ts). `VITE_POMELO_ISSUER` changes the issuer origin and `VITE_POMELO_GATEWAY` changes the gateway base URL, including its version prefix. `VITE_POMELO_SIGNIN=1` opens sign-in in a production build. The [Docker build](../Dockerfile) sets it; the retained Pages workflow does not. These are public values. A different issuer or gateway origin also needs the `connect-src` allowlist in [index.html](../index.html) and corresponding CORS settings. The embedded host has its own origin checks.

The app's Settings exposes separate model-family selections and model IDs. It has no provider-key entry. Startup attempts to clear legacy keys from the settings record and ignores those keys in memory if the write fails. Legacy field names remain for compatibility. The normal paid path sends the Pomelo bearer token. See [settings initialization](../src/providers/credentials.ts).

Saved meetings use the browser origin's IndexedDB. The OAuth account's company ID is present in account metadata. The repository does not key meeting storage by company, and changing accounts does not isolate local meetings. Use browser profiles or separate origins where local data must be isolated. [Meeting store](../src/storage/repository.ts)

## Visitor processing

- Free credit is scoped to this browser's device ID on the Meeting Memo origin. The client creates the grant only when needed, stores its device ID, token and expiry in app-scoped local storage, and reads `X-Pomelo-Anon-Remaining` after AI requests. An explicit later attempt can renew an expired token with the same device ID. Session details stay out of meeting exports.
- Visitors use the existing speech and standard memo gateway endpoints with `Authorization: Bearer pga_...` and `X-Pomelo-App: meeting-memo`. Pomelo selects the models and enforces supported formats and the point budget. Free transcription returns text. After confirmation, the browser decodes supported recordings, including MP3 and AAC in MP4/M4A where supported by the browser. It sends 16 kHz mono PCM WAV in sequential attachments of at most 4 MiB and keeps the stored original. Decoding uses memory for one saved file or existing recording part at a time. A decode failure is shown before sending audio. The point budget still limits usable duration, and provider quality requires live verification.
- The gateway can refuse a request while points remain if that request would exceed the balance. The app explains both insufficient and exhausted credit, keeps the local recording and saved results, and offers sign-in to continue. Switching between visitor and account billing requires fresh memo consent. An uncertain outcome never causes automatic resubmission.
- Pi review, contextual rewriting, meeting chat, live-part transcription and hosting multi-device sessions use the account path. The multi-device preview retains its join-code guest workflow.

## Embedded mode

A Pomelo OS iframe can opt in through `?host=os`. The bridge checks its configured host origin and supplies an access token held in page memory. The popup fallback uses the sign-in flow. A replacement embedded host must update the bridge and hosting frame and microphone policies together. The standalone app can run without this integration. [OS bridge](../src/pomelo/os-bridge.ts) · [Hosting headers](../hosting/server.mjs)

## Handoff and activation

- To retain the service, arrange issuer registration, redirect/CORS access, a company account with credit and gateway access to the selected models. Use the new owner's origin and deployment credentials.
- To replace it, implement the issuer and gateway contracts above or adapt the checked-in clients. Verify supported model payloads, credit and error semantics, cross-origin behavior, and interruption recovery. Keep paid retries explicit. Local workflows remain usable signed out.
- Company-scoped meeting storage, a gateway-driven model picker and Pomelo ticket creation were proposed in the original migration plan. The current code retains origin-scoped storage and configured model choices. The OAuth scope declaration alone does not provide a ticket creation UI.
- [The multi-device recording adapter](RECORDING.md#opt-in-pomelo-network-adapter-provisional) has its own provisional service boundaries and activation requirements.

## Local development and tests

Use the [development commands](../README.md#development). `VITE_POMELO_MOCK=1` on the Vite dev server enables local sign-in/account fixture behavior. It does not emulate AI responses. Browser tests mock the account and gateway as needed. Keep development and synthetic credentials out of deployment artifacts. Live smoke scripts from the BYOK era are separate developer tooling and do not validate the app's Pomelo route. Verify real OAuth, gateway access, credit and CORS on the intended origin only as part of an authorized test.
