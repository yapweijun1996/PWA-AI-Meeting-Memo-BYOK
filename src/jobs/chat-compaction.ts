import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { AGENT_BYTES_PER_TOKEN, AGENT_ROUTE_PROFILES, agentRequestBytes, type AgentRoute } from "../domain/memo-agent-route";
import { longContextPriceTierTokens } from "../domain/model-windows";

/** Room kept for the new question and the lookups its own turn performs, on top of the system prompt. */
export const CHAT_TURN_RESERVE_BYTES = 256 * 1024;
const MIN_HISTORY_BYTES = 64 * 1024;
const DIGEST_MARKER = "[Local digest of earlier chat turns, compacted to stay inside the model window]";
const MAX_DIGEST_CHARS = 6000;
const LINE_CHARS = 280;

const bytes = (message: AgentMessage) => new TextEncoder().encode(JSON.stringify(message)).length;

/** Share of the price tier a request may use, because bytes-per-token is only an estimate. */
const PRICE_TIER_SAFETY = 0.9;
/** `price-tier` keeps a whole request under the provider's long-context price threshold; `window` allows up to the 75% window ceiling. */
export type ChatHistoryBudget = "price-tier" | "window";

/**
 * Serialized bytes of earlier chat turns that may be resent with the next message. The request ceiling is
 * the lower of the route's 75% window ceiling (see memo-agent-route.ts) and, by default, 90% of the model's
 * long-context price tier, so a long chat does not silently move every request into the higher price band.
 * The system prompt and a reserve for the new turn come off the top. Bytes per token is an estimate, so
 * the tier is avoided on a best-effort basis, not guaranteed.
 */
export function chatHistoryBudgetBytes(route: Pick<AgentRoute, "profile">, systemPromptBytes: number, mode: ChatHistoryBudget = "price-tier"): number {
  let ceiling = agentRequestBytes(route);
  const tier = mode === "price-tier" ? longContextPriceTierTokens(AGENT_ROUTE_PROFILES[route.profile].model) : undefined;
  if (tier) ceiling = Math.min(ceiling, Math.floor(tier * PRICE_TIER_SAFETY * AGENT_BYTES_PER_TOKEN));
  return Math.max(MIN_HISTORY_BYTES, ceiling - systemPromptBytes - CHAT_TURN_RESERVE_BYTES);
}

const textOf = (message: AgentMessage): string => {
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map(part => (part && typeof part === "object" && (part as { type?: string }).type === "text" ? String((part as { text?: unknown }).text ?? "") : "")).join(" ");
};
const clip = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > LINE_CHARS ? `${flat.slice(0, LINE_CHARS - 1)}…` : flat;
};

/** Deterministic, local summary of dropped turns: what was asked and the final answer given. No provider call. */
function digestOf(turns: readonly (readonly AgentMessage[])[]): string {
  const lines: string[] = [];
  for (const turn of turns) {
    const question = textOf(turn[0]);
    if (question.startsWith(DIGEST_MARKER)) {
      lines.push(...question.slice(DIGEST_MARKER.length).split("\n").filter(Boolean));
      continue;
    }
    const answer = [...turn].reverse().find(message => message.role === "assistant" && textOf(message).trim());
    lines.push(`- Asked: ${clip(question)}${answer ? ` | Answered: ${clip(textOf(answer))}` : ""}`);
  }
  let text = lines.join("\n");
  // Keep the newest lines when the digest itself grows too large.
  while (text.length > MAX_DIGEST_CHARS && lines.length > 1) { lines.shift(); text = lines.join("\n"); }
  return `${DIGEST_MARKER}\n${text}`;
}

export type CompactedChat = { messages: AgentMessage[]; compactedTurns: number };

/**
 * Keep the newest whole turns that fit `maxBytes`, always including the latest one, and replace the older
 * turns with one local digest message so context is summarized rather than silently forgotten. A turn (a
 * user message with everything it triggered) is never split, so tool calls stay paired with their results.
 */
export function compactChatHistory(history: readonly AgentMessage[], maxBytes: number): CompactedChat {
  const starts = history.flatMap((message, index) => (message.role === "user" ? [index] : []));
  if (!starts.length) return { messages: history.slice(), compactedTurns: 0 };
  const turns = starts.map((start, index) => history.slice(start, starts[index + 1] ?? history.length));
  const sizes = turns.map(turn => turn.reduce((sum, message) => sum + bytes(message), 0));
  let keepFrom = turns.length - 1;
  let used = sizes[keepFrom];
  while (keepFrom > 0 && used + sizes[keepFrom - 1] <= maxBytes) used += sizes[--keepFrom];
  if (keepFrom === 0) return { messages: history.slice(), compactedTurns: 0 };
  const digest = { role: "user", content: digestOf(turns.slice(0, keepFrom)), timestamp: Date.now() } as AgentMessage;
  return { messages: [digest, ...turns.slice(keepFrom).flat()], compactedTurns: keepFrom };
}
