import "fake-indexeddb/auto";
import { afterEach, expect, test, vi } from "vitest";
import type { AgentEvent } from "@earendil-works/pi-agent-core";
import { sampleMeeting } from "../src/domain/model";
import { getMeeting, saveMeeting } from "../src/storage/repository";
import { runMeetingChat } from "../src/jobs/meeting-chat";
import { applyAgentEvent, citedPassageIndexes, summarizeToolResult, type ChatEntry } from "../src/jobs/meeting-chat-feed";

vi.stubGlobal("window", new EventTarget());
const key = "sk-synthetic-chat-unit-key";
const selection = { provider: "openai" as const, model: "gpt-6-luna" };
afterEach(() => vi.restoreAllMocks());

const frame = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
function respond(output: Record<string, unknown>[], deltas: string[] = []) {
  const body = frame("response.created", { response: { id: "r", status: "in_progress" } }) +
    output.map((item, index) => frame("response.output_item.added", { output_index: index, item: { ...item, status: "in_progress", ...(item.type === "message" ? { content: [] } : {}) } }) +
      (item.type === "message" ? frame("response.content_part.added", { output_index: index, content_index: 0, item_id: item.id, part: { type: "output_text", text: "", annotations: [] } }) +
        deltas.map(delta => frame("response.output_text.delta", { output_index: index, content_index: 0, item_id: item.id, delta })).join("") +
        frame("response.output_text.done", { output_index: index, content_index: 0, item_id: item.id, text: deltas.join("") }) : "") +
      frame("response.output_item.done", { output_index: index, item })).join("") +
    frame("response.completed", { response: { id: "r", status: "completed", output, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}
const functionCall = (name: string, args: object, id: string) => ({ type: "function_call", id: `fc-${id}`, call_id: id, name, arguments: JSON.stringify(args), status: "completed" });

test("chat streams lookups and text, then saves a cited memo draft that needs review", async () => {
  const meeting = await saveMeeting(sampleMeeting());
  const source = meeting.segments[0];
  const answer = "Draft saved. See [S0].";
  const replies = [
    () => respond([functionCall("read_transcript_range", { startIndex: 0, count: 1 }, "call-read")]),
    () => respond([functionCall("propose_memo", { template: "decision", items: [{ type: "summary", text: "Evidence backed summary.", source_segment_ids: [source.id] }] }, "call-memo")]),
    () => respond([{ type: "message", id: "msg", role: "assistant", status: "completed", content: [{ type: "output_text", text: answer, annotations: [] }] }], ["Draft ", "saved. ", "See [S0]."]),
  ];
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(init.body as string));
    return replies[posts.length - 1]();
  }));
  let entries: ChatEntry[] = [];
  let turn = 0;
  let savedId = "";
  const history = await runMeetingChat({
    meeting, history: [], question: "Draft the memo focused on decisions", selection, key, outputLanguage: "meeting",
    signal: new AbortController().signal,
    onEvent: (event: AgentEvent) => { if (event.type === "turn_start") turn++; entries = applyAgentEvent(entries, event, turn); },
    onMemoSaved: (_saved, memoId) => { savedId = memoId; },
  });
  expect(posts).toHaveLength(3);
  expect(history.at(-1)?.role).toBe("assistant");
  expect(entries.filter(entry => entry.kind === "tool").map(entry => entry.kind === "tool" && entry.status)).toEqual(["done", "done"]);
  const text = entries.find(entry => entry.kind === "assistant");
  expect(text).toMatchObject({ text: answer, done: true });
  const latest = await getMeeting(meeting.id);
  const memo = latest!.memos.find(item => item.id === savedId)!;
  expect(memo.template).toBe("decision");
  expect(memo.items[0].sources).toEqual([{ id: source.id, revision: source.revision }]);
  expect(memo.model).toContain("chat");
  expect(JSON.stringify(posts)).not.toContain(key);
});

test("propose_memo refuses a citation the chat never read", async () => {
  const meeting = await saveMeeting(sampleMeeting());
  const replies = [
    () => respond([functionCall("propose_memo", { items: [{ type: "summary", text: "Unread claim.", source_segment_ids: [meeting.segments[0].id] }] }, "call-memo")]),
    () => respond([{ type: "message", id: "msg", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Could not save.", annotations: [] }] }], ["Could not save."]),
  ];
  let count = 0;
  vi.stubGlobal("fetch", vi.fn(async () => replies[count++]()));
  let entries: ChatEntry[] = [];
  await runMeetingChat({ meeting, history: [], question: "memo", selection, key, outputLanguage: "meeting", signal: new AbortController().signal,
    onEvent: event => { entries = applyAgentEvent(entries, event, 1); }, onMemoSaved: () => { throw new Error("must not save"); } });
  const tool = entries.find(entry => entry.kind === "tool");
  expect(tool).toMatchObject({ status: "error" });
  expect((await getMeeting(meeting.id))!.memos).toHaveLength(meeting.memos.length);
});

test("feed helpers summarize lookups and extract citation markers", () => {
  expect(summarizeToolResult("search_transcript", JSON.stringify({ matches: [1, 2], nextIndex: null }), false)).toBe("2 matching passages");
  expect(summarizeToolResult("read_transcript_range", JSON.stringify({ excerpts: [1], next: null }), false)).toBe("1 passages read");
  expect(citedPassageIndexes("a [S3] b [S3] [S10] [x]")).toEqual([3, 10]);
});

import { trimChatHistory } from "../src/jobs/meeting-chat";

test("history trimming drops whole oldest turns, keeps tool pairs and always keeps the latest turn", () => {
  const user = (text: string) => ({ role: "user", content: text, timestamp: 0 }) as never;
  const call = (id: string) => ({ role: "assistant", content: [{ type: "toolCall", id, name: "x", arguments: {} }] }) as never;
  const result = (id: string) => ({ role: "toolResult", toolCallId: id, content: [{ type: "text", text: "y".repeat(500) }] }) as never;
  const history = [user("a"), call("1"), result("1"), user("b"), call("2"), result("2"), user("c")];
  expect(trimChatHistory(history, 10_000)).toHaveLength(7);
  expect(trimChatHistory(history, 1000).map(m => m.role)).toEqual(["user", "assistant", "toolResult", "user"]);
  expect(trimChatHistory(history, 1)).toEqual([history[6]]);
  expect(trimChatHistory([], 1)).toEqual([]);
});

import { summarizeChatUsage } from "../src/jobs/meeting-chat-feed";

test("chat usage sums only the latest message's requests and labels estimated cost", () => {
  const assistant = (input: number, output: number, cost?: { total: number; totalFromProvider?: boolean }) =>
    ({ role: "assistant", content: [], usage: { input, output, cacheRead: 5, cacheWrite: 0, totalTokens: input + output, cost } }) as never;
  const user = { role: "user", content: "q", timestamp: 0 } as never;
  const old = [user, assistant(1000, 100, { total: 1 }), user];
  expect(summarizeChatUsage(old)).toBeUndefined();
  const messages = [...old, assistant(200, 20, { total: 0.01 }), assistant(300, 30, { total: 0.02, totalFromProvider: true })];
  expect(summarizeChatUsage(messages)).toEqual({ requests: 2, inputTokens: 500, cachedInputTokens: 10, outputTokens: 50, costUsd: expect.closeTo(0.03, 6), costFromProvider: false });
  expect(summarizeChatUsage([user, assistant(10, 1)])).toMatchObject({ costUsd: null });
});
