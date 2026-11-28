import { test as base, expect, type Page } from "@playwright/test";

export const MASK_PHRASE = "Master Houdini, read my mind...";
export type Look = "houdin" | "miracal";

/** Errors seen on the page (uncaught exceptions, console errors, failed or 4xx/5xx requests). */
export interface PageProblems {
  errors: string[];
  failedRequests: string[];
}

/**
 * `test` with two extras:
 *  - every test starts with clean app storage (look, hidden history, cleared chats);
 *  - `problems` collects console errors and failed requests for the "no errors" checks.
 */
export const test = base.extend<{ problems: PageProblems }>({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("__e2e_init")) {
        sessionStorage.setItem("__e2e_init", "1");
        for (const key of ["houdinai_look", "houdinai_hide_history", "houdinai_cleared_before_id"]) {
          localStorage.removeItem(key);
        }
      }
    });
    await use(page);
  },
  problems: async ({ page }, use) => {
    const problems: PageProblems = { errors: [], failedRequests: [] };
    page.on("pageerror", e => problems.errors.push(e.message));
    page.on("console", m => {
      if (m.type() === "error") problems.errors.push(m.text());
    });
    page.on("requestfailed", r => problems.failedRequests.push(`${r.failure()?.errorText} ${r.url()}`));
    page.on("response", r => {
      if (r.status() >= 400) problems.failedRequests.push(`${r.status()} ${r.url()}`);
    });
    await use(problems);
  },
});

export { expect };

export async function openHome(page: Page, look?: Look) {
  if (look) {
    await page.addInitScript(l => localStorage.setItem("houdinai_look", l), look);
  }
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator("textarea")).toBeVisible();
}

export const composer = (page: Page) => page.locator("textarea");
export const headerName = (page: Page) => page.locator("header [class*='select-none']");
export const currentLook = (page: Page) => page.evaluate(() => document.documentElement.dataset.look);

/** Press and hold on the header name (mouse pointer, works in touch-emulated projects too). */
export async function holdHeaderName(page: Page, ms: number) {
  const box = await headerName(page).boundingBox();
  if (!box) throw new Error("header name not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

export const lookSheet = (page: Page) => page.getByRole("dialog").filter({ hasText: "Hide chat history" });
export const historyDrawer = (page: Page) => page.getByRole("dialog").filter({ hasText: "How it works" });

export async function openLookSheet(page: Page) {
  await holdHeaderName(page, 2300);
  await expect(lookSheet(page)).toBeVisible();
}

/** Type key by key, as a desktop/iOS hardware-style keyboard does (keydown per character). */
export async function typeInComposer(page: Page, text: string) {
  await composer(page).click();
  await page.keyboard.type(text, { delay: 10 });
}

/**
 * Simulate an Android / predictive keyboard edit: the browser changes the
 * textarea itself and reports it only through beforeinput + input events
 * (keydown carries key "Unidentified"). `deleteBefore` removes that many
 * characters before the caret first (autocorrect replacement, backspace).
 */
export async function androidEdit(
  page: Page,
  { insert = "", deleteBefore = 0, inputType = "insertText" }: { insert?: string; deleteBefore?: number; inputType?: string },
) {
  await composer(page).evaluate(
    (el: HTMLTextAreaElement, { insert, deleteBefore, inputType }) => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Unidentified", keyCode: 229, bubbles: true, cancelable: true }));
      el.dispatchEvent(new InputEvent("beforeinput", { inputType, data: insert || null, bubbles: true, cancelable: true }));
      const start = el.selectionStart - deleteBefore;
      const end = el.selectionEnd;
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setValue.call(el, el.value.slice(0, start) + insert + el.value.slice(end));
      el.setSelectionRange(start + insert.length, start + insert.length);
      el.dispatchEvent(new InputEvent("input", { inputType, data: insert || null, bubbles: true }));
    },
    { insert, deleteBefore, inputType },
  );
}

/**
 * Serve a fixed, fake chat history and fake AI replies, so history and UI
 * tests never read or change real people's chats and cost nothing.
 * Returns counters so tests can assert which API calls the app made.
 */
export async function mockApi(page: Page, opts: { chatDelayMs?: number; reply?: string } = {}) {
  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  const sessions = [
    {
      id: 9_000_003, title: "x", createdAt: now, updatedAt: now,
      messages: [
        { id: 1, role: "user", content: `${MASK_PHRASE}...., what card am I thinking of?` },
        { id: 2, role: "assistant", content: "I see red. Your card is the Queen of Hearts." },
      ],
    },
    {
      id: 9_000_002, title: "x", createdAt: now, updatedAt: now,
      messages: [{ id: 3, role: "user", content: "Master Houdini, rea, who is my best friend?" }],
    },
    {
      id: 9_000_001, title: "x", createdAt: yesterday, updatedAt: yesterday,
      messages: [{ id: 4, role: "user", content: "Make me laugh" }],
    },
  ];
  const calls = { chat: 0, deletes: 0, puts: 0, posts: 0 };

  await page.route(/\/api\/sessions(\/\d+)?$/, async route => {
    const method = route.request().method();
    if (method === "DELETE") calls.deletes++;
    if (method === "PUT") calls.puts++;
    if (method === "POST") {
      calls.posts++;
      const created = { id: 9_000_010 + calls.posts, ...route.request().postDataJSON(), createdAt: now, updatedAt: now };
      sessions.unshift(created);
      return route.fulfill({ json: created });
    }
    if (method === "GET") return route.fulfill({ json: sessions });
    return route.fulfill({ json: {} });
  });
  await page.route("**/api/chat", async route => {
    calls.chat++;
    await new Promise(r => setTimeout(r, opts.chatDelayMs ?? 1500));
    await route.fulfill({ json: { response: opts.reply ?? "I see red. Your card is the Queen of Hearts." } });
  });
  return calls;
}

/**
 * Keep chat history in memory for this test only: /api/chat still goes to the
 * real server, but saving chats (/api/sessions) never reaches it, so test runs
 * add nothing to the shared history and never see real people's chats.
 */
export async function inMemorySessions(page: Page) {
  const store: any[] = [];
  let nextId = 8_000_000;
  await page.route(/\/api\/sessions(\/\d+)?$/, async route => {
    const req = route.request();
    const method = req.method();
    const now = new Date().toISOString();
    if (method === "GET") return route.fulfill({ json: store });
    if (method === "POST") {
      const session = { id: nextId++, createdAt: now, updatedAt: now, ...req.postDataJSON() };
      store.unshift(session);
      return route.fulfill({ json: session });
    }
    if (method === "PUT") {
      const id = Number(req.url().split("/").pop());
      const session = store.find(s => s.id === id);
      if (session) Object.assign(session, req.postDataJSON(), { updatedAt: now });
      return route.fulfill({ json: session ?? {} });
    }
    return route.fulfill({ json: { success: true } });
  });
  return store;
}
