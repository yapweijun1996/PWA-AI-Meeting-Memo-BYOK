/** Automatic speaker grouping is on by default; the person's last choice is remembered on this device. */
const KEY = "meeting-memo:acoustic-continuity-default";

export function readAcousticContinuityDefault(): boolean {
  try { return localStorage.getItem(KEY) !== "0"; } catch { return true; }
}

export function saveAcousticContinuityDefault(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* Storage unavailable: keep this page's choice only. */ }
}
