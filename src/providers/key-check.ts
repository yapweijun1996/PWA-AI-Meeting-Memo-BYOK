import type { Provider } from "./credentials";
import { gatewayUrl } from "../pomelo/config";

export type KeyCheckResult =
  | { kind: "valid" }
  | { kind: "invalid" }
  | { kind: "http"; status: number }
  | { kind: "blocked" };

/** Free, authenticated GET endpoint on the Pomelo AI Gateway; both model families share it. */
const CHECK_URL: Record<Provider, string> = {
  openai: gatewayUrl("/models"),
  openrouter: gatewayUrl("/models"),
};

/**
 * Non-billable key check. Sends the same Authorization and JSON headers as a paid request so the browser
 * runs the same CORS preflight, but never generates tokens, never reads the body and never returns the key.
 * OpenAI's 401 carries no CORS headers, so the browser reports it as a network error. When the keyed request
 * fails, an unauthenticated no-cors request distinguishes "server reached, key refused" from "blocked".
 */
export async function checkProviderKey(
  provider: Provider,
  key: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 15000,
): Promise<KeyCheckResult> {
  const url = CHECK_URL[provider];
  const options = { cache: "no-store", redirect: "error", credentials: "omit" } as const;
  const keyed = () => fetchImpl(url, {
    ...options,
    method: "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  let response: Response | undefined;
  try {
    response = await keyed();
  } catch {
    // One immediate retry: a transient network error must not be mistaken for a refused key.
    try { response = await keyed(); } catch { /* fall through to the reachability probe */ }
  }
  if (response) {
    void response.body?.cancel().catch(() => undefined);
    if (response.ok) return { kind: "valid" };
    return response.status === 401 ? { kind: "invalid" } : { kind: "http", status: response.status };
  }
  // Both keyed attempts failed. Only when the server is reachable without credentials is a hidden 401 likely.
  try {
    await fetchImpl(url, { ...options, method: "GET", mode: "no-cors", signal: AbortSignal.timeout(timeoutMs) });
    return { kind: "invalid" };
  } catch {
    return { kind: "blocked" };
  }
}

/** Pre-send gate before a paid request; separate export so callers' request counts stay explicit. */
export const preflightProviderKey = (provider: Provider, key: string): Promise<KeyCheckResult> => checkProviderKey(provider, key);
