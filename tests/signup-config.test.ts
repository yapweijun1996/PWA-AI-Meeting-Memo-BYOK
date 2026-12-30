import { afterEach, describe, expect, it, vi } from "vitest";
import { isSignupOpen } from "../src/pomelo/VisitorCreditMessage";

afterEach(() => vi.unstubAllGlobals());

describe("signup availability", () => {
  it("opens only for an explicit true in a 200 response, without credentials or caching", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ signup: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await isSignupOpen()).toBe(true);
    expect(fetch).toHaveBeenCalledWith("https://chat.pomelostem.com/chat-config", {
      method: "GET", credentials: "omit", cache: "no-store",
    });
  });

  it.each([
    ["closed endpoint", () => new Response("", { status: 404 })],
    ["non-200 response", () => new Response('{"signup":true}', { status: 201 })],
    ["false", () => new Response('{"signup":false}', { status: 200 })],
    ["non-boolean", () => new Response('{"signup":"true"}', { status: 200 })],
    ["missing flag", () => new Response('{}', { status: 200 })],
    ["invalid JSON", () => new Response('invalid', { status: 200 })],
    ["network error", () => { throw new Error("offline"); }],
  ])("treats %s as closed", async (_name, response) => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(response));
    expect(await isSignupOpen()).toBe(false);
  });
});
