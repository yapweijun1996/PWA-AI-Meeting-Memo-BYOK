import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { joinUrlFor, measureClockOffset, mockSessionApi, multiDevicePreview, type RecordingSessionApi } from "../src/multidevice/session-api";
import { qrPath } from "../src/multidevice/qr";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

beforeEach(() => {
  vi.stubGlobal("localStorage", new MemoryStorage());
  vi.stubGlobal("location", { origin: "https://memo.example", pathname: "/", search: "" });
});

describe("multi-device recording session (mock service)", () => {
  it("lets a guest join by code, counts its parts and refuses uploads after the host ends", async () => {
    const host = await mockSessionApi.create("Board meeting");
    expect(host.session.code).toMatch(/^\d{6}$/);
    expect(host.joinUrl).toBe(`https://memo.example/?preview=multidevice#/join/${host.session.code}`);
    await expect(mockSessionApi.join("000000" === host.session.code ? "111111" : "000000", "Ann", true)).rejects.toThrow(/No open recording/);
    const guest = await mockSessionApi.join(host.session.code, "Ann", true);
    const part = { deviceId: guest.deviceId, index: 0, startedAtServerMs: 1, durationMs: 300_000, sha256: "a".repeat(64), mime: "audio/webm", blob: new Blob(["abc"]) };
    await mockSessionApi.uploadPart(host.session.id, part);
    await mockSessionApi.uploadPart(host.session.id, part);
    expect(await mockSessionApi.listParts(host.session.id)).toEqual([expect.objectContaining({ deviceId: guest.deviceId, index: 0, bytes: 3 })]);
    expect(await (await mockSessionApi.downloadPart(host.session.id, guest.deviceId, 0)).text()).toBe("abc");
    await expect(mockSessionApi.downloadPart(host.session.id, guest.deviceId, 7)).rejects.toThrow(/not available/);
    const seen = await mockSessionApi.get(host.session.id, host.deviceId);
    expect(seen.devices.map((d) => [d.role, d.name, d.parts])).toEqual([["host", "Host", 0], ["guest", "Ann", 1]]);
    expect(seen.parts).toEqual([expect.objectContaining({ index: 0, bytes: 3 })]);
    await mockSessionApi.end(host.session.id);
    await expect(mockSessionApi.uploadPart(host.session.id, { ...part, index: 1 })).rejects.toThrow(/ended/);
    await expect(mockSessionApi.join(host.session.code, "Bob", true)).rejects.toThrow(/No open recording/);
  });

  it("uses the fastest ping to estimate the server clock offset", async () => {
    let now = 1_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const trips = [40, 10, 30];
    const api = { time: async () => { const trip = trips.shift() ?? 50; now += trip / 2; const server = now + 5_000; now += trip / 2; return server; } } as unknown as RecordingSessionApi;
    const result = await measureClockOffset(api, "s", 3);
    expect(result).toEqual({ offsetMs: 5_000, roundTripMs: 10 });
    vi.restoreAllMocks();
  });

  it("is a preview behind a URL switch, and the QR code encodes the join link", () => {
    expect(multiDevicePreview("")).toBe(false);
    expect(multiDevicePreview("?preview=multidevice")).toBe(true);
    const { path, size } = qrPath(joinUrlFor("123456", "https://memo.example/"));
    expect(size).toBeGreaterThan(20);
    expect(path.startsWith("M")).toBe(true);
  });
});
