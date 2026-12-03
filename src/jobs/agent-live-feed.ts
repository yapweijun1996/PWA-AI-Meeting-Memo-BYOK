import { redactAgentSecret } from "../domain/memo-agent-contract";
import { summarizeToolResult, type ChatEntry } from "./meeting-chat-feed";

/**
 * Read-only mirror of the Pi review stream for display. It never feeds the saved record: receipts,
 * checkpoints and validation still use the complete, redacted wire the runner collects itself.
 */
type Listener = () => void;
const MAX_ENTRIES = 400;
const MAX_TEXT = 8000;
const listeners = new Set<Listener>();
let entries: ChatEntry[] = [];
let active = false;
let meetingId: string | null = null;
let buffer = "";
let decoder = new TextDecoder("utf-8", { fatal: false });
let secret = "";
const callIds = new Map<string, string>();

const emit = () => { for (const listener of listeners) listener(); };
const clip = (text: string) => (text.length > MAX_TEXT ? text.slice(-MAX_TEXT) : text);
function put(next: ChatEntry) {
  const index = entries.findIndex(entry => entry.id === next.id);
  entries = index < 0 ? [...entries, next].slice(-MAX_ENTRIES) : entries.map((entry, i) => (i === index ? next : entry));
}
function append(id: string, kind: "reasoning" | "assistant", delta: string) {
  const previous = entries.find(entry => entry.id === id);
  const before = previous && (previous.kind === "reasoning" || previous.kind === "assistant") ? previous.text : "";
  put({ id, kind, text: clip(before + redactAgentSecret(delta, secret)), done: false });
}

function handle(data: Record<string, unknown>) {
  const type = data.type;
  const item = data.item as { id?: string; type?: string; name?: string; call_id?: string; arguments?: string } | undefined;
  if (type === "response.output_item.added" && item?.id) {
    if (item.type === "reasoning") put({ id: `reasoning:${item.id}`, kind: "reasoning", text: "", done: false });
    else if (item.type === "message") put({ id: `assistant:${item.id}`, kind: "assistant", text: "", done: false });
    else if (item.type === "function_call" && item.call_id) {
      callIds.set(item.call_id, item.name ?? "");
      put({ id: `tool:${item.call_id}`, kind: "tool", callId: item.call_id, name: item.name ?? "", args: undefined, status: "running", summary: "" });
    }
  } else if ((type === "response.reasoning_summary_text.delta" || type === "response.reasoning_text.delta") && typeof data.item_id === "string" && typeof data.delta === "string") {
    append(`reasoning:${data.item_id}`, "reasoning", data.delta);
  } else if (type === "response.output_text.delta" && typeof data.item_id === "string" && typeof data.delta === "string") {
    append(`assistant:${data.item_id}`, "assistant", data.delta);
  } else if (type === "response.output_item.done" && item?.id) {
    for (const prefix of ["reasoning", "assistant"] as const) {
      const entry = entries.find(candidate => candidate.id === `${prefix}:${item.id}`);
      if (entry && (entry.kind === "reasoning" || entry.kind === "assistant")) put({ ...entry, done: true });
    }
    if (item.type === "function_call" && item.call_id) {
      const entry = entries.find(candidate => candidate.id === `tool:${item.call_id}`);
      let args: unknown;
      try { args = JSON.parse(item.arguments ?? ""); } catch { args = undefined; }
      if (entry?.kind === "tool") put({ ...entry, args });
    }
  }
}

function parse(text: string) {
  buffer += text.replace(/\r\n/g, "\n");
  let end: number;
  while ((end = buffer.indexOf("\n\n")) >= 0) {
    const block = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    const line = block.split("\n").find(value => value.startsWith("data:"));
    if (!line) continue;
    try { handle(JSON.parse(line.slice(5).trim()) as Record<string, unknown>); } catch { /* Malformed frames are ignored for display. */ }
  }
  if (buffer.length > 4 * 1024 * 1024) buffer = "";
}

export const liveAgentFeed = {
  subscribe(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  entries: () => entries,
  isActive: () => active,
  meetingId: () => meetingId,
  begin(id: string, key: string) { entries = []; active = true; meetingId = id; secret = key; buffer = ""; callIds.clear(); decoder = new TextDecoder("utf-8", { fatal: false }); emit(); },
  /** Provider bytes as they arrive; only parsed for display. */
  pushBytes(bytes: Uint8Array) { if (!active) return; parse(decoder.decode(bytes, { stream: true })); emit(); },
  /** Start of the next provider request in the same review. */
  nextRequest() { buffer = ""; decoder = new TextDecoder("utf-8", { fatal: false }); },
  toolDone(toolCallId: string, name: string, text: string, isError: boolean) {
    if (!active) return;
    const callId = toolCallId.split("|", 1)[0];
    const entry = entries.find(candidate => candidate.id === `tool:${callId}`);
    put({
      id: `tool:${callId}`, kind: "tool", callId, name, args: entry?.kind === "tool" ? entry.args : undefined,
      status: isError ? "error" : "done", summary: summarizeToolResult(name, redactAgentSecret(text, secret), isError),
    });
    emit();
  },
  end() { active = false; entries = entries.map(entry => (entry.kind === "tool" && entry.status === "running" ? { ...entry, status: "error" as const, summary: "Stopped" } : entry.kind === "reasoning" || entry.kind === "assistant" ? { ...entry, done: true } : entry)); emit(); },
  clear() { entries = []; active = false; meetingId = null; emit(); },
};
