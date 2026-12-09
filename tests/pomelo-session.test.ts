import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readOsAccessToken } from "../src/pomelo/os-bridge";

vi.mock("../src/pomelo/os-bridge", () => ({ readOsAccessToken: vi.fn() }));

type Call = { url: string; body: string };

const SESSION_KEY = "meeting-memo:pomelo-session-v1";
const EMBED_URL = "https://memo.pomelostem.com/?host=os";

function setup(href = "https://memo.pomelostem.com/", embedded = false) {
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
  const popup = { sessionStorage: { setItem: vi.fn() }, opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
  const win = {
    parent: embedded ? {} : undefined, location: loc,
    sessionStorage: { getItem: vi.fn(), setItem: vi.fn() },
    open: vi.fn((): typeof popup | null => popup), dispatchEvent: vi.fn(),
    addEventListener: vi.fn<(name: string, callback: (event: Pick<StorageEvent, "key">) => void) => void>(),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", { addEventListener: vi.fn(), visibilityState: "visible" });
  vi.stubGlobal("Event", class { constructor(public type: string) {} });
  vi.stubGlobal("fetch", fetchMock);
  return { store, loc, calls, win, popup };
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
    expect(authorize.origin + authorize.pathname).toBe("https://app.pomelostem.com/apps/meeting-memo/oauth/authorize");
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
    expect(env.calls.at(-1)!.url).toBe("https://app.pomelostem.com/apps/meeting-memo/oauth/revoke");
  });

  it("falls back to an explicit token only when signed out", async () => {
    setup();
    const session = await import("../src/pomelo/session");
    expect(session.pomeloBearer(" explicit ")).toBe("Bearer explicit");
  });
});

describe("embedded Pomelo token sources", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(readOsAccessToken).mockReset().mockResolvedValue(null);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("prefers the bridge to stored OAuth and keeps bridge credentials and account in memory", async () => {
    const { store, calls, win } = setup(EMBED_URL, true);
    const stored = JSON.stringify({ tokens: { accessToken: "stored-token", expiresAt: Date.now() + 900_000 } });
    store.set(SESSION_KEY, stored);
    vi.mocked(readOsAccessToken).mockResolvedValue({ accessToken: "os-token", expiresAt: Date.now() + 900_000 });
    const session = await import("../src/pomelo/session");
    await session.initializePomeloSession();
    expect(session.getPomeloToken()).toBe("os-token");
    expect(await session.refreshPomeloAccount()).toMatchObject({ company_id: "c1" });
    expect(store.get(SESSION_KEY)).toBe(stored);
    expect(calls.map(({ url }) => url)).toEqual(["https://app.pomelostem.com/apps/api/v1/me"]);
    expect(win.open).not.toHaveBeenCalled();
  });

  it("uses the stored OAuth session when the bridge supplies no token", async () => {
    const { store, win } = setup(EMBED_URL, true);
    store.set(SESSION_KEY, JSON.stringify({ tokens: { accessToken: "stored-token", expiresAt: Date.now() + 900_000 } }));
    const session = await import("../src/pomelo/session");
    await session.initializePomeloSession();
    expect(readOsAccessToken).toHaveBeenCalledOnce();
    expect(session.getPomeloToken()).toBe("stored-token");
    expect(win.open).not.toHaveBeenCalled();
  });

  it("opens a popup from the click only after both sources miss and picks up the new stored token", async () => {
    const { store, loc, win, popup } = setup(EMBED_URL, true);
    const session = await import("../src/pomelo/session");
    await session.initializePomeloSession();
    expect(readOsAccessToken).toHaveBeenCalledOnce();
    expect(session.isPomeloSignedIn()).toBe(false);
    expect(win.open).not.toHaveBeenCalled();
    const result = session.beginPomeloSignIn();
    expect(win.open).toHaveBeenCalledOnce();
    expect(await result).toBe("started");
    const authorize = new URL(popup.location.replace.mock.calls[0][0]);
    expect(authorize.href).toMatch(/^https:\/\/app\.pomelostem\.com\/apps\/meeting-memo\/oauth\/authorize\?/);
    expect(authorize.searchParams.get("redirect_uri")).toBe("https://memo.pomelostem.com/");
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
    expect(popup.sessionStorage.setItem).toHaveBeenCalledOnce();
    expect(loc.assign).not.toHaveBeenCalled();
    expect(store.has(SESSION_KEY)).toBe(false);

    store.set(SESSION_KEY, JSON.stringify({ tokens: { accessToken: "popup-token", expiresAt: Date.now() + 900_000 } }));
    const storageListener = win.addEventListener.mock.calls.find(([name]) => name === "storage")?.[1];
    storageListener?.({ key: SESSION_KEY });
    expect(session.getPomeloToken()).toBe("popup-token");
    expect(win.dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "pomelo-session-changed" }));
  });

  it("reports a blocked popup without navigating the iframe", async () => {
    const { loc, win } = setup(EMBED_URL, true);
    win.open.mockReturnValue(null);
    const session = await import("../src/pomelo/session");
    await session.initializePomeloSession();
    expect(await session.beginPomeloSignIn()).toBe("popup-blocked");
    expect(loc.assign).not.toHaveBeenCalled();
  });

  it("asks the bridge again on expiry without an OAuth refresh", async () => {
    vi.useFakeTimers();
    const { store, calls } = setup(EMBED_URL, true);
    vi.mocked(readOsAccessToken)
      .mockResolvedValueOnce({ accessToken: "first", expiresAt: Date.now() + 1_000 })
      .mockResolvedValueOnce({ accessToken: "renewed", expiresAt: Date.now() + 90_000 });
    const session = await import("../src/pomelo/session");
    await session.initializePomeloSession();
    expect(session.getPomeloToken()).toBe("first");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(session.getPomeloToken()).toBe("renewed");
    expect(readOsAccessToken).toHaveBeenCalledTimes(2);
    expect(store.size).toBe(0);
    expect(calls).toEqual([]);
  });
});
