# Hosting: memo.pomelostem.com

Meeting Memo moves from GitHub Pages (`/PWA-AI-Meeting-Memo-BYOK/`) to its own Pomelo subdomain, `https://memo.pomelostem.com/`, served by Cloud Run. It follows the Pomelo App Contract v1 (see `POMELO-INTEGRATION.md`): own repository, own subdomain, own Cloud Build to Cloud Run deploy, no GitHub Actions.

## What runs

| Part | Value |
| --- | --- |
| Cloud Run service | `meeting-memo`, project `pomelo-stem`, region `asia-southeast1` |
| Image | `Dockerfile` at the repository root: builds with `VITE_BASE_PATH=/`, runs `scripts/check-artifact.mjs`, serves `dist/` with `hosting/server.mjs` as the non-root `node` user on port 8080 |
| Health check | `GET /healthz` returns `ok` |
| Caching | `/assets/*` (hashed) is immutable for a year; everything else (`index.html`, `sw.js`, manifest) is `no-cache` so updates reach users |
| Data | None on the server. Meetings stay in the browser (IndexedDB); AI calls go from the browser to `gateway.pomelostem.com` |

The app is hash-routed, so the server has no SPA fallback: unknown paths return 404.

## Deploy (from a workstation signed in to gcloud)

```sh
gcloud run deploy meeting-memo \
  --project pomelo-stem --region asia-southeast1 \
  --source . --no-traffic --tag candidate \
  --allow-unauthenticated --port 8080 --cpu 1 --memory 256Mi \
  --min-instances 0 --max-instances 3
# Open the candidate URL printed above, check it, then:
gcloud run services update-traffic meeting-memo --project pomelo-stem --region asia-southeast1 --to-latest
```

Each image build stamps a new build id (`cloud-run-<UTC time>`), so installed copies see the update. Use a build and runtime service account with no project roles (as the official site does with `site-builder` / `site-runtime`).

## One-time setup (owner)

1. First deploy as above.
2. Domain mapping: `gcloud beta run domain-mappings create --service meeting-memo --domain memo.pomelostem.com --project pomelo-stem --region asia-southeast1`.
3. DNS at Namecheap: `CNAME memo -> ghs.googlehosted.com.` Wait for the managed certificate.
4. Pomelo: register the app (`kind: external`, `app_id: meeting-memo`) with redirect URI `https://memo.pomelostem.com/` (TK-1224, TK-1225).

## Leaving GitHub Pages

After memo.pomelostem.com is live and signed-in AI works, publish a small "Meeting Memo has moved" page on GitHub Pages that links to the new address and unregisters the old service worker. Meetings stored under the old origin (`yapweijun1996.github.io`) do not move automatically: users export a backup there and import it on memo.pomelostem.com, and the moved page must say so.
