# Meeting Memo on Pomelo AI credit

Owner decision, 2026-12-08: Meeting Memo becomes the first standalone app on the Pomelo App Contract v1 ([pomelo-app-sdk](https://github.com/yapweijun1996/pomelo-app-sdk), design doc https://claude.ai/artifact/YbCJtaTLHWYkNkpdn39s8p). It signs in with Pomelo and runs only on the company's Pomelo AI credit. BYOK is removed: no OpenAI or OpenRouter key is entered, stored or sent by this app.

This plan supersedes the BYOK parts of AGENTS.md, README.md and docs/PROVIDERS.md. Everything else (browser-first processing, speaker continuity, evidence, no automatic retry of paid requests, local recovery) stays.

## What changes

| Area | Today (BYOK) | After |
| --- | --- | --- |
| Sign-in | none | "Sign in with Pomelo" (OAuth PKCE via `createPomeloAuth`); signed-out users see only the sign-in screen and their local meetings |
| Credentials | keys in IndexedDB (`src/providers/credentials.ts`) | Pomelo access token (15 min) + rotating refresh token; keys, key-check and key UI deleted |
| Speech | `api.openai.com/v1/audio/transcriptions` or OpenRouter | `gateway.pomelostem.com/v1/audio/transcriptions` |
| Memo / chat / agent | `api.openai.com/v1/responses`, OpenRouter chat completions, pi-ai adapters | `gateway.pomelostem.com/v1/responses` and `/v1/chat/completions` with the Pomelo token as the API key; pi-ai keeps working because it only needs a base URL and key |
| Provider choice | user picks OpenAI or OpenRouter + model | one provider "pomelo"; model list from the gateway `/v1/models`; model ids are gateway aliases |
| Cost | local estimate | real points from the gateway; balance from `/apps/api/v1/me`; `429 budget_exhausted` shows "Top up in Pomelo" |
| Action items | export only | "Create Pomelo tickets" through the company MCP (`pomelo.tickets.write`), as an explicit user action |
| Hosting | GitHub Pages under `/PWA-AI-Meeting-Memo-BYOK/` | `https://memo.pomelostem.com/` at root path, Cloud Build to Cloud Run (no GitHub Actions); base path changes from `/PWA-AI-Meeting-Memo-BYOK/` to `/` |

Data stays where it is: recordings, transcripts, memos and speaker evidence remain in this browser's IndexedDB, scoped by company id from the token so two companies on one device never see each other's meetings.

## Steps

1. Add `@pomelo/app-sdk` (git dependency) and a `src/pomelo/` module: auth, gateway base URL, `/auth/callback` route, account chip (company, credit balance, sign out).
2. Replace `Provider = "openai" | "openrouter"` with `"pomelo"`; route all four call sites (`providers/api.ts`, `providers/memo-agent-transport.ts`, `providers/contextual-rewrite.ts`, `jobs/meeting-chat.ts`, `jobs/memo-agent.ts`) through the gateway base URL; delete key storage, key check and key UI. Settings migration drops stored keys from IndexedDB on first run.
3. Map current model choices to gateway aliases (speech: the Scribe and gpt transcribe models; memo: gpt-6-luna). Missing aliases are added on the Pomelo side, not hard-coded here.
4. Credit UX: balance in the header, confirm dialog shows points instead of US$ estimates, `budget_exhausted` stops the job without retry and keeps the checkpoint.
5. Hosting move to `memo.pomelostem.com` (Cloud Build + Cloud Run, static), base path `/`, service-worker scope and cache names updated; the GitHub Pages site shows a "moved" page.
6. Tests: unit tests for the token/gateway layer with mocked fetch, e2e sign-in with a mocked Pomelo, existing suites with the new provider.

## Depends on Pomelo tickets

TK-1224 app registry, TK-1225 app sign-in and gateway tokens, TK-1226 gateway `/v1/audio/transcriptions` and `/v1/responses` (must also cover the OpenRouter-hosted speech model used today), TK-1227 usage by app. Steps 1 to 4 can be built against mocks now; the switch to production waits for those tickets.
