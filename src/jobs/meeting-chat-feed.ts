import type { AgentEvent, AgentMessage } from "@earendil-works/pi-agent-core";

/** UI-facing transcript of one meeting chat. Pure data so it can be tested without a browser. */
export type ChatEntry =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "reasoning"; text: string; done: boolean }
  | { id: string; kind: "assistant"; text: string; done: boolean }
  | {
      id: string;
      kind: "tool";
      callId: string;
      name: string;
      args: unknown;
      status: "running" | "done" | "error";
      summary: string;
    }
  | { id: string; kind: "notice"; tone: "error" | "info"; text: string }
  | { id: string; kind: "usage"; usage: ChatUsage; sessionCostUsd: number | null };

/** Provider usage for one chat message (every request it needed, including tool rounds). */
export type ChatUsage = {
  requests: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  /** Summed cost in USD; null when no request reported any cost. */
  costUsd: number | null;
  /** True only when every counted cost was reported by the provider rather than estimated from catalog prices. */
  costFromProvider: boolean;
};

type ReportedUsage = { input?: number; output?: number; cacheRead?: number; totalTokens?: number; cost?: { total?: number; totalFromProvider?: boolean } };

/**
 * Sum the usage of the assistant messages produced for the latest user message. Reads only data the
 * provider returned; a request that failed before any usage arrived contributes nothing.
 */
export function summarizeChatUsage(messages: readonly AgentMessage[]): ChatUsage | undefined {
  const start = messages.map(message => message.role).lastIndexOf("user");
  const total: ChatUsage = { requests: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, costUsd: null, costFromProvider: true };
  for (const message of messages.slice(start + 1)) {
    if (message.role !== "assistant") continue;
    const usage = (message as { usage?: ReportedUsage }).usage;
    if (!usage) continue;
    const input = usage.input ?? 0, output = usage.output ?? 0, cached = usage.cacheRead ?? 0;
    if (!input && !output && !cached && !usage.totalTokens) continue;
    total.requests++;
    total.inputTokens += input;
    total.cachedInputTokens += cached;
    total.outputTokens += output;
    const cost = usage.cost?.total;
    if (typeof cost === "number" && Number.isFinite(cost) && cost > 0) {
      total.costUsd = (total.costUsd ?? 0) + cost;
      if (!usage.cost?.totalFromProvider) total.costFromProvider = false;
    }
  }
  return total.requests ? total : undefined;
}

const MAX_ENTRY_TEXT = 60_000;
const clip = (text: string) => (text.length > MAX_ENTRY_TEXT ? text.slice(-MAX_ENTRY_TEXT) : text);

function upsert(entries: ChatEntry[], next: ChatEntry): ChatEntry[] {
  const index = entries.findIndex(entry => entry.id === next.id);
  if (index < 0) return [...entries, next];
  const copy = entries.slice();
  copy[index] = next;
  return copy;
}

/** One-line, human readable account of a local transcript lookup result. */
export function summarizeToolResult(name: string, text: string, isError: boolean): string {
  if (isError) return text.slice(0, 160);
  try {
    const value = JSON.parse(text) as { matches?: unknown[]; excerpts?: unknown[]; next?: unknown; message?: string };
    if (name === "search_transcript" && Array.isArray(value.matches)) return `${value.matches.length} matching passages`;
    if (name === "read_transcript_range" && Array.isArray(value.excerpts)) return `${value.excerpts.length} passages read`;
  } catch { /* Fall through to the plain text form. */ }
  return text.slice(0, 160);
}

/** Fold a Pi agent event into the visible chat entries. Unknown events leave entries unchanged. */
export function applyAgentEvent(entries: ChatEntry[], event: AgentEvent, turn: number): ChatEntry[] {
  if (event.type === "message_update") {
    const update = event.assistantMessageEvent;
    if (update.type === "thinking_start" || update.type === "thinking_delta" || update.type === "thinking_end") {
      const id = `reasoning:${turn}:${update.contentIndex}`;
      const previous = entries.find(entry => entry.id === id);
      const before = previous?.kind === "reasoning" ? previous.text : "";
      const text = update.type === "thinking_delta" ? before + update.delta : update.type === "thinking_end" ? update.content : before;
      return upsert(entries, { id, kind: "reasoning", text: clip(text), done: update.type === "thinking_end" });
    }
    if (update.type === "text_start" || update.type === "text_delta" || update.type === "text_end") {
      const id = `assistant:${turn}:${update.contentIndex}`;
      const previous = entries.find(entry => entry.id === id);
      const before = previous?.kind === "assistant" ? previous.text : "";
      const text = update.type === "text_delta" ? before + update.delta : update.type === "text_end" ? update.content : before;
      return upsert(entries, { id, kind: "assistant", text: clip(text), done: update.type === "text_end" });
    }
    return entries;
  }
  if (event.type === "tool_execution_start")
    return upsert(entries, {
      id: `tool:${event.toolCallId}`, kind: "tool", callId: event.toolCallId, name: event.toolName,
      args: event.args, status: "running", summary: "",
    });
  if (event.type === "tool_execution_end") {
    const id = `tool:${event.toolCallId}`;
    const previous = entries.find(entry => entry.id === id);
    const text = Array.isArray(event.result?.content)
      ? event.result.content.filter((part: { type: string }) => part.type === "text").map((part: { text: string }) => part.text).join("\n")
      : "";
    return upsert(entries, {
      id, kind: "tool", callId: event.toolCallId, name: event.toolName,
      args: previous?.kind === "tool" ? previous.args : undefined,
      status: event.isError ? "error" : "done",
      summary: summarizeToolResult(event.toolName, text, event.isError),
    });
  }
  return entries;
}

/** Mark any entry still streaming as finished, e.g. after an abort or an error. */
export function settleEntries(entries: ChatEntry[]): ChatEntry[] {
  return entries.map(entry =>
    (entry.kind === "reasoning" || entry.kind === "assistant") && !entry.done ? { ...entry, done: true }
      : entry.kind === "tool" && entry.status === "running" ? { ...entry, status: "error", summary: "Stopped" }
      : entry);
}

/** Citation markers look like [S12]; the number is the zero-based passage index returned by the lookup tools. */
export function citedPassageIndexes(text: string): number[] {
  const found = new Set<number>();
  for (const match of text.matchAll(/\[S(\d{1,6})\]/g)) found.add(Number(match[1]));
  return [...found];
}
