import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Call = { url: string; body: string };

function setup(href = "https://memo.pomelostem.com/") {
  const store = new Map<string, string>();
  const loc = { href, origin: new URL(href).origin, assign: vi.fn((u: string) => { loc.assigned = u; }), assigned: "" };
  const calls: Call[] = [];
  let tokenN = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: String(init?.body ?? "") });
    if (url.endsWith("/oauth/token")) {
      tokenN++;
      return new Response(JSON.stringify({ access_token: `at-${tokenN}`, refresh_token: `rt-${tokenN}`, expires_in: 900 }), { status: 200 });
    }
    if (url.endsWith("/apps/api/v1/me"))
      return new Response(JSON.stringify({ sub: "u1", company_id: "c1", company_name: "Pomelo STEM", role: "manager", app_id: "meeting-memo", scopes: [], credit: { balance_points: 1234 } }), { status: 200 });
    return new Response("{}", { status: 200 });
  });
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.stubGlobal("location", loc);
  vi.stubGlobal("history", { state: null, replaceState: vi.fn((_s: unknown, _t: string, u: string) => { loc.href = new URL(u, loc.origin).toString(); }) });
  vi.stubGlobal("window", { dispatchEvent: vi.fn(), addEventListener: vi.fn() });
  vi.stubGlobal("document", { addEventListener: vi.fn(), visibilityState: "visible" });
  vi.stubGlobal("Event", class { constructor(public type: string) {} });
  vi.stubGlobal("fetch", fetchMock);
  return { store, loc, calls };
}

describe("Pomelo sign-in session", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it("starts PKCE sign-in, completes it from the redirect and sends the token to the gateway", async () => {
    const env = setup();
    const session = await import("../src/pomelo/session");
    expect(session.getPomeloToken()).toBe("");
    await session.beginPomeloSignIn();
    const authorize = new URL(env.loc.assigned);
    expect(authorize.origin + authorize.pathname).toBe("https://app.pomelostem.com/oauth/authorize");
    expect(authorize.searchParams.get("client_id")).toBe("meeting-memo");
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorize.searchParams.get("resource")).toBe("https://app.pomelostem.com/apps/meeting-memo");
    expect(authorize.searchParams.get("redirect_uri")).toBe("https://memo.pomelostem.com/");

    env.loc.href = `https://memo.pomelostem.com/?code=abc&state=${authorize.searchParams.get("state")}#/settings`;
    expect(await session.initializePomeloSession()).toBe("");
    const exchange = env.calls.find((c) => c.url.endsWith("/oauth/token"))!;
    expect(exchange.body).toContain("grant_type=authorization_code");
    expect(exchange.body).toContain("code_verifier=");
    expect(env.loc.href).toBe("https://memo.pomelostem.com/#/settings");
    expect(session.getPomeloToken()).toBe("at-1");
    expect(session.pomeloBearer("ignored")).toBe("Bearer at-1");
    await session.refreshPomeloAccount();
    expect(session.getPomeloAccount()?.credit?.balance_points).toBe(1234);
  });

  it("rejects a redirect whose state does not match", async () => {
    const env = setup();
    const session = await import("../src/pomelo/session");
    await session.beginPomeloSignIn();
    env.loc.href = "https://memo.pomelostem.com/?code=abc&state=forged";
    expect(await session.initializePomeloSession()).toMatch(/could not be verified/);
    expect(session.getPomeloToken()).toBe("");
    expect(env.calls.some((c) => c.url.endsWith("/oauth/token"))).toBe(false);
  });

  it("refreshes an expiring token on start-up and clears it on sign-out", async () => {
    const env = setup();
    env.store.set("meeting-memo:pomelo-session-v1", JSON.stringify({ tokens: { accessToken: "old", refreshToken: "rt-old", expiresAt: Date.now() + 10_000 } }));
    const session = await import("../src/pomelo/session");
    await session.initializePomeloSession();
    expect(env.calls[0].body).toContain("grant_type=refresh_token");
    expect(env.calls[0].body).toContain("refresh_token=rt-old");
    expect(session.getPomeloToken()).toBe("at-1");
    await session.signOutPomelo();
    expect(session.getPomeloToken()).toBe("");
    expect(env.store.has("meeting-memo:pomelo-session-v1")).toBe(false);
    expect(env.calls.at(-1)!.url).toBe("https://app.pomelostem.com/oauth/revoke");
  });

  it("falls back to an explicit token only when signed out", async () => {
    setup();
    const session = await import("../src/pomelo/session");
    expect(session.pomeloBearer(" explicit ")).toBe("Bearer explicit");
  });
});
