import { test, expect, openHome, composer, typeInComposer, androidEdit, MASK_PHRASE } from "./helpers";

/** Read the composer after every keystroke so a secret that flashes up even once is caught. */
async function typeWatching(page: import("@playwright/test").Page, text: string) {
  const seen: string[] = [];
  await composer(page).click();
  for (const ch of text) {
    await page.keyboard.type(ch);
    seen.push(await composer(page).inputValue());
  }
  return seen;
}

test.describe("Trick masking (keyboard)", () => {
  test("`.Inception., what is my favourite film?` never shows the secret", async ({ page }) => {
    await openHome(page);
    const seen = await typeWatching(page, ".Inception., what is my favourite film?");
    for (const value of seen) expect(value).not.toMatch(/incep|ception/i);
    const final = seen[seen.length - 1];
    // ".Inception." is 11 characters, so the first 11 of the phrase are shown.
    expect(final.startsWith("Master Houd,")).toBe(true);
    expect(final.endsWith(", what is my favourite film?")).toBe(true);
  });

  test("a 40+ character secret never leaks", async ({ page }) => {
    await openHome(page);
    const secret = "the eiffel tower at midnight in the pouring rain";
    expect(secret.length).toBeGreaterThan(40);
    const seen = await typeWatching(page, `.${secret}., where am I?`);
    for (const value of seen) {
      for (const word of ["eiffel", "tower", "midnight", "pouring", "rain"]) expect(value).not.toContain(word);
    }
    expect(seen[seen.length - 1].startsWith(MASK_PHRASE)).toBe(true);
    expect(seen[seen.length - 1].endsWith(", where am I?")).toBe(true);
  });

  test("text without a leading period is shown as typed", async ({ page }) => {
    await openHome(page);
    await typeInComposer(page, "hello there");
    await expect(composer(page)).toHaveValue("hello there");
  });

  test("pasting a trick prompt is masked", async ({ page }) => {
    await openHome(page);
    await composer(page).click();
    await composer(page).evaluate(el => {
      const data = new DataTransfer();
      data.setData("text", ".seven of clubs., what is my card?");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(composer(page)).toHaveValue(/what is my card\?$/);
    expect(await composer(page).inputValue()).not.toMatch(/seven|clubs/);
  });

  test("backspace, delete, mid-text typing and replacing a selection edit the real text", async ({ page }) => {
    await openHome(page);
    await typeInComposer(page, ".kingx");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("., hi");
    expect(await composer(page).inputValue()).not.toContain("king");
    // Remove the leading period: it stops being a trick, so the real text appears.
    await page.keyboard.press("Home");
    await page.keyboard.press("Delete");
    await expect(composer(page)).toHaveValue("king., hi");

    await composer(page).fill("");
    await typeInComposer(page, "abcdef");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("XY");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.type("Z");
    await expect(composer(page)).toHaveValue("abcZdef");
  });

  test("Shift+Enter adds a new line", async ({ page }) => {
    await openHome(page);
    await typeInComposer(page, "line one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("two");
    await expect(composer(page)).toHaveValue("line one\ntwo");
  });

  test("the header cue flips once the secret is locked in", async ({ page }) => {
    await openHome(page);
    await expect(page.locator("header")).toContainText("18.74");
    await typeInComposer(page, ".ace.");
    await expect(page.locator("header")).toContainText("1874");
    await expect(page.locator("header")).not.toContainText("18.74");
  });
});

test.describe("Trick masking (Android / predictive keyboards: input events, no keydown)", () => {
  test("character-by-character insertText is masked", async ({ page }) => {
    await openHome(page);
    await composer(page).click();
    for (const ch of ".Inception., what is my favourite film?") {
      await androidEdit(page, { insert: ch });
      expect(await composer(page).inputValue()).not.toMatch(/incep|ception/i);
    }
    await expect(composer(page)).toHaveValue("Master Houd, what is my favourite film?");
  });

  test("word-at-a-time (swipe / suggestion) insertText is masked", async ({ page }) => {
    await openHome(page);
    await composer(page).click();
    for (const chunk of [".", "Paris ", "France", ". where am I?"]) {
      await androidEdit(page, { insert: chunk });
      expect(await composer(page).inputValue()).not.toMatch(/paris|france/i);
    }
    await expect(composer(page)).toHaveValue(/ where am I\?$/);
  });

  test("insertReplacementText (autocorrect) keeps the mask", async ({ page }) => {
    await openHome(page);
    await composer(page).click();
    await androidEdit(page, { insert: ".teh" });
    await androidEdit(page, { insert: "the ", deleteBefore: 3, inputType: "insertReplacementText" });
    await androidEdit(page, { insert: "dog., my pet?" });
    const value = await composer(page).inputValue();
    expect(value).toBe("Master Ho, my pet?");
    expect(value).not.toMatch(/teh|the dog|dog\./);
    expect(value.endsWith(", my pet?")).toBe(true);
  });

  test("deleteContentBackward (Android backspace) works", async ({ page }) => {
    await openHome(page);
    await composer(page).click();
    await androidEdit(page, { insert: "hellox" });
    await androidEdit(page, { deleteBefore: 1, inputType: "deleteContentBackward" });
    await expect(composer(page)).toHaveValue("hello");
  });

  test("the composer turns off autocorrect, spellcheck and auto-capitalise", async ({ page }) => {
    await openHome(page);
    await expect(composer(page)).toHaveAttribute("autocorrect", "off");
    await expect(composer(page)).toHaveAttribute("autocapitalize", "off");
    await expect(composer(page)).toHaveAttribute("spellcheck", "false");
    await expect(composer(page)).toHaveAttribute("enterkeyhint", "send");
  });
});
