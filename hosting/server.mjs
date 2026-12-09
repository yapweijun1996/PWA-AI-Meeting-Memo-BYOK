// Static server for memo.pomelostem.com on Cloud Run. No dependencies.
// The app is a hash-routed PWA built with VITE_BASE_PATH=/, so every file is
// served as-is and unknown paths return 404 (no SPA fallback is needed).
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";

const root = normalize(process.env.PUBLIC_DIR || join(import.meta.dirname, "public"));
const port = Number(process.env.PORT || 8080);

const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".wasm": "application/wasm", ".onnx": "application/octet-stream",
  ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const baseHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": 'microphone=(self "https://os.pomelostem.com"), camera=(), geolocation=()',
  "Strict-Transport-Security": "max-age=31536000",
  "Content-Security-Policy": "frame-ancestors 'self' https://os.pomelostem.com",
};

/** Hashed build assets never change; the shell, service worker and manifest must revalidate. */
export function cacheControl(path) {
  if (path.startsWith("/assets/")) return "public, max-age=31536000, immutable";
  return "no-cache";
}

export function resolvePath(urlPath) {
  let path;
  try { path = decodeURIComponent(urlPath.split("?")[0]); } catch { return null; }
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(root, path));
  return file === root || file.startsWith(root + sep) ? { file, path } : null;
}

export const server = createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...baseHeaders, Allow: "GET, HEAD" }).end();
    return;
  }
  if (req.url === "/healthz") { res.writeHead(200, baseHeaders).end("ok"); return; }
  const target = resolvePath(req.url || "/");
  const info = target && await stat(target.file).catch(() => null);
  if (!target || !info?.isFile()) {
    res.writeHead(404, { ...baseHeaders, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" }).end("Not found");
    return;
  }
  res.writeHead(200, {
    ...baseHeaders,
    "Content-Type": types[extname(target.file)] || "application/octet-stream",
    "Content-Length": info.size,
    "Cache-Control": cacheControl(target.path),
  });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(target.file).pipe(res);
});

if (process.argv[1] === import.meta.filename) server.listen(port, () => console.log(`meeting-memo listening on ${port}`));
