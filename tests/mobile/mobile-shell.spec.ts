import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { sampleMeeting } from "../../src/domain/model";

// Phone-width acceptance for the installed-app shell. The desktop suite in tests/browser assumes the
// persistent sidebar; these cases use the navigation drawer, the empty-state call to action and touch layout.
test.use({ serviceWorkers: "block" });
const base = "/PWA-AI-Meeting-Memo-BYOK/";

async function seed(page: Page) {
  const meeting = sampleMeeting();
  await page.goto(base);
  await expect(page.getByRole("heading", { name: /Your meetings/ }).first()).toBeVisible();
  await page.evaluate(async value => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("meeting-memo-byok-v1");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("meetings", "readwrite");
      tx.objectStore("meetings").put(value);
      tx.oncomplete = () => { db.close(); resolve(); };
    };
  }), meeting);
  return meeting;
}

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

test("empty library fits the phone and offers one clear first action", async ({ page }) => {
  await page.goto(base);
  await expect(page.getByRole("button", { name: "Create your first meeting" })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  const box = await page.getByRole("button", { name: "Create your first meeting" }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(40);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
});

test("the navigation drawer opens, reaches Settings and closes with Escape", async ({ page }) => {
  await page.goto(base);
  const open = page.getByRole("button", { name: "Open navigation" });
  await open.click();
  const settings = page.getByRole("link", { name: "Settings & API keys" });
  await expect(settings).toBeVisible();
  await settings.click();
  await expect(page.getByLabel("OpenAI API key", { exact: true })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await open.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Settings & API keys" })).toBeHidden();
});

test("creating a meeting from a transcript works inside the phone viewport", async ({ page }) => {
  await page.goto(base);
  await page.getByRole("button", { name: "Create your first meeting" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
  await dialog.getByLabel("Meeting title").fill("Phone meeting");
  await dialog.getByText("Start from a transcript instead").click();
  expect(await noHorizontalScroll(page)).toBe(true);
});

test("a saved meeting opens its notes without horizontal scroll and keeps controls reachable", async ({ page }) => {
  const meeting = await seed(page);
  await page.goto(`${base}#/meetings/${meeting.id}`);
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  expect(await noHorizontalScroll(page)).toBe(true);
  const tabs = await page.getByRole("tab").all();
  for (const tab of tabs) {
    const box = await tab.boundingBox();
    if (box) expect(box.height).toBeGreaterThanOrEqual(32);
  }
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
});

test("the Ask the meeting panel fits the phone and stays operable", async ({ page }) => {
  const meeting = await seed(page);
  await page.goto(`${base}#/meetings/${meeting.id}`);
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  await page.getByRole("button", { name: /Ask the meeting/ }).click();
  await expect(page.getByLabel("Message to Pi")).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  const box = await page.getByLabel("Message to Pi").boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});

test("the viewport is locked to scale 1 and respects safe areas", async ({ page }) => {
  await page.goto(base);
  const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewport).toContain("width=device-width");
  expect(viewport).toMatch(/initial-scale=1/);
  expect(viewport).toMatch(/viewport-fit=cover/);
});

test("the drawer shows the build version, update check and recent meetings", async ({ page }) => {
  await seed(page);
  await page.goto(base);
  await page.getByRole("button", { name: "Open navigation" }).click();
  const sidebar = page.locator(".pwa-sidebar");
  await expect(sidebar.getByText(/Version 0\./)).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Check for updates" })).toBeVisible();
  await expect(page.locator(".sidebar-recent")).toBeVisible();
});

test("the autosave state stays visible on a phone", async ({ page }) => {
  const meeting = await seed(page);
  await page.goto(`${base}#/meetings/${meeting.id}`);
  await page.getByRole("tab", { name: /Meeting notes/ }).click();
  const state = page.locator(".save-state");
  await expect(state).toBeVisible();
  await expect(state).toContainText(/Saved locally|Unsaved changes|Saving/);
  expect(await noHorizontalScroll(page)).toBe(true);
});
