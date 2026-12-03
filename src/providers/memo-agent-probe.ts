import { AGENT_ROUTE_PROFILES, type AgentRoute } from "../domain/memo-agent-route";

export type AgentProbeResult =
  | { kind: "ok" }
  | { kind: "http"; status: number }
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
    return { kind: "unreachable" };
  }
}
