import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

it("limits embedding and microphone delegation on the hosted app", async () => {
  const root = await mkdtemp(join(tmpdir(), "memo-hosting-"));
  vi.stubEnv("PUBLIC_DIR", root);
  try {
    await writeFile(join(root, "index.html"), "<!doctype html><title>Meeting Memo</title>");
    const { server } = await import("../hosting/server.mjs");
    server.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Expected a TCP listener");
      const response = await fetch(`http://127.0.0.1:${address.port}/?host=os`);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Meeting Memo");
      expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'self' https://os.pomelostem.com");
      expect(response.headers.get("permissions-policy")).toBe('microphone=(self "https://os.pomelostem.com"), camera=(), geolocation=()');
      expect(response.headers.has("x-frame-options")).toBe(false);
      expect(response.headers.get("cache-control")).toBe("no-cache");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error: Error | undefined) => error ? reject(error) : resolve()));
    }
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
