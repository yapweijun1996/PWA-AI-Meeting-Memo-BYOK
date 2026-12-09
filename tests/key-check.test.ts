import { expect, test, vi } from "vitest";
import { checkProviderKey } from "../src/providers/key-check";

const key = "sk-synthetic-check-key";
const as = (fn: unknown) => fn as typeof fetch;

test("a readable 200 is valid and a readable 401 is invalid", async () => {
  await expect(checkProviderKey("openai", key, as(vi.fn(async () => new Response("{}", { status: 200 }))))).resolves.toEqual({ kind: "valid" });
  await expect(checkProviderKey("openrouter", key, as(vi.fn(async () => new Response("{}", { status: 401 }))))).resolves.toEqual({ kind: "invalid" });
  await expect(checkProviderKey("openai", key, as(vi.fn(async () => new Response("{}", { status: 429 }))))).resolves.toEqual({ kind: "http", status: 429 });
});

test("a hidden 401 (TypeError, server reachable via no-cors) is invalid; nothing reachable is blocked", async () => {
  const hidden = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.mode === "no-cors") return new Response(null);
    throw new TypeError("Failed to fetch");
  });
  await expect(checkProviderKey("openai", key, as(hidden))).resolves.toEqual({ kind: "invalid" });
  expect(hidden.mock.calls[2][1]?.headers).toBeUndefined();
  expect(hidden).toHaveBeenCalledTimes(3);
  const offline = vi.fn(async () => { throw new TypeError(`Failed to fetch ${key}`); });
  const result = await checkProviderKey("openai", key, as(offline));
  expect(result).toEqual({ kind: "blocked" });
  expect(JSON.stringify(result)).not.toContain(key);
});

test("only the free key endpoints are called and no body is sent", async () => {
  const request = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response("{}"));
  await checkProviderKey("openai", key, as(request));
  await checkProviderKey("openrouter", key, as(request));
  expect(request.mock.calls.map(c => String(c[0]))).toEqual(["https://gateway.pomelostem.com/v1/models", "https://gateway.pomelostem.com/v1/models"]);
  for (const [, init] of request.mock.calls) expect(init?.body).toBeUndefined();
});

test("a transient failure followed by a readable 200 is valid, not rejected", async () => {
  let calls = 0;
  const flaky = vi.fn(async () => { if (++calls === 1) throw new TypeError("Failed to fetch"); return new Response("{}", { status: 200 }); });
  await expect(checkProviderKey("openrouter", key, as(flaky))).resolves.toEqual({ kind: "valid" });
  expect(flaky).toHaveBeenCalledTimes(2);
});
