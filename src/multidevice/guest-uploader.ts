// Sends a guest phone's finished recorder parts to the session, one at a time, with their place on the server clock.
import { assembleFinishedPart } from "../audio/recorder";
import type { RecordingSessionApi } from "./session-api";

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class GuestUploader {
  private chain: Promise<void> = Promise.resolve();
  uploaded = 0;
  failed = 0;
  lastError = "";

  constructor(
    private readonly api: RecordingSessionApi,
    private readonly sessionId: string,
    private readonly deviceId: string,
    private readonly recorderSessionId: string,
    /** Server time when this phone's recording started. */
    private readonly startedAtServerMs: number,
    private readonly onChange: () => void,
  ) {}

  enqueue(part: number) {
    this.chain = this.chain.then(() => this.send(part));
  }

  settled(): Promise<void> {
    return this.chain;
  }

  private async send(part: number) {
    try {
      const file = await assembleFinishedPart(this.recorderSessionId, part);
      if (!file) return;
      await this.api.uploadPart(this.sessionId, {
        deviceId: this.deviceId,
        index: part,
        startedAtServerMs: Math.round(this.startedAtServerMs + file.startSeconds * 1000),
        durationMs: Math.round(file.durationSeconds * 1000),
        sha256: await sha256Hex(file.blob),
        mime: file.type,
        blob: file.blob,
      });
      this.uploaded += 1;
    } catch (error) {
      // The part stays on this phone; the guest can still save it locally.
      this.failed += 1;
      this.lastError = error instanceof Error ? error.message : "Upload failed.";
    }
    this.onChange();
  }
}
