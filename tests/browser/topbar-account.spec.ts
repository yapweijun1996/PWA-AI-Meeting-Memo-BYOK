import { expect, test, type Page } from "@playwright/test";

const KEY = "meeting-memo:pomelo-session-v1";
const session = (role: string, balance: number) => JSON.stringify({
  tokens: { accessToken: "e2e-pomelo-token", expiresAt: 4102444800000 },
  account: { sub: "e2e-user", company_id: "e2e-company", company_name: "E2E company", role, app_id: "meeting-memo", scopes: ["pomelo.read"], credit: { balance_points: balance }, fetched_at: 4102444800000 },
});
const seed = (page: Page, value: string | null) => page.addInitScript(([key, v]) => {
  if (v === null) localStorage.removeItem(key as string); else localStorage.setItem(key as string, v as string);
}, [KEY, value]);
const noOverflow = async (page: Page) => {
  const overflow = await page.locator(".topbar").evaluate(el => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
};

for (const width of [1440, 390]) {
  test.describe(`topbar account at ${width}px`, () => {
    test.use({ viewport: { width, height: 860 } });

    test("signed in shows the company AI credit balance", async ({ page }) => {
      await seed(page, session("manager", 25000));
      await page.goto("./");
      const chip = page.locator(".topbar .topbar-credit");
      await expect(chip).toBeVisible();
      await expect(chip).toContainText("25,000");
      await expect(chip).toHaveAttribute("href", /\/app\/ai\/credit$/);
      await expect(page.locator(".topbar-signin")).toHaveCount(0);
      await noOverflow(page);
    });

    test("superadmin shows unlimited credit", async ({ page }) => {
      await seed(page, session("superadmin", 0));
      await page.goto("./");
      await expect(page.locator(".topbar .topbar-credit")).toContainText("Unlimited");
      await noOverflow(page);
    });

    test("signed out shows a sign-in / sign-up entry with the 500-point offer", async ({ page }) => {
      await seed(page, null);
      await page.goto("./");
      const button = page.locator(".topbar .topbar-signin");
      await expect(button).toBeVisible();
      await expect(button).toHaveAccessibleName(/Sign in \/ Sign up.*500/);
      await expect(page.locator(".topbar-credit")).toHaveCount(0);
      await noOverflow(page);
    });
  });
}
