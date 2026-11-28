import { test, expect, openHome, composer, typeInComposer, inMemorySessions, mockApi, type Look } from "./helpers";

/**
 * Real AI calls cost money. Only the @ai tests call the AI, they run only in
 * "Desktop Chrome" (Houdin.ai look) and "Pixel 7" (Miracal look): 2 calls per run.
 */
test.describe("Sending a trick", () => {
  test("real AI: loading state, then an answer that names the secret; the bubble never shows it @ai", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const look: Look = testInfo.project.name === "Pixel 7" ? "miracal" : "houdin";
    await inMemorySessions(page);
    await openHome(page, look);

    let aiCalls = 0;
    page.on("request", r => r.url().endsWith("/api/chat") && aiCalls++);

    await typeInComposer(page, ".Inception., what is my favourite film?");
    await page.keyboard.press("Enter");

    const loading = look === "houdin" ? "Reading your mind" : "Thinking";
    await expect(page.locator("main")).toContainText(loading);
    await page.screenshot({ path: testInfo.outputPath(`${look}-loading.png`) });

    const answer = page.locator("main p").last();
    await expect(answer).toContainText(/inception/i, { timeout: 60_000 });
    await expect(page.locator("main")).not.toContainText(loading);
    await page.waitForTimeout(3000); // typewriter
    await page.screenshot({ path: testInfo.outputPath(`${look}-answer.png`), fullPage: true });

    const userBubble = page.locator("main .rounded-3xl").first();
    await expect(userBubble).toContainText("what is my favourite film?");
    await expect(userBubble).not.toContainText(/inception/i);
    await expect(composer(page)).toHaveValue("");
    expect(aiCalls).toBe(1);
    testInfo.annotations.push({ type: "ai-calls", description: String(aiCalls) });
  });

  test("a prompt without the trick format gets the 'prompt engineering' reply (no AI cost)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "Desktop Chrome", "server check runs once");
    await inMemorySessions(page);
    await openHome(page);
    await typeInComposer(page, "what is my favourite film?");
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toContainText("prompt engineering isn't good enough", { timeout: 20_000 });
  });

  for (const look of ["houdin", "miracal"] as const) {
    test(`loading state and send button while waiting (${look}, fake AI)`, async ({ page }) => {
      await mockApi(page, { chatDelayMs: 2500 });
      await openHome(page, look);
      await typeInComposer(page, ".ace of spades., which card?");
      await page.keyboard.press("Enter");
      await expect(page.locator("main")).toContainText(look === "houdin" ? "Reading your mind" : "Thinking");
      await expect(page.getByRole("button", { name: "Waiting for reply" })).toBeVisible();
      await expect(page.locator("main")).toContainText("Queen of Hearts", { timeout: 10_000 });
    });
  }
});
