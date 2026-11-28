import { test, expect, openHome, historyDrawer } from "./helpers";

test.describe("How it works page", () => {
  test("is reached from the drawer and shows the passcode gate", async ({ page }) => {
    await openHome(page);
    await page.getByRole("button", { name: "Open chats" }).click();
    await historyDrawer(page).getByRole("button", { name: "How it works" }).click();
    await expect(page).toHaveURL(/\/instructions$/);
    await expect(page.getByPlaceholder("Passcode")).toBeVisible();
  });

  test("rejects one wrong passcode (no brute force)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "Desktop Chrome", "one wrong attempt per run");
    await page.goto("/instructions");
    await page.getByPlaceholder("Passcode").fill("definitely-not-the-passcode");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Incorrect passcode")).toBeVisible();
    await expect(page.getByPlaceholder("Passcode")).toBeVisible();
  });
});
