import { test, expect, openHome, currentLook } from "./helpers";
import { request } from "@playwright/test";

test.describe("Page load, title and meta per look", () => {
  test("loads with no console errors or failed requests", async ({ page, problems }) => {
    await openHome(page);
    await page.waitForTimeout(500);
    expect(problems.errors, "console / page errors").toEqual([]);
    expect(problems.failedRequests, "failed or 4xx/5xx requests").toEqual([]);
  });

  test("default look is Houdin.ai with its title, description, theme colour and favicon", async ({ page }) => {
    await openHome(page);
    expect(await currentLook(page)).toBe("houdin");
    await expect(page).toHaveTitle("Houdin.ai");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /mind-reading/i);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#09080B");
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /^data:image\/svg\+xml/);
    await expect(page.locator("header")).toContainText("Houdin");
  });

  test("Miracal look has a white page, its own meta and no Houdin branding in the header", async ({ page }) => {
    await openHome(page, "miracal");
    expect(await currentLook(page)).toBe("miracal");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#FFFFFF");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /AI assistant/i);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
    await expect(page.locator("header")).toContainText("Miracal");
    await expect(page.locator("header")).not.toContainText(/houdin/i);
    const miracalIcon = await page.locator('link[rel="icon"]').getAttribute("href");
    await openHome(page, "houdin");
    expect(await page.locator('link[rel="icon"]').getAttribute("href")).not.toBe(miracalIcon);
  });

  for (const [look, fonts] of [
    ["houdin", ["Instrument Serif", "Plus Jakarta Sans"]],
    ["miracal", ["Inter"]],
  ] as const) {
    test(`web fonts used by the ${look} look load`, async ({ page }) => {
      await openHome(page, look);
      const loaded = await page.evaluate(async (families: readonly string[]) => {
        await document.fonts.ready;
        return families.filter(f => !document.fonts.check(`16px "${f}"`));
      }, fonts);
      expect(loaded, "fonts not loaded").toEqual([]);
    });
  }

  test("saved look is applied before first paint (no flash of the other look)", async ({ page }) => {
    await openHome(page, "miracal");
    await page.reload({ waitUntil: "commit" });
    expect(await currentLook(page)).toBe("miracal");
  });
});

test.describe("www.houdin.ai", () => {
  test("www.houdin.ai serves the app over HTTPS", async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "Desktop Chrome", "domain check runs once");
    const ctx = await request.newContext();
    let status = 0;
    try {
      status = (await ctx.get("https://www.houdin.ai/", { timeout: 15_000 })).status();
    } catch (e) {
      test.fail(true, "Known: www.houdin.ai certificate not issued until the www TXT record is added in Squarespace");
      throw e;
    } finally {
      await ctx.dispose();
    }
    expect(status).toBe(200);
  });
});
