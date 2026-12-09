// Independently decodable windows of a browser-recorded WebM (Matroska) audio file.
// MediaRecorder writes an EBML header, a Segment of unknown size, Info and Tracks, then Clusters of unknown size.
// A window is the header followed by a run of whole Clusters, so it decodes without the rest of the file.
// Unknown layouts fail closed.

export class WebmSplitError extends Error {
  constructor(message = "Unsupported WebM recording layout.") {
    super(message);
    this.name = "WebmSplitError";
  }
}

const ID = {
  EBML: 0x1a45dfa3,
  Segment: 0x18538067,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Duration: 0x4489,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  Cues: 0x1c53bb6b,
} as const;
const CLUSTER_CHILDREN = new Set([0xe7, 0xa3, 0xa0, 0xa7, 0xab, 0xec, 0x5854, 0xaf]);

type Element = { id: number; dataStart: number; size: number | null; end: number };

function readId(bytes: Uint8Array, at: number): { id: number; length: number } {
  const first = bytes[at];
  if (first === undefined) throw new WebmSplitError("Truncated WebM element.");
  const length = first & 0x80 ? 1 : first & 0x40 ? 2 : first & 0x20 ? 3 : first & 0x10 ? 4 : 0;
  if (!length || at + length > bytes.length) throw new WebmSplitError("Invalid WebM element id.");
  let id = 0;
  for (let i = 0; i < length; i++) id = id * 256 + bytes[at + i]!;
  return { id, length };
}

function readSize(bytes: Uint8Array, at: number): { size: number | null; length: number } {
  const first = bytes[at];
  if (first === undefined || first === 0) throw new WebmSplitError("Invalid WebM element size.");
  let length = 1;
  while (!(first & (0x80 >> (length - 1)))) length++;
  if (at + length > bytes.length) throw new WebmSplitError("Truncated WebM element size.");
  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[at + i]!;
    if (bytes[at + i] !== 0xff) allOnes = false;
  }
  return { size: allOnes ? null : value, length };
}

function readElement(bytes: Uint8Array, at: number): Element {
  const id = readId(bytes, at);
  const size = readSize(bytes, at + id.length);
  const dataStart = at + id.length + size.length;
  return { id: id.id, dataStart, size: size.size, end: size.size === null ? -1 : dataStart + size.size };
}

function readUint(bytes: Uint8Array, start: number, end: number): number {
  let value = 0;
  for (let i = start; i < end; i++) value = value * 256 + bytes[i]!;
  return value;
}

export interface WebmCluster {
  offset: number;
  end: number;
  /** Start of the cluster on the recording's timeline, in seconds. */
  startSeconds: number;
}

export interface WebmLayout {
  /** Bytes before the first Cluster: EBML header, Segment header, Info, Tracks. */
  headerEnd: number;
  /** Offset of an 8-byte float Duration inside Info, if present. */
  durationOffset: number | null;
  timecodeScale: number;
  clusters: WebmCluster[];
  totalSeconds: number;
}

export function parseWebm(bytes: Uint8Array, totalSeconds?: number): WebmLayout {
  const ebml = readElement(bytes, 0);
  if (ebml.id !== ID.EBML || ebml.size === null) throw new WebmSplitError("Not a WebM recording.");
  const segment = readElement(bytes, ebml.end);
  if (segment.id !== ID.Segment) throw new WebmSplitError("WebM segment is missing.");
  const segmentEnd = segment.size === null ? bytes.length : Math.min(bytes.length, segment.end);
  let at = segment.dataStart;
  let timecodeScale = 1_000_000;
  let durationOffset: number | null = null;
  let headerEnd = -1;
  const clusters: WebmCluster[] = [];
  while (at < segmentEnd) {
    const element = readElement(bytes, at);
    if (element.id === ID.Cluster) {
      if (headerEnd < 0) headerEnd = at;
      // A live recording leaves the cluster size unknown: walk its children until the next top-level element.
      let child = element.dataStart;
      let timecode: number | null = null;
      const limit = element.size === null ? segmentEnd : Math.min(segmentEnd, element.end);
      while (child < limit) {
        const head = readElement(bytes, child);
        if (element.size === null && !CLUSTER_CHILDREN.has(head.id)) break;
        if (head.size === null) throw new WebmSplitError("Unsized WebM block.");
        if (head.end > bytes.length) {
          // The last cluster of a crashed recording can be cut mid-block; keep only whole blocks.
          break;
        }
        if (head.id === ID.Timecode) timecode = readUint(bytes, head.dataStart, head.end);
        child = head.end;
      }
      if (timecode === null) throw new WebmSplitError("WebM cluster has no timecode.");
      clusters.push({ offset: at, end: child, startSeconds: (timecode * timecodeScale) / 1e9 });
      at = child;
      continue;
    }
    if (element.size === null) throw new WebmSplitError("Unsized WebM element outside a cluster.");
    if (element.id === ID.Info) {
      let child = element.dataStart;
      while (child < element.end) {
        const head = readElement(bytes, child);
        if (head.size === null) throw new WebmSplitError();
        if (head.id === ID.TimecodeScale) timecodeScale = readUint(bytes, head.dataStart, head.end);
        if (head.id === ID.Duration && head.size === 8) durationOffset = head.dataStart;
        child = head.end;
      }
    }
    if (element.id === ID.Cues) break;
    at = element.end;
  }
  if (headerEnd < 0 || !clusters.length) throw new WebmSplitError("WebM recording has no audio clusters.");
  const last = clusters[clusters.length - 1]!;
  return { headerEnd, durationOffset, timecodeScale, clusters, totalSeconds: totalSeconds ?? last.startSeconds };
}

export interface WebmWindow {
  index: number;
  ownStartSeconds: number;
  ownDurationSeconds: number;
  leadInSeconds: number;
  firstCluster: number;
  lastCluster: number;
}

/**
 * Plan windows of about `targetSeconds`, each starting `minLeadInSeconds` (or more) earlier on a cluster boundary so
 * the Opus decoder has settled before the window's own audio begins.
 */
export function planWebmWindows(layout: WebmLayout, targetSeconds: number, minLeadInSeconds: number): WebmWindow[] {
  const { clusters, totalSeconds } = layout;
  const windows: WebmWindow[] = [];
  let ownStart = 0;
  while (ownStart < totalSeconds) {
    const ownEnd = Math.min(totalSeconds, ownStart + targetSeconds);
    let first = 0;
    for (let i = 0; i < clusters.length; i++) if (clusters[i]!.startSeconds <= ownStart - minLeadInSeconds) first = i;
    let last = clusters.length - 1;
    for (let i = clusters.length - 1; i >= 0; i--) if (clusters[i]!.startSeconds < ownEnd) {
      last = i;
      break;
    }
    windows.push({
      index: windows.length,
      ownStartSeconds: ownStart,
      ownDurationSeconds: ownEnd - ownStart,
      leadInSeconds: ownStart - clusters[first]!.startSeconds,
      firstCluster: first,
      lastCluster: Math.max(first, last),
    });
    ownStart = ownEnd;
  }
  return windows;
}

/** The header plus the window's clusters, with the Duration rewritten to the window's length when present. */
export function readWebmWindow(bytes: Uint8Array, layout: WebmLayout, window: WebmWindow, type = "audio/webm"): Blob {
  const header = bytes.slice(0, layout.headerEnd);
  if (layout.durationOffset !== null) {
    const ms = (window.leadInSeconds + window.ownDurationSeconds) * (1e9 / layout.timecodeScale);
    new DataView(header.buffer).setFloat64(layout.durationOffset, ms);
  }
  const from = layout.clusters[window.firstCluster]!.offset;
  const to = layout.clusters[window.lastCluster]!.end;
  return new Blob([header, bytes.slice(from, to)], { type });
}
