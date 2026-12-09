import { describe, expect, it } from "vitest";
import { parseWebm, planWebmWindows, readWebmWindow, WebmSplitError } from "../src/audio/webm-split";

const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const cluster = (timecodeMs: number, payload: number) => [
  0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN,
  0xe7, 0x82, (timecodeMs >> 8) & 0xff, timecodeMs & 0xff,
  0xa3, 0x84, 0x81, 0x00, 0x00, payload,
];
// MediaRecorder layout: EBML header, unknown-size Segment, Info (TimecodeScale 1 ms), Tracks, unknown-size Clusters.
const header = [
  0x1a, 0x45, 0xdf, 0xa3, 0x80,
  0x18, 0x53, 0x80, 0x67, ...UNKNOWN,
  0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
  0x16, 0x54, 0xae, 0x6b, 0x80,
];

describe("webm-split", () => {
  const bytes = new Uint8Array([...header, ...cluster(0, 1), ...cluster(1000, 2), ...cluster(2000, 3), ...cluster(3000, 4)]);

  it("finds every unknown-size cluster by walking its blocks", () => {
    const layout = parseWebm(bytes, 4);
    expect(layout.headerEnd).toBe(header.length);
    expect(layout.clusters.map((c) => c.startSeconds)).toEqual([0, 1, 2, 3]);
    expect(layout.clusters[1]!.offset).toBe(layout.clusters[0]!.end);
  });

  it("plans windows with a lead-in on a cluster boundary and rebuilds decodable bytes", async () => {
    const layout = parseWebm(bytes, 4);
    const windows = planWebmWindows(layout, 2, 1);
    expect(windows.map((w) => [w.ownStartSeconds, w.leadInSeconds, w.firstCluster, w.lastCluster])).toEqual([[0, 0, 0, 1], [2, 1, 1, 3]]);
    const second = new Uint8Array(await readWebmWindow(bytes, layout, windows[1]!).arrayBuffer());
    expect([...second.subarray(0, header.length)]).toEqual(header);
    const again = parseWebm(second);
    expect(again.clusters.map((c) => c.startSeconds)).toEqual([1, 2, 3]);
  });

  it("keeps whole blocks of a cluster that a crash cut short and fails closed on other files", () => {
    const cut = bytes.slice(0, bytes.length - 2);
    expect(parseWebm(cut, 4).clusters).toHaveLength(4);
    expect(() => parseWebm(new Uint8Array([0x49, 0x44, 0x33, 0x04]))).toThrow(WebmSplitError);
  });
});
