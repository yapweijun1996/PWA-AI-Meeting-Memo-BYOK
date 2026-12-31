import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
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

// A stereo tone and an audio-only fragmented AAC/MP4 recording.
const mp3 = readFileSync(new URL("../fixtures/visitor-tone.synthetic.mp3", import.meta.url));
const aac = readFileSync(new URL("../fixtures/fragmented-aac.synthetic.m4a", import.meta.url));
const audioLimit = 4 * 1024 * 1024;

async function mockGateway(page: Page, { refuseSpeech = false, failSpeechAt = 0, speechTexts = [sourceText] } = {}) {
  let remaining = 100;
  let device: string | undefined;
  const requests: string[] = [];
  const speechFiles: { size: number; sampleRate: number; channels: number; hasSignal: boolean }[] = [];
  // Playwright's network interception omits file-backed multipart data on some engines.
  // Materialize the browser's own multipart bytes so the mock can validate the attachment.
  await page.addInitScript((speechUrl) => {
    const send = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (input !== speechUrl || !(init?.body instanceof FormData)) return send(input, init);
      const request = new Request(input, init);
      return send(input, { ...init, headers: request.headers, body: await request.arrayBuffer() });
    };
  }, `${GATEWAY}/audio/transcriptions`);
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
      const form = await new Response(new Uint8Array(request.postDataBuffer()!), {
        headers: { "Content-Type": request.headers()["content-type"] },
      }).formData();
      expect(form.get("model")).toBe("elevenlabs/scribe-v2");
      expect(form.get("timestamp_granularities[]")).toBe("word");
      const file = form.get("file");
      if (!(file instanceof File)) throw new Error("Missing audio attachment");
      if (file.size > audioLimit)
        return respond({ error: { code: "file_too_large" } }, 413);
      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.length <= 44 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 16) !== "WAVEfmt ")
        return respond({ error: { code: "invalid_request" } }, 400);
      expect(file.name).toMatch(/\.wav$/);
      expect(file.type).toBe("audio/wav");
      const channels = bytes.readUInt16LE(22);
      const sampleRate = bytes.readUInt32LE(24);
      expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
      expect(bytes.readUInt32LE(16)).toBe(16);
      expect(bytes.readUInt16LE(20)).toBe(1);
      expect(bytes.readUInt32LE(28)).toBe(sampleRate * channels * 2);
      expect(bytes.readUInt16LE(32)).toBe(channels * 2);
      expect(bytes.readUInt16LE(34)).toBe(16);
      expect(bytes.toString("ascii", 36, 40)).toBe("data");
      expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44);
      expect((bytes.length - 44) % (channels * 2)).toBe(0);
      speechFiles.push({ size: file.size, sampleRate, channels, hasSignal: bytes.subarray(44).some(byte => byte !== 0) });
      if (speechFiles.length === failSpeechAt)
        return respond({ error: { code: "upstream_unreachable" } }, 502);
      if (refuseSpeech || remaining === 0)
        return respond({ error: { code: "anon_credit_exhausted", type: "insufficient_quota", message: "Insufficient free credit." } }, 402);
      remaining -= 28;
      const seconds = Math.ceil((file.size - 44) / (sampleRate * channels * 2));
      return respond({ text: speechTexts[speechFiles.length - 1] ?? sourceText, usage: { type: "duration", seconds } });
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
  return { requests, speechFiles, exhaust: () => { remaining = 0; } };
}

function balance(page: Page, points: number) {
  return expect(page.locator(`.topbar [data-tooltip^="Free AI points left ${points}"]`)).toBeVisible();
}

async function upload(page: Page, title: string, audio = sample) {
  await page.getByRole("button", { name: "New meeting", exact: true }).last().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("100 free AI points cover only a short recording");
  await dialog.getByLabel("Meeting title").fill(title);
  await dialog.getByLabel("Audio recording", { exact: true }).setInputFiles(audio);
  await dialog.getByRole("button", { name: "Create meeting", exact: true }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
}

async function openSpeech(page: Page) {
  await page.getByRole("button", { name: "Transcribe", exact: true }).click();
  return page.getByRole("dialog", { name: "Transcribe this recording?" });
}

async function generateVisitorMemo(page: Page) {
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: "Generate meeting notes", exact: true }).click();
  const memo = page.getByRole("dialog");
  const generate = memo.getByRole("button", { name: "Generate new notes", exact: true });
  await expect(generate).toBeDisabled();
  await memo.getByRole("checkbox", { name: /meeting details will be sent.*free points/ }).check();
  await generate.click();
  const summary = page.locator(".memo-reading-text").filter({ hasText: memoText });
  await expect(summary).toBeVisible();
  return summary;
}

test("a visitor uploads a sample, gets a transcript and memo, and retains the balance on reload", async ({ page }) => {
  const { requests, speechFiles } = await mockGateway(page);
  await page.goto("./");
  await balance(page, 100);
  await upload(page, "Visitor sample");
  const speech = await openSpeech(page);
  expect(requests).toEqual([]);
  await speech.getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByText(sourceText, { exact: true })).toBeVisible();
  expect(speechFiles).toEqual([{ size: 32044, sampleRate: 16000, channels: 1, hasSignal: false }]);
  await balance(page, 72);

  const summary = await generateVisitorMemo(page);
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

test("the visitor title and points fit and memo content scrolls clear of the player", async ({ page }) => {
  await mockGateway(page);
  await page.goto("./");
  await upload(page, "Inventory review");
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByText(sourceText, { exact: true })).toBeVisible();
  const summary = await generateVisitorMemo(page);
  const header = page.locator(".topbar");
  const title = header.locator(".breadcrumb strong");
  const credit = header.locator('[data-tooltip^="Free AI points left 31"]');
  const points = credit.getByText(/^31(?: free pts)?$/);
  const player = page.locator(".audio-player");
  const chat = page.getByRole("button", { name: /Ask the meeting/ });
  const memoPanel = page.locator(".memo-review-panel");

  for (const width of [360, 390, 1280]) {
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(title).toHaveText("Inventory review");
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(points).toBeInViewport({ ratio: 1 });
      expect(await title.evaluate(element => {
        const box = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        return text.left >= box.left - 1 && text.right <= box.right + 1;
      })).toBe(true);
      await expect(credit).toBeInViewport({ ratio: 1 });
      const titleBox = (await title.boundingBox())!;
      const creditBox = (await credit.boundingBox())!;
      expect(titleBox.x + titleBox.width <= creditBox.x || titleBox.y + titleBox.height <= creditBox.y).toBe(true);

      for (const mode of ["Expand", "Minimize"]) {
        const toggle = player.getByRole("button", { name: mode, exact: true });
        await expect(toggle).toBeVisible();
        await expect(player).toBeInViewport({ ratio: 1 });
        for (const target of [chat, summary]) {
          await target.evaluate(element => element.scrollIntoView({ block: "end" }));
          await expect(target).toBeInViewport({ ratio: 1 });
          const targetBox = (await target.boundingBox())!;
          expect(targetBox.y + targetBox.height).toBeLessThanOrEqual((await player.boundingBox())!.y);
        }
        await page.evaluate(() => window.scrollTo(0, document.scrollingElement!.scrollHeight));
        const panelBox = (await memoPanel.boundingBox())!;
        expect(panelBox.y + panelBox.height).toBeLessThanOrEqual((await player.boundingBox())!.y);
        await toggle.click();
      }
    });
  }
});

for (const audio of [
  { name: "visitor.mp3", mimeType: "audio/mpeg", buffer: mp3 },
  { name: "visitor.m4a", mimeType: "audio/mp4", buffer: aac },
  { name: "visitor.mp4", mimeType: "video/mp4", buffer: aac },
]) {
  test(`a visitor uploads ${audio.name} and the gateway receives mono PCM WAV`, async ({ page }) => {
    const { speechFiles } = await mockGateway(page);
    await page.goto("./");
    await upload(page, "Visitor audio conversion", audio);
    await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
    await expect(page.getByText(sourceText, { exact: true })).toBeVisible();
    expect(speechFiles).toEqual([{ size: expect.any(Number), sampleRate: 16000, channels: 1, hasSignal: true }]);
    expect(await savedAudioHash(page)).toBe(createHash("sha256").update(audio.buffer).digest("hex"));
  });
}

test("a visitor WAV is split at the file limit without losing samples or transcript order", async ({ page }) => {
  const speechTexts = ["The first audio part.", "", "The final audio part."];
  const { speechFiles } = await mockGateway(page, { speechTexts });
  await page.goto("./");
  const audio = { ...sample, buffer: wavFile(264) };
  await upload(page, "Visitor multipart recording", audio);
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByText(speechTexts[2], { exact: true })).toBeVisible();
  expect(speechFiles.map(file => file.size)).toEqual([audioLimit, audioLimit, 264 * 32000 - 2 * (audioLimit - 44) + 44]);
  expect(speechFiles.every(file => file.sampleRate === 16000 && file.channels === 1)).toBe(true);
  const saved = await readPiMeeting(page);
  expect(saved.segments.map(segment => segment.text)).toEqual([speechTexts[0], speechTexts[2]]);
  expect(saved.audio?.duration).toBe(264);
  expect(saved.jobs.at(-1)?.usage?.seconds).toBe(266);
  expect(await savedAudioHash(page)).toBe(createHash("sha256").update(audio.buffer).digest("hex"));
});

test("an uncertain WAV part stops the visitor upload without any automatic resubmission", async ({ page }) => {
  const { requests } = await mockGateway(page, { failSpeechAt: 2 });
  await page.goto("./");
  await upload(page, "Visitor interrupted upload", { ...sample, buffer: wavFile(264) });
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "did not return a confirmed result" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Visitor interrupted upload", exact: true })).toBeVisible();
  expect(requests.filter(request => request.startsWith("POST"))).toEqual([
    "POST /anon/session", "POST /audio/transcriptions", "POST /audio/transcriptions",
  ]);
  const saved = await readPiMeeting(page);
  expect(saved.segments).toEqual([]);
  expect(saved.jobs.at(-1)).toMatchObject({ state: "outcome_unknown", usage: { seconds: 132 } });
});

test("an undecodable visitor file is explained and kept locally without contacting the gateway", async ({ page }) => {
  const { requests } = await mockGateway(page);
  await page.goto("./");
  const audio = { name: "broken.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("not audio") };
  await upload(page, "Visitor unreadable recording", audio);
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This browser can't read this audio file" })).toBeVisible();
  expect(requests).toEqual([]);
  expect(await savedAudioHash(page)).toBe(createHash("sha256").update(audio.buffer).digest("hex"));
});

test("refused and exhausted free credit preserves the original audio and asks visitors to sign in", async ({ page }) => {
  const gateway = await mockGateway(page, { refuseSpeech: true });
  await page.context().route("https://chat.pomelostem.com/chat-config", route => route.fulfill({
    status: 404, headers: { "Access-Control-Allow-Origin": "*" },
  }));
  await page.goto("./");
  await upload(page, "Retained visitor recording");
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  const insufficient = page.getByRole("alert").filter({ hasText: "aren't enough free trial AI points for this request" });
  await expect(insufficient).toContainText("Email sign-up isn't open yet. If you already have a Pomelo account, you can sign in to continue.");
  await balance(page, 100);
  gateway.exhaust();
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  const exhausted = page.getByRole("alert").filter({ hasText: "free trial AI points are used up" });
  await expect(exhausted).toContainText("Email sign-up isn't open yet. If you already have a Pomelo account, you can sign in to continue.");
  await balance(page, 0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Retained visitor recording", exact: true })).toBeVisible();
  expect(await savedAudioHash(page)).toBe(createHash("sha256").update(sample.buffer).digest("hex"));
  const speech = await openSpeech(page);
  await expect(speech).toContainText("Your free trial AI points are used up");
  await expect(speech.getByRole("button", { name: "Sign in with Pomelo", exact: true })).toBeVisible();
  await expect(speech.getByRole("button", { name: "Confirm and send", exact: true })).toBeDisabled();
  expect(gateway.requests.filter(request => request.startsWith("POST"))).toEqual([
    "POST /anon/session", "POST /audio/transcriptions", "POST /audio/transcriptions",
  ]);
});

test("open email registration is offered for insufficient and exhausted visitor credit", async ({ page }) => {
  const gateway = await mockGateway(page, { refuseSpeech: true });
  let configRequests = 0;
  await page.context().route("https://chat.pomelostem.com/chat-config", route => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    expect(request.headers().authorization).toBeUndefined();
    expect(request.headers().cookie).toBeUndefined();
    configRequests++;
    return route.fulfill({ status: 200, json: { signup: true }, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await page.goto("./");
  await upload(page, "Visitor signup");
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  const insufficient = page.getByRole("alert").filter({ hasText: "aren't enough free trial AI points" });
  const link = insufficient.getByRole("link", { name: "Register a Pomelo account by email" });
  await expect(link).toHaveAttribute("href", "https://chat.pomelostem.com/chat-signup");
  await expect(insufficient).toContainText("usable in all Pomelo apps");
  await expect(insufficient).toContainText("Eligible new accounts get 500 AI credits after verification, subject to daily and monthly limits");
  await expect(insufficient).toContainText("sign in here using the sign-in button");
  gateway.exhaust();
  await (await openSpeech(page)).getByRole("button", { name: "Confirm and send", exact: true }).click();
  const exhausted = page.getByRole("alert").filter({ hasText: "free trial AI points are used up" });
  await expect(exhausted.getByRole("link", { name: "Register a Pomelo account by email" })).toBeVisible();
  await changeTopbarLanguage(page, "zh-CN");
  const chinese = page.getByRole("alert").filter({ hasText: "免费试用 AI 积分已用完" });
  await expect(chinese.getByRole("link", { name: "通过邮箱注册 Pomelo 账号" })).toBeVisible();
  await expect(chinese).toContainText("符合条件的新账号验证后可获得 500 AI 积分");
  await changeTopbarLanguage(page, "ms");
  const malay = page.getByRole("alert").filter({ hasText: "Mata AI percubaan percuma anda telah habis" });
  await expect(malay.getByRole("link", { name: "Daftar akaun Pomelo melalui e-mel" })).toBeVisible();
  await expect(malay).toContainText("500 kredit AI selepas pengesahan");
  await changeTopbarLanguage(page, "en");
  await page.reload();
  const speech = await openSpeech(page);
  await expect(speech.getByRole("link", { name: "Register a Pomelo account by email" })).toBeVisible();
  await expect(speech.getByRole("button", { name: "Sign in with Pomelo", exact: true })).toBeVisible();
  expect(configRequests).toBeGreaterThan(0);
});

function savedAudioHash(page: Page) {
  return page.evaluate(async () => {
    const meetingId = location.hash.split("/")[2];
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("meeting-memo-byok-v1");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        const read = db.transaction("audio").objectStore("audio").get(meetingId);
        read.onsuccess = () => {
          const audio = read.result;
          if (audio instanceof Blob) void audio.arrayBuffer().then(resolve, reject);
          else if (audio?.bytes instanceof ArrayBuffer) resolve(audio.bytes);
          else reject(new Error("Saved audio is missing"));
        };
        read.onerror = () => reject(read.error);
      });
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    } finally { db.close(); }
  });
}

test("the upload limit and visitor allowance occupy separate lines", async ({ page }) => {
  await mockGateway(page);
  await page.goto("./");
  await page.getByRole("button", { name: "Create your first meeting" }).click();
  const zone = page.locator(".upload-zone");
  const allowance = zone.getByText(/100 free AI points/);
  for (const [width, height] of [[390, 844], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    for (const file of [null, sample]) {
      await zone.locator("input").setInputFiles(file ?? []);
      const hint = zone.getByText(file ? /MB · stays on this device until you confirm/ : /4 GiB/);
      await expect(hint).toBeVisible();
      await expect(allowance).toBeVisible();
      const box = (await hint.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await allowance.boundingBox())!.y);
    }
  }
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
