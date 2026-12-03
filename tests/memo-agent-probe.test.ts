import { expect, test, vi } from "vitest";
import { newAgentRoute } from "../src/domain/memo-agent-route";
import { probeAgentRoute } from "../src/providers/memo-agent-probe";

const key = "sk-synthetic-probe-key";
const openai = newAgentRoute({ provider: "openai", model: "gpt-6-luna" });
const openrouter = newAgentRoute({ provider: "openrouter", model: "openai/gpt-6-luna" });

test("probes the models list, never the paid endpoint, and never sends a body", async () => {
  const request = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("{}", { status: 200 }));
  await expect(probeAgentRoute(openai, key, request as typeof fetch)).resolves.toEqual({ kind: "ok" });
  await expect(probeAgentRoute(openrouter, key, request as typeof fetch)).resolves.toEqual({ kind: "ok" });
  expect(request.mock.calls.map(call => String(call[0]))).toEqual([
    "https://api.openai.com/v1/models",
    "https://openrouter.ai/api/v1/models",
  ]);
  for (const [, init] of request.mock.calls) {
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(init?.credentials).toBe("omit");
  }
});

test("reports HTTP status and browser-level failure without leaking the key", async () => {
  const denied = vi.fn(async () => new Response("{}", { status: 401 }));
  await expect(probeAgentRoute(openai, key, denied as typeof fetch)).resolves.toEqual({ kind: "http", status: 401 });
  const blocked = vi.fn(async () => { throw new TypeError(`Failed to fetch ${key}`); });
  const result = await probeAgentRoute(openai, key, blocked as typeof fetch);
  expect(result).toEqual({ kind: "unreachable" });
  expect(JSON.stringify(result)).not.toContain(key);
});

test("a keyed CORS failure that an unauthenticated no-cors request survives is reported as a rejected key", async () => {
  const request = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.mode === "no-cors") return new Response(null);
    throw new TypeError("Failed to fetch");
  });
  await expect(probeAgentRoute(openai, key, request as typeof fetch)).resolves.toEqual({ kind: "rejected" });
  const noCors = request.mock.calls[1][1];
  expect(noCors?.headers).toBeUndefined();
});
