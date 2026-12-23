# Static hosting and release

The repository supplies a root-path static server image for the Pomelo-hosted target and retains a separate GitHub Pages workflow. The image and workflow can be inspected locally. Verify the actual environment before describing a deployment as live.

| Surface | Checked-in configuration |
| --- | --- |
| Cloud Run or another container host | [Dockerfile](../Dockerfile) builds with `VITE_BASE_PATH=/` and sign-in enabled, checks the artifact, and runs the static server as the non-root `node` user. It stamps a `cloud-run-<UTC time>` build ID unless `BUILD_ID` is supplied. |
| Static server | [hosting/server.mjs](../hosting/server.mjs) serves `dist/` contents copied into the image, with port 8080 by default and `GET /healthz`. Hashed `/assets/*` are immutable. The shell, worker and manifest revalidate. Hash routing needs no server fallback. |
| GitHub Pages | [pages.yml](../.github/workflows/pages.yml) still verifies and can publish the project-path artifact. The app shows a migration notice on `*.github.io`; the workflow and static build do not redirect or delete old local meetings. [Pages deployment controls](DEPLOYMENT.md) |

## Release on a new origin

1. Choose the HTTPS origin and trailing-slash base path. For the container path, configure an authorized build and runtime service account and publish a candidate image to a staging target or traffic-free revision. Replace the deployment project, service, region, DNS and certificate settings with values controlled by the new owner.
2. Follow [Pomelo integration](POMELO-INTEGRATION.md) to register the exact redirect URI and verify gateway access for that origin. If hosting outside Pomelo, review the approved issuer, gateway and embedded-host settings and corresponding browser policies before enabling them. The repository does not contain a Cloud Build pipeline or grant access to an existing cloud project.
3. Use the [verification matrix](ROADMAP.md#verification-matrix) and [acceptance pack](RELEASE-ACCEPTANCE.md) to test the candidate. Verify the build identity, static resources, service-worker scope, offline/update behavior and local recovery. Authorize any paid test or traffic switch separately.
4. For a move, keep the old origin available for users to export, then restore on the new origin and reattach long audio where required. Local storage and existing installs are origin-bound. Check [backup limits](../README.md#processing-boundaries) and the [rollback contract](DEPLOYMENT.md#release-verification-and-rollback).
