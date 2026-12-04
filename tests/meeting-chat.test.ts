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

import { chatHistoryBudgetBytes, compactChatHistory } from "../src/jobs/chat-compaction";
import { recordChatUsage } from "../src/jobs/meeting-chat";

const turnUser = (text: string) => ({ role: "user", content: text, timestamp: 0 }) as never;
const turnCall = (id: string) => ({ role: "assistant", content: [{ type: "toolCall", id, name: "x", arguments: {} }] }) as never;
const turnResult = (id: string) => ({ role: "toolResult", toolCallId: id, content: [{ type: "text", text: "y".repeat(500) }] }) as never;
const turnAnswer = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] }) as never;

test("compaction keeps whole recent turns, summarizes older ones locally and never drops the latest turn", () => {
  const history = [turnUser("a?"), turnCall("1"), turnResult("1"), turnAnswer("A answer"), turnUser("b?"), turnCall("2"), turnResult("2"), turnAnswer("B answer"), turnUser("c?")];
  expect(compactChatHistory(history, 1_000_000)).toEqual({ messages: history, compactedTurns: 0 });
  const some = compactChatHistory(history, 900);
  expect(some.compactedTurns).toBe(1);
  expect(some.messages.map(m => m.role)).toEqual(["user", "user", "assistant", "toolResult", "assistant", "user"]);
  expect(JSON.stringify(some.messages[0])).toContain("Asked: a? | Answered: A answer");
  const most = compactChatHistory(history, 1);
  expect(most.compactedTurns).toBe(2);
  expect(most.messages).toHaveLength(2);
  expect(most.messages[1]).toBe(history[8]);
  expect(JSON.stringify(most.messages[0])).toMatch(/a\?.*A answer[\s\S]*b\?.*B answer/);
  expect(compactChatHistory([], 1).messages).toEqual([]);
});

test("a second compaction carries the earlier digest forward instead of losing it", () => {
  const first = compactChatHistory([turnUser("a?"), turnAnswer("A"), turnUser("b?"), turnAnswer("B"), turnUser("c?")], 1);
  const again = compactChatHistory([...first.messages.slice(0, -1), turnUser("c?"), turnAnswer("C"), turnUser("d?")], 1);
  const digest = JSON.stringify(again.messages[0]);
  expect(digest).toContain("Asked: a?");
  expect(digest).toContain("Asked: c?");
});

test("the history budget is the 75% request ceiling minus the system prompt and a turn reserve", () => {
  const budget = chatHistoryBudgetBytes({ profile: "openai-luna-v1" }, 20_000);
  expect(budget).toBeGreaterThan(300_000);
  expect(chatHistoryBudgetBytes({ profile: "openai-luna-v1" }, 1e12)).toBe(64 * 1024);
  // The default stays under 90% of the 272K price tier; the window mode allows the larger 75% ceiling.
  const tier = chatHistoryBudgetBytes({ profile: "openai-luna-v1" }, 20_000);
  const window = chatHistoryBudgetBytes({ profile: "openai-luna-v1" }, 20_000, "window");
  expect(tier + 20_000 + 256 * 1024).toBe(Math.floor(272_000 * 0.9 * 2.5));
  expect(window).toBeGreaterThan(tier * 2);
});

test("chat usage is appended to the stored meeting and capped at 200 records", async () => {
  const meeting = { ...sampleMeeting(), id: crypto.randomUUID() };
  await saveMeeting(meeting);
  const usage = { requests: 2, inputTokens: 500, cachedInputTokens: 10, outputTokens: 50, costUsd: 0.03, costFromProvider: false };
  const saved = await recordChatUsage(meeting.id, usage, "openai", "gpt-6-luna");
  expect(saved?.chatUsage).toHaveLength(1);
  expect(saved?.chatUsage?.[0]).toMatchObject({ provider: "openai", model: "gpt-6-luna", requests: 2, costUsd: 0.03, costFromProvider: false });
  let last = saved!;
  for (let i = 0; i < 205; i++) last = (await recordChatUsage(meeting.id, usage, "openai", "gpt-6-luna"))!;
  expect(last.chatUsage).toHaveLength(200);
  expect((await getMeeting(meeting.id))?.chatUsage).toHaveLength(200);
  expect(await recordChatUsage(crypto.randomUUID(), usage, "openai", "gpt-6-luna")).toBeUndefined();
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

import { validateMeeting } from "../src/domain/model";

test("chat usage needs meeting schema version 2 and survives validation", () => {
  const meeting = sampleMeeting();
  const record = { id: crypto.randomUUID(), at: new Date().toISOString(), provider: "openai" as const, model: "gpt-6-luna", requests: 1, inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, costUsd: null, costFromProvider: false };
  expect(validateMeeting({ ...meeting, schemaVersion: 2, chatUsage: [record] }).chatUsage).toHaveLength(1);
  expect(() => validateMeeting({ ...meeting, schemaVersion: 1, chatUsage: [record] })).toThrow(/schema version 2/);
});
