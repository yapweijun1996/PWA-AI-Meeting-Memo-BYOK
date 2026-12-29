import { expect, test, type Page } from "@playwright/test";
import { changeTopbarLanguage } from "./helpers/language";
import { readPiMeeting } from "./helpers/memo-pi";
import { GATEWAY, SIGNED_OUT } from "./helpers/pomelo";
import { wavFile } from "./helpers/synthetic-recording";

test.use({
  storageState: SIGNED_OUT,
  serviceWorkers: "block",
  launchOptions: async ({ browserName }, use) => {
    await use(browserName === "chromium" ? { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : {});
  },
});

const token = "pga_synthetic-visitor-token";
const sourceText = "Finance will review the inventory report.";
const memoText = "Finance will review inventory.";
const devicePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sample = { name: "sample.wav", mimeType: "audio/wav", buffer: wavFile(1) };

async function mockGateway(page: Page, { refuseSpeech = false } = {}) {
  let remaining = 100;
  let device: string | undefined;
  const requests: string[] = [];
  await page.context().route("https://**/*", route => route.abort());
  await page.context().route(`${GATEWAY}/**`, async route => {
    const request = route.request();
    const method = request.method();
    const path = request.url().slice(GATEWAY.length);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization,content-type,x-pomelo-app",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Expose-Headers": "X-Pomelo-Anon-Remaining",
    };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    requests.push(`${method} ${path}`);
    const respond = (json: object, status = 200) => route.fulfill({
      status, json, headers: { ...cors, "X-Pomelo-Anon-Remaining": String(remaining) },
    });
    if (path === "/anon/session" && method === "POST") {
      expect(request.headers().authorization).toBeUndefined();
      const body = request.postDataJSON();
      expect(body).toEqual({ app: "meeting-memo", device: expect.stringMatching(devicePattern) });
      device ??= body.device;
      expect(body.device).toBe(device);
      return respond({ token, expires_at: new Date(Date.now() + 60_000).toISOString(), allowance_points: 100, remaining_points: remaining });
    }
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    if (path === "/anon/session" && method === "GET")
      return respond({ allowance_points: 100, remaining_points: remaining });
    expect(method).toBe("POST");
    expect(request.headers()["x-pomelo-app"]).toBe("meeting-memo");
    if (path === "/audio/transcriptions") {
      const audio = request.postData();
      expect(audio).toMatch(/name="file"; filename="[^"\n]+\.(wav|webm)"/);
      expect(audio).toContain("elevenlabs/scribe-v2");
      expect(audio).toContain('name="timestamp_granularities[]"');
      if (refuseSpeech || remaining === 0)
        return respond({ error: { code: "anon_credit_exhausted", type: "insufficient_quota", message: "Insufficient free credit." } }, 402);
      remaining -= 28;
      return respond({ text: sourceText, usage: { type: "duration", seconds: 1 } });
    }
    expect(path).toBe("/responses");
    const body = request.postDataJSON();
    expect(body).toMatchObject({ model: "gpt-6-luna", store: false, text: { format: { type: "json_schema" } } });
    for (const field of ["max_tokens", "max_output_tokens", "max_completion_tokens"]) expect(body).not.toHaveProperty(field);
    const input = JSON.parse(body.input);
    expect(input.segments[0].text).toBe(sourceText);
    remaining -= 41;
    return respond({ status: "completed", output: [{ type: "message", content: [{
      type: "output_text", text: JSON.stringify({ items: [{
        type: "summary", text: memoText, owner_speaker_id: null, due_date: null, due_original: null,
        source_segment_ids: [input.segments[0].id], field_values: [], fact_status: "pending",
      }] }),
    }] }] });
  });
  return { requests, exhaust: () => { remaining = 0; } };
}

function balance(page: Page, points: number) {
  return expect(page.locator(`.topbar [data-tooltip^="Free AI points left ${points}"]`)).toBeVisible();
}

async function upload(page: Page, title: string) {
  await page.getByRole("button", { name: "New meeting", exact: true }).last().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("100 free AI points cover only a short recording");
  await dialog.getByLabel("Meeting title").fill(title);
  await dialog.getByLabel("Audio recording", { exact: true }).setInputFiles(sample);
  await dialog.getByRole("button", { name: "Create meeting", exact: true }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

async function openSpeech(page: Page) {
  await page.getByRole("button", { name: "Transcribe", exact: true }).click();
  return page.getByRole("dialog", { name: "Transcribe this recording?" });
}

test("a visitor uploads a sample, gets a transcript and memo, and retains the balance on reload", async ({ page }) => {
  const { requests } = await mockGateway(page);
  await page.goto("./");
  await balance(page, 100);
  await upload(page, "Visitor sample");
  const speech = await openSpeech(page);
  expect(requests).toEqual([]);
  await speech.getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByText(sourceText, { exact: true })).toBeVisible();
  await balance(page, 72);

  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: "Generate meeting notes", exact: true }).click();
  const memo = page.getByRole("dialog");
  const generate = memo.getByRole("button", { name: "Generate new notes", exact: true });
  await expect(generate).toBeDisabled();
  await memo.getByRole("checkbox", { name: /meeting details will be sent.*free points/ }).check();
  await generate.click();
  const summary = page.locator(".memo-reading-text").filter({ hasText: memoText });
  await expect(summary).toBeVisible();
  await balance(page, 31);
  const saved = await readPiMeeting(page);
  expect(saved.memos[0].items[0].sources).toEqual([{ id: saved.segments[0].id, revision: saved.segments[0].revision }]);
  expect(JSON.stringify(saved)).not.toContain(token);
  expect(requests.filter(request => request.startsWith("POST"))).toEqual([
    "POST /anon/session", "POST /audio/transcriptions", "POST /responses",
  ]);
  const read = page.waitForResponse(response => response.url() === `${GATEWAY}/anon/session` && response.request().method() === "GET");
  await page.reload();
  await read;
  await balance(page, 31);
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await expect(summary).toBeVisible();
});

test("refused and exhausted free credit preserves the original audio and asks visitors to sign in", async ({ page }) => {
  const gateway = await mockGateway(page, { refuseSpeech: true });
  await page.goto("./");
  await upload(page, "Retained visitor recording");
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "aren't enough free AI points" })).toContainText("Sign in with Pomelo");
  await balance(page, 100);
  gateway.exhaust();
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "free AI points are used up" })).toContainText("Sign in with Pomelo");
  await balance(page, 0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Retained visitor recording", exact: true })).toBeVisible();
  const size = await page.evaluate(async () => {
    const meetingId = location.hash.split("/")[2];
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("meeting-memo-byok-v1");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise<number>((resolve, reject) => {
        const read = db.transaction("audio").objectStore("audio").get(meetingId);
        read.onsuccess = () => resolve(read.result instanceof Blob ? read.result.size : read.result?.bytes?.byteLength);
        read.onerror = () => reject(read.error);
      });
    } finally { db.close(); }
  });
  expect(size).toBe(sample.buffer.byteLength);
  const speech = await openSpeech(page);
  await expect(speech).toContainText("Your free AI points are used up");
  await expect(speech.getByRole("button", { name: "Confirm and send", exact: true })).toBeDisabled();
  expect(gateway.requests.filter(request => request.startsWith("POST"))).toEqual([
    "POST /anon/session", "POST /audio/transcriptions", "POST /audio/transcriptions",
  ]);
});

test("the upload warning follows the chosen interface language", async ({ page }) => {
  await mockGateway(page);
  await page.goto("./");
  await changeTopbarLanguage(page, "zh-CN");
  await page.getByRole("button", { name: "新建会议", exact: true }).last().click();
  await expect(page.getByRole("dialog")).toContainText("100 点免费 AI 积分仅够处理短录音及其纪要");
  await page.keyboard.press("Escape");
  await changeTopbarLanguage(page, "ms");
  await page.getByRole("button", { name: "Mesyuarat baharu", exact: true }).last().click();
  await expect(page.getByRole("dialog")).toContainText("100 mata AI percuma anda hanya mencukupi untuk rakaman pendek");
});

test.describe("visitor recording", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Uses Chromium's synthetic microphone.");

  test("saves microphone audio before the visitor confirms transcription", async ({ page }) => {
    const { requests } = await mockGateway(page);
    await page.goto("./?preview=multidevice");
    await page.getByRole("button", { name: "Record meeting", exact: true }).last().click();
    const recorder = page.getByRole("dialog", { name: "Record a meeting" });
    await expect(recorder.getByRole("checkbox", { name: /Invite other phones/ })).toBeDisabled();
    await expect(recorder).toContainText("100 free AI points cover only a short recording");
    await recorder.getByLabel("Meeting title").fill("Visitor microphone");
    await recorder.getByRole("checkbox", { name: /Everyone in this meeting knows/ }).check();
    await recorder.getByRole("button", { name: "Start recording" }).click();
    await expect(recorder.locator(".recorder-facts")).toContainText(/(?:[2-9]|\d{2,}) KB/);
    await recorder.getByRole("button", { name: "Stop and save" }).click();
    const confirmation = page.getByRole("dialog", { name: "Transcribe this recording?" });
    await expect(confirmation).toBeVisible();
    expect(requests).toEqual([]);
    await confirmation.getByRole("button", { name: "Confirm and send", exact: true }).click();
    await expect(page.getByText(sourceText, { exact: true })).toBeVisible();
    await balance(page, 72);
  });
});
