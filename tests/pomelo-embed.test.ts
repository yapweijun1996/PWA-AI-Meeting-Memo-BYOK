import { describe, expect, it } from "vitest";
import { isPomeloOsEmbedded } from "../src/pomelo/embed";

function frame(href: string, embedded: boolean) {
  const storage = new Map<string, string>();
  const w = {
    location: { href },
    parent: {},
    sessionStorage: {
      setItem: (key: string, value: string) => { storage.set(key, value); },
      getItem: (key: string) => storage.get(key) ?? null,
    },
  };
  if (!embedded) w.parent = w;
  return w;
}

describe("Pomelo OS embed mode", () => {
  it("requires both the host parameter and a parent window", () => {
    expect(isPomeloOsEmbedded(frame("https://memo.pomelostem.com/?host=os", true) as unknown as Window)).toBe(true);
    expect(isPomeloOsEmbedded(frame("https://memo.pomelostem.com/?host=os", false) as unknown as Window)).toBe(false);
    expect(isPomeloOsEmbedded(frame("https://memo.pomelostem.com/?host=other", true) as unknown as Window)).toBe(false);
  });

  it("keeps the mode after navigation and still requires a parent window", () => {
    const w = frame("https://memo.pomelostem.com/?host=os", true);
    expect(isPomeloOsEmbedded(w as unknown as Window)).toBe(true);
    w.location.href = "https://memo.pomelostem.com/#/settings";
    expect(isPomeloOsEmbedded(w as unknown as Window)).toBe(true);
    w.parent = w;
    expect(isPomeloOsEmbedded(w as unknown as Window)).toBe(false);
  });

  it("recognizes the URL when session storage is unavailable", () => {
    const w = frame("https://memo.pomelostem.com/?host=os", true);
    Object.defineProperty(w, "sessionStorage", { get: () => { throw new Error("Storage denied"); } });
    expect(isPomeloOsEmbedded(w as unknown as Window)).toBe(true);
  });
});
