import { resolveMemoLanguage, type MemoLanguagePreference } from "../domain/memo-language";
import { getPomeloToken } from "../pomelo/session";
import {
  readSettings,
  writeSettings,
  type SettingsRecord,
} from "../storage/settings";
export type Provider = "openai" | "openrouter";
export type Stage = "speech" | "memo";
export type Selection = { provider: Provider; model: string };
const defaults: Record<Provider, Record<Stage, string>> = {
  openai: { speech: "gpt-transcribe", memo: "gpt-6-luna" },
  openrouter: { speech: "elevenlabs/scribe-v2", memo: "openai/gpt-6-luna" },
};
let settings: SettingsRecord = {
  version: 1,
  revision: 0,
  keys: { openai: "", openrouter: "" },
  speech: { provider: "openrouter", model: defaults.openrouter.speech },
  memo: { provider: "openai", model: defaults.openai.memo },
  speechRate: null,
};
let storageError = "";
const unavailable =
  "Settings could not be read from local storage. Your meetings were not removed. Check browser storage permissions before saving settings.";
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("meeting-memo-settings-changes-v1")
    : null;
export async function initializeSettings() {
  try {
    const saved = await readSettings();
    if (saved && saved.revision >= settings.revision) settings = saved;
    storageError = "";
    // Remove provider keys saved by earlier BYOK versions; this app no longer sends them anywhere.
    if (settings.keys.openai || settings.keys.openrouter) {
      try { settings = await writeSettings({ ...settings, keys: { openai: "", openrouter: "" } }, settings.revision); }
      catch { settings = { ...settings, keys: { openai: "", openrouter: "" } }; }
    }
  } catch {
    storageError = unavailable;
  }
}
channel?.addEventListener("message", () => {
  void initializeSettings().then(() => {
    window.dispatchEvent(new Event("memo-settings-external"));
    window.dispatchEvent(new Event("memo-keys-changed"));
  });
});
export const getSettingsStorageError = () => storageError;
export function subscribeSettingsChanges(listener: () => void) {
  window.addEventListener("memo-keys-changed", listener);
  return () => window.removeEventListener("memo-keys-changed", listener);
}
export const getSettingsRevision = () => settings.revision;
/** Changes when settings or Pomelo sign-in change, so views re-render for either. */
export const getCredentialSnapshot = () => `${settings.revision}:${getPomeloToken() ? "in" : "out"}`;
export const defaultModel = (provider: Provider, stage: Stage) =>
  defaults[provider][stage];
export const getSelection = (stage: Stage): Selection => ({
  ...settings[stage],
});
/**
 * Pomelo AI credit replaces bring-your-own keys (owner decision 2026-12-08). Every provider family is reached
 * through the Pomelo AI Gateway with the signed-in Pomelo access token; "" means signed out.
 */
export const getKey = (_provider: Provider) => getPomeloToken();
export const getSpeechRate = () => settings.speechRate;
const languageOverrideKey = "meeting-memo:ui-language-override";
export const getUiLanguage = (): "en" | "zh-CN" | "ms" => {
  try { const value = localStorage.getItem(languageOverrideKey); if (value === "en" || value === "zh-CN" || value === "ms") return value; } catch { /* Fall back to the stored settings record. */ }
  return settings.uiLanguage ?? "en";
};
export const getMemoLanguagePreference = (): MemoLanguagePreference => settings.memoLanguage ?? "interface";
export const getMemoOutputLanguage = () => resolveMemoLanguage(getMemoLanguagePreference(), getUiLanguage());
export function setUiLanguageOverride(language: "en" | "zh-CN" | "ms") { localStorage.setItem(languageOverrideKey, language); window.dispatchEvent(new Event("memo-keys-changed")); }
if (typeof window !== "undefined") window.addEventListener("storage", (event) => { if (event.key === languageOverrideKey || event.key === null) window.dispatchEvent(new Event("memo-keys-changed")); });
export const getSpeechRateContext = () => settings.speechRateContext ?? null;
export function calculateSpeechEstimate(value: SettingsRecord, seconds: number | null | undefined) {
  const context = value.speechRateContext;
  const rate = value.speechRate;
  if (rate === null || !context || context.provider !== value.speech.provider || context.model !== value.speech.model || seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  return { amount: rate * seconds / 60, rate, seconds, ...context };
}
export const getSpeechEstimate = (seconds: number | null | undefined) => calculateSpeechEstimate(settings, seconds);
let pendingWrite: Promise<void> | undefined;
let dirty = false;
export const setSettingsDirty = (value: boolean) => {
  dirty = value;
};
export const isSettingsDirty = () => dirty;
export async function flushSettingsWrites() {
  if (pendingWrite) await pendingWrite;
  if (dirty) throw new Error("Save your settings before updating.");
}
export function saveSettings(
  value: Omit<SettingsRecord, "version" | "revision">,
  expectedRevision: number,
) {
  const write = commitSettings(value, expectedRevision);
  pendingWrite = write;
  void write.then(
    () => {
      if (pendingWrite === write) pendingWrite = undefined;
    },
    () => {
      if (pendingWrite === write) pendingWrite = undefined;
    },
  );
  return write;
}
async function commitSettings(
  value: Omit<SettingsRecord, "version" | "revision">,
  expectedRevision: number,
) {
  if (storageError) throw new Error(unavailable);
  try {
    settings = await writeSettings(
      { version: 1, revision: expectedRevision, ...value },
      expectedRevision,
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Settings changed in another tab")
    )
      throw error;
    throw new Error(
      "Could not save settings on this device. Your unsaved entries are still visible; check browser storage permissions and try again.",
      { cause: error },
    );
  }
  window.dispatchEvent(new Event("memo-keys-changed"));
  channel?.postMessage("updated");
}

export async function saveUiLanguagePreference(language: "en" | "zh-CN" | "ms") {
  if (pendingWrite) throw new Error("Wait for settings to finish saving before changing the language.");
  setUiLanguageOverride(language);
}
