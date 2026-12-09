import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAcousticContinuityDefault, saveAcousticContinuityDefault } from "../src/providers/acoustic-default";

describe("automatic speaker grouping default", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  });
  it("is on until the person turns it off, then remembers", () => {
    expect(readAcousticContinuityDefault()).toBe(true);
    saveAcousticContinuityDefault(false);
    expect(readAcousticContinuityDefault()).toBe(false);
    saveAcousticContinuityDefault(true);
    expect(readAcousticContinuityDefault()).toBe(true);
  });
  it("defaults to on when storage is blocked", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } });
    expect(readAcousticContinuityDefault()).toBe(true);
    expect(() => saveAcousticContinuityDefault(false)).not.toThrow();
  });
});
