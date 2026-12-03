import { AGENT_ROUTE_PROFILES, type AgentRoute } from "../domain/memo-agent-route";

export type AgentProbeResult =
  | { kind: "ok" }
  | { kind: "http"; status: number }
  // The keyed request failed in the browser but the server answered an unauthenticated opaque request:
  // typically a 401 whose response has no CORS headers, which the browser reports as a network error.
  | { kind: "rejected" }
  | { kind: "unreachable" };

/**
 * Non-billable browser reachability check for a Pi route. It lists models (no generation, no tokens),
 * but sends the same Authorization and JSON Content-Type headers as the paid request so the browser
 * runs the same CORS preflight. It never reads the body and never includes the key in its result.
 */
export async function probeAgentRoute(
  route: AgentRoute,
  key: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 15000,
): Promise<AgentProbeResult> {
  const profile = AGENT_ROUTE_PROFILES[route.profile];
  const url = profile.endpoint.replace(/\/(responses|chat\/completions)$/, "/models");
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(timeoutMs),
    });
    void response.body?.cancel().catch(() => undefined);
    return response.ok ? { kind: "ok" } : { kind: "http", status: response.status };
  } catch {
    try {
      // No headers and no-cors: an opaque response proves the server was reached, even if it answered 401.
      await fetchImpl(url, { method: "GET", mode: "no-cors", cache: "no-store", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(timeoutMs) });
      return { kind: "rejected" };
    } catch {
      return { kind: "unreachable" };
    }
  }
}
