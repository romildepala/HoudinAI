import { test, expect, openHome, composer, mockApi, historyDrawer, openLookSheet, lookSheet } from "./helpers";

// All history tests use a fake history (mockApi), never real people's chats.
test.describe("History drawer and between-volunteer controls", () => {
  for (const look of ["houdin", "miracal"] as const) {
    test(`history shows the question only, grouped by day (${look})`, async ({ page }) => {
      await mockApi(page);
      await openHome(page, look);
      await page.getByRole("button", { name: "Open chats" }).click();
      const drawer = historyDrawer(page);
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText("what card am I thinking of?");
      await expect(drawer).toContainText("who is my best friend?");
      await expect(drawer).toContainText("Make me laugh");
      await expect(drawer).not.toContainText(/Master Houd/i);
      await expect(drawer).toContainText(/today/i);
      await expect(drawer).toContainText(/yesterday/i);
    });
  }

  test("search filters the history", async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    await page.getByRole("button", { name: "Open chats" }).click();
    await page.getByPlaceholder("Search").fill("friend");
    const drawer = historyDrawer(page);
    await expect(drawer).toContainText("who is my best friend?");
    await expect(drawer).not.toContainText("what card am I thinking of?");
  });

  test("New volunteer clears the screen and the composer in one tap", async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    await page.getByRole("button", { name: "Open chats" }).click();
    await historyDrawer(page).getByText("what card am I thinking of?").click();
    await expect(page.locator("main")).toContainText("Queen of Hearts");
    await composer(page).click();
    await page.keyboard.type("draft");
    await page.getByRole("button", { name: "New volunteer" }).click();
    await expect(page.locator("main")).toContainText("Picture it");
    await expect(composer(page)).toHaveValue("");
  });

  test("the pencil (new chat) button also resets, in the Miracal look", async ({ page }) => {
    await mockApi(page);
    await openHome(page, "miracal");
    await page.getByRole("button", { name: "Open chats" }).click();
    await historyDrawer(page).getByText("what card am I thinking of?").click();
    await expect(page.locator("main")).toContainText("Queen of Hearts");
    await page.locator("header").getByRole("button", { name: "New chat" }).click();
    await expect(page.locator("main")).toContainText("What's on your mind?");
  });

  test("Hide chat history hides the list", async ({ page }) => {
    await mockApi(page);
    await openHome(page);
    await openLookSheet(page);
    await lookSheet(page).getByRole("switch").click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Open chats" }).click();
    await expect(historyDrawer(page)).toContainText("Chat history is hidden");
    await expect(historyDrawer(page)).not.toContainText("what card am I thinking of?");
  });

  test("Clear all chats clears this browser only: no DELETE request is sent", async ({ page }) => {
    const calls = await mockApi(page);
    const deletes: string[] = [];
    page.on("request", r => r.method() === "DELETE" && deletes.push(r.url()));
    await openHome(page);
    await openLookSheet(page);
    await lookSheet(page).getByRole("button", { name: "Clear all chats" }).click();
    await page.getByRole("button", { name: "Open chats" }).click();
    await expect(historyDrawer(page)).toContainText("No chats yet");
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Open chats" }).click();
    await expect(historyDrawer(page)).toContainText("No chats yet");
    expect(deletes).toEqual([]);
    expect(calls.deletes).toBe(0);
  });
});
