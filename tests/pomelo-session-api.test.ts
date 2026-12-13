import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPomeloToken } from "../src/pomelo/session";
import { createPomeloSessionApi, PomeloSessionApiError } from "../src/multidevice/pomelo-session-api";
import { getSessionApi, measureClockOffset, mockSessionApi, type RecordingSessionInfo } from "../src/multidevice/session-api";

vi.mock("../src/pomelo/session", () => ({ getPomeloToken: vi.fn(() => "host-token") }));

const ROOT = "https://app.pomelostem.com/apps/api/v1/memo/sessions";
const session: RecordingSessionInfo = {
  id: "session-1", title: "Board meeting", code: "123456", state: "open", createdAt: 1_000,
  serverTime: 2_000,
  devices: [{ id: "host-1", name: "Host", role: "host", joinedAt: 1_000, lastSeen: 2_000, parts: 0 }],
  parts: [],
};
const blob = new Blob(["audio"], { type: "audio/webm" });
const part = { deviceId: "host-1", index: 0, startedAtServerMs: 2_000, durationMs: 5_000, sha256: "a".repeat(64), mime: "audio/webm", blob };
const { blob: _blob, ...partMetadata } = part;
const metadata = { ...partMetadata, bytes: blob.size };
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const joined = () => response({ guestToken: "guest-secret", deviceId: "guest-1", session });

/** Every adapter request must consume a queued fake response; unexpected calls fail the test. */
function setup(...replies: Array<Response | Error>) {
  const queue = [...replies];
  const fetcher = vi.fn<typeof fetch>(async () => {
    const reply = queue.shift();
    if (!reply) throw new Error("Unexpected fetch");
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const challenge = vi.fn(() => "turnstile-response");
  return { api: createPomeloSessionApi({ fetch: fetcher, getTurnstileToken: challenge }), fetcher, challenge };
}

beforeEach(() => {
  vi.mocked(getPomeloToken).mockReturnValue("host-token");
  // A global fetch is never used, including authentication and signed storage operations.
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Real network forbidden"); }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Pomelo recording session adapter (injected fake fetch only)", () => {
  it("remains opt-in and refuses join without consent before challenge or network", async () => {
    const { api, fetcher, challenge } = setup();
    expect(api.kind).toBe("pomelo");
    expect(getSessionApi()).toBe(mockSessionApi);
    await expect(api.join("123456", "Ann", false as unknown as true)).rejects.toMatchObject({ code: "consent_required", outcomeUnknown: false });
    expect(challenge).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("requires a successful nonempty Turnstile response without making a request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    for (const getTurnstileToken of [undefined, () => " ", () => { throw new Error("challenge secret"); }]) {
      const api = createPomeloSessionApi({ fetch: fetcher, getTurnstileToken });
      await expect(api.join("123456", "Ann", true)).rejects.toMatchObject({ code: "turnstile_required" });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("joins without host auth and keeps the guest token private and session-scoped", async () => {
    const { api, fetcher } = setup(joined(), response(session), response({ serverTime: 3_000 }), response({ url: "https://storage.example/guest-put" }), new Response(null, { status: 204 }), response(session));
    const guest = await api.join("123456", " Ann ", true);
    expect(guest).toEqual({ session, deviceId: "guest-1" });
    expect(JSON.stringify(guest)).not.toContain("guest-secret");
    expect(fetcher.mock.calls[0]).toEqual([`${ROOT}/join`, expect.objectContaining({
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "123456", displayName: "Ann", recordingConsent: true, turnstileToken: "turnstile-response" }),
    })]);
    // Joining and guest operations also work without a signed-in Pomelo host.
    vi.mocked(getPomeloToken).mockReturnValue("");
    expect(await api.get(session.id, guest.deviceId)).toEqual(session);
    expect(await api.time(session.id)).toBe(3_000);
    await api.uploadPart(session.id, { ...part, deviceId: guest.deviceId });
    for (const i of [1, 2, 3])
      expect(fetcher.mock.calls[i][1]?.headers).toEqual(expect.objectContaining({ Authorization: "Bearer guest-secret" }));
    expect(fetcher.mock.calls[4][1]?.headers).toEqual({ "Content-Type": "audio/webm" });
    for (const action of [() => api.listParts(session.id), () => api.end(session.id), () => api.downloadPart(session.id, "host-1", 0), () => api.get(session.id, "another-device"), () => api.uploadPart(session.id, part)])
      await expect(action()).rejects.toMatchObject({ code: "forbidden" });
    expect(fetcher).toHaveBeenCalledTimes(5);
    vi.mocked(getPomeloToken).mockReturnValue("another-host-token");
    await api.get("another-session", "another-device");
    expect(fetcher.mock.calls[5][1]?.headers).toEqual({ Authorization: "Bearer another-host-token" });
    expect(getPomeloToken).toHaveBeenCalled();
  });

  it("creates, gets, lists and ends with the freshest Pomelo host token", async () => {
    const host = { session, deviceId: "host-1", joinUrl: "https://memo.example/?preview=multidevice#/join/123456" };
    const { api, fetcher } = setup(response(host), response(session), response([metadata]), new Response(null, { status: 204 }));
    expect(await api.create("Board meeting")).toEqual(host);
    vi.mocked(getPomeloToken).mockReturnValue("refreshed-host-token");
    expect(await api.get(session.id, "host-1")).toEqual(session);
    expect(await api.listParts(session.id)).toEqual([metadata]);
    await expect(api.end(session.id)).resolves.toBeUndefined();
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [ROOT, "POST", JSON.stringify({ title: "Board meeting" })],
      [`${ROOT}/session-1?deviceId=host-1`, "GET", undefined],
      [`${ROOT}/session-1/parts`, "GET", undefined],
      [`${ROOT}/session-1/end`, "POST", undefined],
    ]);
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({ Authorization: "Bearer host-token", "Content-Type": "application/json" });
    for (const [, init] of fetcher.mock.calls.slice(1)) expect(init?.headers).toEqual({ Authorization: "Bearer refreshed-host-token" });
    for (const [, init] of fetcher.mock.calls)
      expect(init).toMatchObject({ credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
  });

  it("refuses host requests locally when signed out", async () => {
    vi.mocked(getPomeloToken).mockReturnValue("");
    const { api, fetcher } = setup();
    for (const action of [() => api.create("Meeting"), () => api.get("s", "d"), () => api.time("s"), () => api.listParts("s"), () => api.end("s"), () => api.uploadPart("s", part), () => api.downloadPart("s", "d", 0)])
      await expect(action()).rejects.toMatchObject({ code: "auth_required" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(["audio/webm", "audio/mp4", "audio/webm;codecs=opus"])("uploads %s directly to signed storage with declared metadata", async (mime) => {
    const audio = new Blob(["audio"], { type: mime });
    const url = "https://storage.example/part?signature=private";
    const { api, fetcher } = setup(response({ url }), new Response(null, { status: 200 }));
    await api.uploadPart(session.id, { ...part, mime, blob: audio });
    expect(fetcher.mock.calls[0]).toEqual([`${ROOT}/session-1/parts/upload-url`, expect.objectContaining({
      method: "POST", body: JSON.stringify({ ...metadata, mime }),
      headers: { Authorization: "Bearer host-token", "Content-Type": "application/json" },
    })]);
    expect(fetcher.mock.calls[1]).toEqual([url, expect.objectContaining({ method: "PUT", body: audio, headers: { "Content-Type": mime }, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" })]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("requests a fresh signed PUT URL once after a storage 403", async () => {
    const { api, fetcher } = setup(response({ url: "https://storage.example/old" }), new Response(null, { status: 403 }), response({ url: "https://storage.example/new" }), new Response(null, { status: 204 }));
    await api.uploadPart(session.id, part);
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [`${ROOT}/session-1/parts/upload-url`, "POST"], ["https://storage.example/old", "PUT"],
      [`${ROOT}/session-1/parts/upload-url`, "POST"], ["https://storage.example/new", "PUT"],
    ]);
    expect(fetcher.mock.calls[0][1]?.body).toBe(fetcher.mock.calls[2][1]?.body);
    expect(fetcher.mock.calls[1][1]?.body).toBe(fetcher.mock.calls[3][1]?.body);
  });

  it.each(["upload", "download"] as const)("bounds %s URL refresh to one and never refreshes a signing API 403", async (operation) => {
    const invoke = (api: ReturnType<typeof createPomeloSessionApi>) => operation === "upload" ? api.uploadPart(session.id, part) : api.downloadPart(session.id, part.deviceId, part.index);
    const { api, fetcher } = setup(response({ url: "https://storage.example/old" }), new Response(null, { status: 403 }), response({ url: "https://storage.example/new" }), new Response(null, { status: 403 }));
    await expect(invoke(api)).rejects.toMatchObject({ code: "signed_url_expired", status: 403, outcomeUnknown: false });
    expect(fetcher).toHaveBeenCalledTimes(4);
    const refused = setup(new Response("secret response", { status: 403 }));
    await expect(invoke(refused.api)).rejects.toMatchObject({ code: "forbidden" });
    expect(refused.fetcher).toHaveBeenCalledOnce();
  });

  it.each([
    [new TypeError("signed-url-secret"), "network_error", undefined, true],
    [new Response("secret", { status: 503 }), "server_error", 503, true],
    [new Response(null, { status: 400 }), "invalid_request", 400, false],
    [new Response(null, { status: 429 }), "rate_limited", 429, false],
  ])("reports failed or unknown uploads without silently retrying (%s)", async (reply, code, status, outcomeUnknown) => {
    const { api, fetcher } = setup(response({ url: "https://storage.example/put" }), reply as Response | Error);
    const error = await api.uploadPart(session.id, part).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PomeloSessionApiError);
    expect(error).toMatchObject({ code, status, outcomeUnknown });
    expect(String(error)).not.toContain("secret");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects oversized, unsupported or invalid parts before requesting a URL", async () => {
    const { api, fetcher } = setup();
    await expect(api.uploadPart(session.id, { ...part, blob: new Blob([new Uint8Array(30_000_001)]) })).rejects.toMatchObject({ code: "part_too_large" });
    await expect(api.uploadPart(session.id, { ...part, mime: "audio/wav" })).rejects.toMatchObject({ code: "unsupported_media_type" });
    for (const invalid of [{ index: -1 }, { sha256: "bad" }, { durationMs: NaN }, { blob: new Blob(["x"], { type: "audio/mp4" }) }])
      await expect(api.uploadPart(session.id, { ...part, ...invalid })).rejects.toMatchObject({ code: "invalid_request" });
    await expect(api.downloadPart(session.id, "d", -1)).rejects.toMatchObject({ code: "invalid_request" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("allows exactly 30 MB", async () => {
    const { api, fetcher } = setup(response({ url: "https://storage.example/put" }), new Response(null, { status: 204 }));
    await api.uploadPart(session.id, { ...part, blob: new Blob([new Uint8Array(30_000_000)]) });
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).bytes).toBe(30_000_000);
  });

  it.each([false, true])("downloads audio directly without auth headers (expired=%s)", async (expired) => {
    const replies = [response({ url: "https://storage.example/get" }), new Response(blob, { headers: { "Content-Type": "audio/webm" } })];
    if (expired) replies.unshift(response({ url: "https://storage.example/expired" }), new Response(null, { status: 403 }));
    const { api, fetcher } = setup(...replies);
    const downloaded = await api.downloadPart(session.id, "guest-1", 2);
    expect(downloaded.type).toBe("audio/webm");
    expect(await downloaded.text()).toBe("audio");
    for (let i = 0; i < fetcher.mock.calls.length; i += 2) {
      expect(fetcher.mock.calls[i]).toEqual([`${ROOT}/session-1/parts/guest-1/2/download-url`, expect.objectContaining({ method: "GET", headers: { Authorization: "Bearer host-token" } })]);
      expect(fetcher.mock.calls[i + 1][1]).toMatchObject({ method: "GET", credentials: "omit", cache: "no-store" });
      expect(fetcher.mock.calls[i + 1][1]?.headers).toBeUndefined();
    }
  });

  it("reads the server clock and works with measureClockOffset", async () => {
    const { api, fetcher } = setup(response({ serverTime: 6_010 }));
    vi.spyOn(Date, "now").mockReturnValueOnce(1_000).mockReturnValueOnce(1_020);
    expect(await measureClockOffset(api, session.id, 1)).toEqual({ offsetMs: 5_000, roundTripMs: 20 });
    expect(fetcher.mock.calls[0]).toEqual([`${ROOT}/session-1/time`, expect.objectContaining({ method: "GET", headers: { Authorization: "Bearer host-token" } })]);
  });

  it.each([[401, "auth_required"], [404, "not_found"], [409, "conflict"], [410, "session_ended"], [413, "part_too_large"], [415, "unsupported_media_type"], [429, "rate_limited"], [500, "server_error"]])("maps HTTP %s to a safe typed error", async (status, code) => {
    const { api, fetcher } = setup(new Response("guest-secret signed-url-secret", { status: Number(status) }));
    const error = await api.listParts(session.id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PomeloSessionApiError);
    expect(error).toMatchObject({ code, status, outcomeUnknown: false });
    expect(String(error)).not.toContain("secret");
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("reports unknown control mutations and invalid replies without resubmission", async () => {
    const create = setup(new TypeError("private"));
    await expect(create.api.create("Meeting")).rejects.toMatchObject({ code: "network_error", outcomeUnknown: true });
    expect(create.fetcher).toHaveBeenCalledOnce();
    const end = setup(new Response(null, { status: 503 }));
    await expect(end.api.end(session.id)).rejects.toMatchObject({ code: "server_error", outcomeUnknown: true });
    expect(end.fetcher).toHaveBeenCalledOnce();
    const invalid = setup(response({ guestToken: "guest-secret" }));
    await expect(invalid.api.join("123456", "Ann", true)).rejects.toMatchObject({ code: "invalid_response", outcomeUnknown: true });
    expect(invalid.fetcher).toHaveBeenCalledOnce();
    const malformed = setup(new Response("not JSON"));
    await expect(malformed.api.time(session.id)).rejects.toMatchObject({ code: "invalid_response" });
    const invalidParts = setup(response([{ ...metadata, index: -1 }]));
    await expect(invalidParts.api.listParts(session.id)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each(["http://storage.example/part", "https://user:pass@storage.example/part", "data:audio/webm;base64,YQ=="])("rejects unsafe signed URL %s before transferring", async (url) => {
    const { api, fetcher } = setup(response({ url }));
    await expect(api.uploadPart(session.id, part)).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("encodes caller identifiers in route paths and query strings", async () => {
    const { api, fetcher } = setup(response(session), response({ url: "https://storage.example/get" }), new Response(blob));
    await api.get("s/?#", "d&x=1");
    await api.downloadPart("s/?#", "d/2", 0);
    expect(fetcher.mock.calls[0][0]).toBe(`${ROOT}/s%2F%3F%23?deviceId=d%26x%3D1`);
    expect(fetcher.mock.calls[1][0]).toBe(`${ROOT}/s%2F%3F%23/parts/d%2F2/0/download-url`);
  });
});
