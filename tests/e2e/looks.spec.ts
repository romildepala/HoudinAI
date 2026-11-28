import { test, expect, openHome, currentLook, holdHeaderName, lookSheet, openLookSheet } from "./helpers";

test.describe("Hidden look switcher", () => {
  test("a short press on the header name does not open the switcher", async ({ page }) => {
    await openHome(page);
    await holdHeaderName(page, 500);
    await page.waitForTimeout(2000);
    await expect(lookSheet(page)).toHaveCount(0);
  });

  test("hold 2 s opens it; switch to Miracal and back; the choice persists after reload", async ({ page }) => {
    await openHome(page);
    await openLookSheet(page);
    await page.getByRole("button", { name: /^Miracal/ }).click();
    expect(await currentLook(page)).toBe("miracal");
    await page.keyboard.press("Escape");
    await expect(lookSheet(page)).toHaveCount(0);

    await page.reload({ waitUntil: "networkidle" });
    expect(await currentLook(page)).toBe("miracal");
    await expect(page.locator("header")).toContainText("Miracal");

    await openLookSheet(page);
    await page.getByRole("button", { name: /^Houdin\.ai/ }).click();
    expect(await currentLook(page)).toBe("houdin");
    await page.reload({ waitUntil: "networkidle" });
    expect(await currentLook(page)).toBe("houdin");
  });

  test("the switcher shows both looks, the history toggle and Clear all chats, and has no close X", async ({ page }) => {
    await openHome(page);
    await openLookSheet(page);
    const sheet = lookSheet(page);
    await expect(sheet.getByRole("button", { name: /^Miracal/ })).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Houdin\.ai/ })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByRole("switch")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Clear all chats" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Close" })).toBeHidden();
  });

  test("the header name cannot be text-selected (long-press stays invisible to the audience)", async ({ page }) => {
    await openHome(page);
    const userSelect = await page
      .locator("header [class*='select-none']")
      .evaluate(el => getComputedStyle(el).userSelect || getComputedStyle(el).webkitUserSelect);
    expect(userSelect).toBe("none");
  });
});
