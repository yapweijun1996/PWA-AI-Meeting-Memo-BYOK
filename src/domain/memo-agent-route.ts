import { z } from "zod";
import { MEMO_AGENT_MODEL } from "./memo-agent-contract";

/** Versioned, explicit routes. No price ranking or automatic model/provider fallback. */
export const AGENT_ROUTE_PROFILES = {
  "openai-luna-v1": {
    provider: "openai",
    model: MEMO_AGENT_MODEL,
    api: "openai-responses",
    endpoint: "https://api.openai.com/v1/responses",
    upstream: null,
    maxOutputTokens: 32768 as const,
    contextWindowTokens: 1_050_000,
  },
  "openrouter-luna-v1": {
    provider: "openrouter",
    model: `openai/${MEMO_AGENT_MODEL}`,
    api: "openai-completions",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    upstream: "openai",
    maxOutputTokens: 32768 as const,
    contextWindowTokens: 1_050_000,
  },
} as const;

export const AgentRouteSchema = z
  .object({
    version: z.literal(1),
    profile: z.enum(["openai-luna-v1", "openrouter-luna-v1"]),
    reasoning: z.enum(["low", "medium", "high"]),
    maxOutputTokens: z.union([
      z.literal(4096),
      z.literal(16384),
      z.literal(32768),
    ]),
  })
  .strict();
export type AgentRoute = z.infer<typeof AgentRouteSchema>;
type Selection = { provider: string; model: string };

export function agentRouteProfile(selection: Selection) {
  return (Object.keys(AGENT_ROUTE_PROFILES) as AgentRoute["profile"][]).find(
    (id) => {
      const profile = AGENT_ROUTE_PROFILES[id];
      return (
        profile.provider === selection.provider &&
        profile.model === selection.model
      );
    },
  );
}

export function newAgentRoute(selection: Selection): AgentRoute {
  const profile = agentRouteProfile(selection);
  if (!profile)
    throw new Error(
      "Pi review requires a supported explicit model route. Choose a supported model in Settings.",
    );
  return { version: 1, profile, reasoning: "high", maxOutputTokens: AGENT_ROUTE_PROFILES[profile].maxOutputTokens };
}

/** Old saved OpenAI plans retain their exact execution parameters when resumed. */
export function resolveAgentRoute(
  plan: Selection & { route?: AgentRoute },
): AgentRoute {
  const route = plan.route
    ? AgentRouteSchema.parse(plan.route)
    : {
        version: 1 as const,
        profile: "openai-luna-v1" as const,
        reasoning: "low" as const,
        maxOutputTokens: 4096 as const,
      };
  const profile = AGENT_ROUTE_PROFILES[route.profile];
  if (
    profile.provider !== plan.provider ||
    profile.model !== plan.model ||
    (!plan.route && plan.provider !== "openai")
  )
    throw new Error(
      "The saved Pi model route does not match its provider and model.",
    );
  return route;
}

/** Compact the transcript history once a request would reach this share of the model's declared window. */
export const AGENT_COMPACT_AT_RATIO = 0.75;
/**
 * Conservative serialized bytes per token for mixed Chinese/English JSON. The recorded 2026-12-03 review sent
 * about 85,000 input tokens at 256 KiB (about 3 bytes per token); 2.5 leaves margin so the byte ceiling stays under
 * the share above for CJK-heavy text. The declared window is metadata, not a measured limit.
 */
export const AGENT_BYTES_PER_TOKEN = 2.5;

let requestBytesOverride: number | undefined;
/** Test seam only: pin the request ceiling so boundary fixtures stay small. */
export function setAgentRequestBytesOverride(bytes: number | undefined) {
  requestBytesOverride = bytes;
}

/** Maximum serialized request bytes for a route, derived from its declared context window. */
export function agentRequestBytes(route: Pick<AgentRoute, "profile">): number {
  if (requestBytesOverride !== undefined) return requestBytesOverride;
  const { contextWindowTokens } = AGENT_ROUTE_PROFILES[route.profile];
  return Math.floor(contextWindowTokens * AGENT_COMPACT_AT_RATIO * AGENT_BYTES_PER_TOKEN);
}

export function formatAgentRequestBytes(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB` : `${Math.round(bytes / 1024)} KiB`;
}
