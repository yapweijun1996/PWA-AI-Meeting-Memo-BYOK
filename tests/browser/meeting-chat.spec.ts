import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { sampleMeeting } from "../../src/domain/model";

test.use({ serviceWorkers: "block" });
const key = "sk-synthetic-browser-chat-key";
const frame = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const sse = (output: Record<string, unknown>[], deltas: string[] = [], thinking = "") => frame("response.created", { response: { id: "r", status: "in_progress" } }) +
  (thinking ? frame("response.output_item.added", { output_index: 0, item: { type: "reasoning", id: "rs", summary: [] } }) +
    frame("response.reasoning_summary_part.added", { output_index: 0, item_id: "rs", summary_index: 0, part: { type: "summary_text", text: "" } }) +
    frame("response.reasoning_summary_text.delta", { output_index: 0, item_id: "rs", summary_index: 0, delta: thinking }) +
    frame("response.reasoning_summary_text.done", { output_index: 0, item_id: "rs", summary_index: 0, text: thinking }) +
    frame("response.output_item.done", { output_index: 0, item: { type: "reasoning", id: "rs", summary: [{ type: "summary_text", text: thinking }] } }) : "") +
  output.map((item, index) => { const at = index + (thinking ? 1 : 0); return frame("response.output_item.added", { output_index: at, item: { ...item, status: "in_progress", ...(item.type === "message" ? { content: [] } : {}) } }) +
    (item.type === "message" ? frame("response.content_part.added", { output_index: at, content_index: 0, item_id: item.id, part: { type: "output_text", text: "", annotations: [] } }) +
      deltas.map(delta => frame("response.output_text.delta", { output_index: at, content_index: 0, item_id: item.id, delta })).join("") +
      frame("response.output_text.done", { output_index: at, content_index: 0, item_id: item.id, text: deltas.join("") }) : "") +
    frame("response.output_item.done", { output_index: at, item }); }).join("") +
  frame("response.completed", { response: { id: "r", status: "completed", output: output, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } });

test("meeting chat streams reasoning, a lookup and a cited answer", async ({ page }) => {
  const meeting = sampleMeeting();
  const first = meeting.segments[0];
  let calls = 0;
  await page.route("https://api.openai.com/v1/responses", route => {
    calls += 1;
    const body = calls === 1
      ? sse([{ type: "function_call", id: "fc1", call_id: "c1", name: "read_transcript_range", arguments: JSON.stringify({ startIndex: 0, count: 1 }), status: "completed" }], [], "Checking the opening passage.")
      : sse([{ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "The opening says this. [S0]", annotations: [] }] }], ["The opening ", "says this. [S0]"]);
    return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" }, body });
  });
  await page.goto("/PWA-AI-Meeting-Memo-BYOK/");
  await expect(page.getByRole("heading", { name: /Your meetings/ })).toBeVisible();
  await page.evaluate(async value => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("meeting-memo-byok-v1");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { const db = request.result; const tx = db.transaction("meetings", "readwrite"); tx.objectStore("meetings").put(value); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
  }), meeting);
  await page.getByRole("link", { name: "Settings & API keys" }).click();
  await page.getByLabel("OpenAI API key", { exact: true }).fill(key);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("button", { name: "Saved on this device" })).toBeVisible();
  await page.goto(`/PWA-AI-Meeting-Memo-BYOK/#/meetings/${meeting.id}`);
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: /Ask the meeting/ }).click();
  await page.getByRole("checkbox", { name: /Transcript passages Pi reads/ }).check();
  await page.getByLabel("Message to Pi").fill("What does the opening say?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const log = page.getByRole("log");
  await expect(log.getByText("Reading passages")).toBeVisible();
  await expect(log.getByText("1 passages read")).toBeVisible();
  await expect(log.locator(".chat-reasoning").first()).toBeVisible();
  await expect(log.getByText(/The opening says this\./)).toBeVisible();
  const cite = log.locator(".chat-cite");
  await expect(log.locator(".chat-usage")).toContainText(/This message: 2 requests · input 20 · output 10/);
  // The same usage is written into the meeting record so it survives reload and appears in backups.
  await expect.poll(() => page.evaluate(async id => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open("meeting-memo-byok-v1");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction("meetings").objectStore("meetings").get(id);
      get.onsuccess = () => { db.close(); resolve((get.result?.chatUsage ?? []).length); };
      get.onerror = () => reject(get.error);
    };
  }), meeting.id)).toBe(1);
  await expect(cite).toHaveCount(1);
  await page.screenshot({ path: process.env.CHAT_SHOT_DESKTOP ?? "test-results/chat-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: process.env.CHAT_SHOT_MOBILE ?? "test-results/chat-mobile.png" });
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).include(".meeting-chat").analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await cite.click();
  await expect(page.getByRole("dialog").locator(".evidence-text")).toHaveText(first.text);
  expect(calls).toBe(2);
});

test("a chat message counts as a running request until it finishes or is stopped", async ({ page }) => {
  const meeting = sampleMeeting();
  let release: () => void = () => undefined;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("https://api.openai.com/v1/responses", async route => {
    await held;
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body: sse([{ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Done.", annotations: [] }] }], ["Done."]) });
  });
  await page.goto("/PWA-AI-Meeting-Memo-BYOK/");
  await expect(page.getByRole("heading", { name: /Your meetings/ })).toBeVisible();
  await page.evaluate(async value => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("meeting-memo-byok-v1");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { const db = request.result; const tx = db.transaction("meetings", "readwrite"); tx.objectStore("meetings").put(value); tx.oncomplete = () => { db.close(); resolve(); }; };
  }), meeting);
  await page.getByRole("link", { name: "Settings & API keys" }).click();
  await page.getByLabel("OpenAI API key", { exact: true }).fill(key);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("button", { name: "Saved on this device" })).toBeVisible();
  await page.goto(`/PWA-AI-Meeting-Memo-BYOK/#/meetings/${meeting.id}`);
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: /Ask the meeting/ }).click();
  await page.getByRole("checkbox", { name: /Transcript passages Pi reads/ }).check();
  await page.evaluate(() => { (window as unknown as { processingEvents: number }).processingEvents = 0; window.addEventListener("memo-processing-changed", () => { (window as unknown as { processingEvents: number }).processingEvents += 1; }); });
  await page.getByLabel("Message to Pi").fill("Anything?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  // The shared runner announced a running request, so memo jobs and navigation guards see it.
  expect(await page.evaluate(() => (window as unknown as { processingEvents: number }).processingEvents)).toBeGreaterThan(0);
  release();
  await expect(page.getByRole("log").getByText("Done.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { processingEvents: number }).processingEvents)).toBeGreaterThan(1);
});
