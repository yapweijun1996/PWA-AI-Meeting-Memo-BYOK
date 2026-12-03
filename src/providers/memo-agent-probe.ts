import { AGENT_ROUTE_PROFILES, type AgentRoute } from "../domain/memo-agent-route";
import { checkProviderKey } from "./key-check";

export type AgentProbeResult =
  | { kind: "ok" }
  | { kind: "http"; status: number }
  // The server answered but refused the key (OpenAI's 401 has no CORS headers, so the browser hides the status).
  | { kind: "rejected" }
  | { kind: "unreachable" };

/** Non-billable browser reachability and key check for a Pi route. */
export async function probeAgentRoute(
  route: AgentRoute,
  key: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 15000,
): Promise<AgentProbeResult> {
  const result = await checkProviderKey(AGENT_ROUTE_PROFILES[route.profile].provider, key, fetchImpl, timeoutMs);
  if (result.kind === "valid") return { kind: "ok" };
  if (result.kind === "invalid") return { kind: "rejected" };
  if (result.kind === "http") return result;
  return { kind: "unreachable" };
}
