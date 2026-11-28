import AxeBuilder from "@axe-core/playwright";
import { test, expect, openHome, composer, mockApi, historyDrawer } from "./helpers";

test.describe("Accessibility smoke", () => {
  test("every visible button has an accessible name", async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll("button")]
        .filter(b => (b as HTMLElement).offsetParent && !(b.getAttribute("aria-label") || b.textContent?.trim()))
        .map(b => b.outerHTML.slice(0, 100)),
    );
    expect(unnamed).toEqual([]);
  });

  test("tap targets are at least 44×44 px on phones", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone-only check");
    await mockApi(page);
    await openHome(page);
    await page.getByRole("button", { name: "Open chats" }).click();
    await historyDrawer(page).getByText("what card am I thinking of?").click();
    await expect(page.locator("main")).toContainText("Queen of Hearts");
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("header button, footer button, main button")]
        .filter(b => (b as HTMLElement).offsetParent)
        .map(b => {
          const r = b.getBoundingClientRect();
          return { name: b.getAttribute("aria-label") || b.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height) };
        })
        .filter(b => b.w < 44 || b.h < 44),
    );
    expect(small).toEqual([]);
  });

  test("message text is 19px and the composer is at least 16px (no iOS zoom on focus)", async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    await page.getByRole("button", { name: "Open chats" }).click();
    await historyDrawer(page).getByText("what card am I thinking of?").click();
    await expect(page.locator("main p").first()).toHaveCSS("font-size", "19px");
    const inputSize = await composer(page).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(inputSize).toBeGreaterThanOrEqual(16);
  });

  for (const look of ["houdin", "miracal"] as const) {
    test(`axe scan (${look}): report serious issues, fail only on critical`, async ({ page }, testInfo) => {
      await mockApi(page);
      await openHome(page, look);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      const summary = results.violations.map(v => `${v.impact}: ${v.id} (${v.nodes.length}) ${v.help}`);
      testInfo.annotations.push({ type: "axe", description: summary.join(" | ") || "no violations" });
      await testInfo.attach("axe-violations.json", { body: JSON.stringify(results.violations, null, 2), contentType: "application/json" });
      expect(results.violations.filter(v => v.impact === "critical").map(v => v.id)).toEqual([]);
    });
  }

  test("reduced motion turns the loading animations off", async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto("/");
    const animation = await page.evaluate(() => {
      const el = document.createElement("span");
      el.className = "shimmer-text";
      document.body.append(el);
      return getComputedStyle(el).animationName;
    });
    await ctx.close();
    expect(animation).toBe("none");
  });
});

test.describe("Layout", () => {
  for (const width of [320, 375, 390, 412]) {
    for (const look of ["houdin", "miracal"] as const) {
      test(`no sideways scroll at ${width}px (${look})`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "Desktop Chrome", "width sweep runs once");
        await page.setViewportSize({ width, height: 740 });
        await mockApi(page);
        await openHome(page, look);
        await page.getByRole("button", { name: "Open chats" }).click();
        await historyDrawer(page).getByText("what card am I thinking of?").click();
        await expect(page.locator("main")).toContainText("Queen of Hearts");
        const { scrollWidth, clientWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
        await page.screenshot({ path: testInfo.outputPath(`${look}-${width}.png`) });
      });
    }
  }

  test("composer stays on screen when the keyboard opens (viewport shrinks)", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone-only check");
    await openHome(page);
    const size = page.viewportSize()!;
    await composer(page).click();
    await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.58) });
    await page.waitForTimeout(300);
    const box = await composer(page).boundingBox();
    const vh = page.viewportSize()!.height;
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(vh);
    await expect(page.locator("header")).toBeInViewport();
  });
});
