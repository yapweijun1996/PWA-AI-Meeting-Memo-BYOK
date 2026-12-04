import { expect, test } from "@playwright/test";
import { createMeeting, segment } from "../../src/domain/model";
import { chooseStandardMemo } from "../browser/helpers/memo-pi";

/**
 * Live memo run on a long synthetic meeting (IMP-035).
 *  - Default is a DRY run: it builds the plan and prints it, and sends nothing (a dummy key is used).
 *  - LIVE_SPEND=1 with OPENAI_API_KEY sends the real requests, capped at LIVE_MAX_REQUESTS (default 12);
 *    requests above the cap are aborted before they leave the browser.
 *  - LIVE_SEGMENTS sets the transcript size (default 1500 passages of ~350 characters, about 530K characters, roughly 130K tokens).
 * The key is only typed into the app's settings field and is never logged.
 */
const spend = process.env.LIVE_SPEND === "1";
const key = process.env.OPENAI_API_KEY?.trim();
const cap = Number(process.env.LIVE_MAX_REQUESTS ?? 12);
const count = Number(process.env.LIVE_SEGMENTS ?? 1500);
const topics = ["budget", "hiring plan", "launch date", "vendor contract", "security review", "customer feedback", "roadmap", "support backlog"];
const people = ["Ana", "Ben", "Chen", "Dina"];
const line = (i: number) => {
  const topic = topics[i % topics.length], who = people[i % people.length];
  return `${who} said that for the ${topic}, item ${i} needs a decision by week ${(i % 12) + 1}; ${people[(i + 1) % 4]} will own the follow-up and report the cost, risk and next step to the group. `
    + `The group noted that the ${topic} depends on earlier work and asked for a short written update. `.repeat(2);
};

test("long meeting memo through the real pipeline", async ({ page }) => {
  test.skip(spend && !key, "Set OPENAI_API_KEY to spend.");
  const meeting = { ...createMeeting({ title: "Live smoke long meeting" }), synthetic: true,
    segments: Array.from({ length: count }, (_, i) => ({ ...segment(line(i)), start: i * 6, end: i * 6 + 5 })) };
  const base = "/PWA-AI-Meeting-Memo-BYOK/";
  await page.goto(base);
  page.once("dialog", dialog => dialog.accept());
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({ name: "live.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(meeting)) });
  await expect(page.getByRole("heading", { name: `${meeting.title} (restored)`, exact: true })).toBeVisible();
  const hash = new URL(page.url()).hash;
  await page.getByRole("link", { name: "Settings & API keys" }).click();
  await page.getByLabel("OpenAI API key", { exact: true }).fill(spend ? key! : "dry-run-not-a-real-key");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("button", { name: "Saved on this device" })).toBeVisible();

  let sent = 0, inputChars = 0;
  await page.route("https://api.openai.com/v1/responses", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    if (!spend || sent >= cap) return route.abort();
    sent++;
    inputChars += (route.request().postData() ?? "").length;
    return route.fallback();
  });

  // Print only response metadata (status, why it stopped, token usage, output size); never the content.
  page.on("response", async response => {
    if (response.request().method() !== "POST" || !response.url().endsWith("/v1/responses")) return;
    try {
      const body = await response.json();
      const text = JSON.stringify(body.output ?? []);
      console.log(`RESPONSE http=${response.status()} status=${body.status} incomplete=${JSON.stringify(body.incomplete_details ?? null)} usage=${JSON.stringify(body.usage ?? null)} outputChars=${text.length}`);
    } catch { console.log(`RESPONSE http=${response.status()} (unreadable body)`); }
  });
  await page.goto(base + hash);
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: "Generate meeting notes", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await chooseStandardMemo(dialog);
  console.log(`PLAN (${count} passages):\n${(await dialog.innerText()).replace(/\n{2,}/g, "\n").slice(0, 1800)}`);
  if (!spend) { expect(sent).toBe(0); return; }
  await dialog.getByRole("checkbox", { name: "I understand the selected data will be sent and may incur API charges.", exact: true }).check();
  await dialog.getByRole("button", { name: "Generate new notes", exact: true }).click();
  const progress = page.getByLabel("Long memo progress");
  await expect(page.getByText("Processing your request")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Processing your request")).toBeHidden({ timeout: 15 * 60_000 });
  await page.waitForTimeout(2000);
  console.log(`REQUESTS sent=${sent} (cap ${cap}) inputChars=${inputChars}`);
  console.log(`PROGRESS: ${(await progress.innerText().catch(() => "n/a")).slice(0, 400)}`);
  const alerts = await page.getByRole("alert").allInnerTexts();
  console.log(`ALERTS: ${JSON.stringify(alerts).slice(0, 1500)}`);
  const main = await page.locator("main").innerText();
  const history = main.indexOf("Processing history");
  console.log(`HISTORY: ${main.slice(history, history + 1500).replace(/\s+/g, " ")}`);
  console.log(`RESULT: ${(await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 900)}`);
});
