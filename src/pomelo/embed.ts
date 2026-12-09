const EMBED_KEY = "meeting-memo:pomelo-os-embedded-v1";

export function isPomeloOsEmbedded(w: Window = globalThis.window): boolean {
  if (!w?.parent || w.parent === w) return false;
  const requested = new URL(w.location.href).searchParams.get("host") === "os";
  try {
    if (requested) w.sessionStorage.setItem(EMBED_KEY, "1");
    return requested || w.sessionStorage.getItem(EMBED_KEY) === "1";
  } catch {
    return requested;
  }
}
