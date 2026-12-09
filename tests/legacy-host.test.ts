import { describe, expect, it } from "vitest";
import { isLegacyPagesHost, NEW_HOME } from "../src/pwa/legacy-host";

describe("legacy GitHub Pages host", () => {
  it("detects the old Pages address only", () => {
    expect(isLegacyPagesHost("yapweijun1996.github.io")).toBe(true);
    expect(isLegacyPagesHost("YAPWEIJUN1996.GITHUB.IO")).toBe(true);
    expect(isLegacyPagesHost("memo.pomelostem.com")).toBe(false);
    expect(isLegacyPagesHost("127.0.0.1")).toBe(false);
    expect(NEW_HOME).toBe("https://memo.pomelostem.com/");
  });
});
