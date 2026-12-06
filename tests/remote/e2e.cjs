// End-to-end: /control (performer) + show phone, against a real local server
// in memory mode with a fake AI. Two browser contexts = two devices.
const { chromium, webkit, devices } = require("playwright-core");
const BASE = process.argv[2];
const SHOTS = process.argv[3];
const results = [];
const ok = (n, p, d = "") => { results.push([n, p, d]); console.log(`${p ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`); };
const rnd = () => Math.random().toString(36).slice(2, 8);

async function controlPage(browser, dev) {
  const ctx = await browser.newContext({ ...dev });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return { ctx, page };
}

async function signup(page, username, pin) {
  await page.goto(BASE + "control", { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("4-digit PIN").fill(pin);
  await page.getByRole("button", { name: "Create account" }).last().click();
  await page.getByText("Waiting for a question…").waitFor();
}

async function phone(browser, dev, look = "houdin") {
  const ctx = await browser.newContext({ ...dev });
  await ctx.addInitScript(l => { if (!sessionStorage.getItem("x")) { sessionStorage.setItem("x", "1"); localStorage.setItem("houdinai_look", l); } }, look);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  return { ctx, page };
}

async function ask(page, text) {
  const ta = page.locator("textarea");
  await page.locator("header").getByRole("button", { name: "New chat" }).click();
  await ta.click();
  await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

async function lastReply(page, timeout = 20000) {
  await page.waitForFunction(() => !/Reading your mind|Thinking/.test(document.querySelector("main")?.innerText || ""), null, { timeout });
  await page.waitForTimeout(3500); // typewriter
  return page.locator("main").innerText();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const ctrlDev = devices["iPhone 14"]; // control screen is iPhone-first
  const phoneDev = devices["Pixel 7"];
  const user = "romil" + rnd();
  const PIN = "4821";

  /* 1. Sign up, cookie, stays logged in, log out */
  const C = await controlPage(browser, ctrlDev);
  await signup(C.page, user, PIN);
  const cookie = (await C.ctx.cookies()).find(c => c.name === "houdin_control");
  ok("sign up logs in", !!cookie);
  ok("session cookie is httpOnly + SameSite=Lax", cookie?.httpOnly === true && cookie?.sameSite === "Lax");
  ok("session cookie lasts ~30 days", cookie && (cookie.expires * 1000 - Date.now()) > 29 * 86400_000, cookie ? `${Math.round((cookie.expires * 1000 - Date.now()) / 86400_000)} days` : "");
  await C.page.reload({ waitUntil: "networkidle" });
  ok("still logged in after reload", await C.page.getByText("Waiting for a question…").isVisible());
  await C.page.screenshot({ path: `${SHOTS}/control-waiting.png` });
  await C.page.getByRole("button", { name: "Log out" }).click();
  await C.page.getByRole("tab", { name: "Log in" }).waitFor();
  ok("log out returns to the login screen", true);
  await C.page.screenshot({ path: `${SHOTS}/control-login.png` });

  /* 2. Wrong PIN lockout (5 tries -> 15 min) */
  const L = await controlPage(browser, ctrlDev);
  const lockUser = "lock" + rnd();
  await signup(L.page, lockUser, "1111");
  const statuses = [];
  for (let i = 0; i < 5; i++) {
    const r = await L.ctx.request.post(BASE + "api/control/login", { data: { username: lockUser, pin: "9999" } });
    statuses.push(r.status());
  }
  ok("5 wrong PINs lock the username", statuses.slice(0, 4).every(s => s === 401) && statuses[4] === 423, statuses.join(","));
  const locked = await L.ctx.request.post(BASE + "api/control/login", { data: { username: lockUser, pin: "1111" } });
  ok("correct PIN refused while locked", locked.status() === 423);
  await L.ctx.close();

  /* log back in with the right PIN through the UI */
  await C.page.getByLabel("Username").fill(user);
  await C.page.getByLabel("4-digit PIN").fill("0000");
  await C.page.getByRole("button", { name: "Log in" }).last().click();
  ok("wrong PIN shows an error", await C.page.getByRole("alert").waitFor().then(() => true, () => false));
  await C.page.getByLabel("4-digit PIN").fill(PIN);
  await C.page.getByRole("button", { name: "Log in" }).last().click();
  await C.page.getByText("Waiting for a question…").waitFor();
  ok("right PIN logs in", true);

  /* 3. Show link -> phone -> question -> answer -> reveal */
  const showLink = await C.page.getByTestId("show-link").innerText();
  const P = await phone(browser, phoneDev);
  await P.page.goto(showLink, { waitUntil: "load" });
  await P.page.waitForURL(u => new URL(u).pathname === "/");
  await P.page.locator("textarea").waitFor();
  ok("show link opens the normal app, token removed from the address", new URL(P.page.url()).pathname === "/");
  await ask(P.page, "What card am I thinking of?");
  await C.page.getByTestId("pending-question").waitFor({ timeout: 8000 });
  ok("question appears live on /control", (await C.page.getByTestId("pending-question").innerText()) === "What card am I thinking of?");
  ok("countdown shown", /\d+s/.test(await C.page.locator("section").first().innerText()));
  await C.page.screenshot({ path: `${SHOTS}/control-question.png` });
  ok("phone shows Reading your mind… while waiting", /Reading your mind/.test(await P.page.locator("main").innerText()));
  await C.page.getByRole("textbox", { name: "Answer", exact: true }).fill("Queen of Hearts");
  await C.page.getByRole("button", { name: "Send answer" }).click();
  const reply1 = await lastReply(P.page);
  ok("answer revealed on the phone (AI dressed)", /It's Queen of Hearts\./.test(reply1), reply1.split("\n").slice(-1)[0]);
  ok("reveal shown big in serif", (await P.page.locator("main .font-display").last().innerText().catch(() => "")) === "It's Queen of Hearts.");
  await P.page.screenshot({ path: `${SHOTS}/phone-reveal.png` });

  /* 4. Trick still has priority in remote mode */
  await ask(P.page, ".ace., which card?");
  await P.page.waitForTimeout(1500);
  const pendingDuringTrick = await C.page.getByTestId("pending-question").count();
  const reply2 = await lastReply(P.page);
  ok(".secret. trick still works and isn't sent to /control", pendingDuringTrick === 0 && /It's ace\./.test(reply2));

  /* 5. ".." turns remote off */
  await ask(P.page, "thanks.. that was fun");
  await lastReply(P.page);
  await ask(P.page, "What number am I thinking of?");
  await P.page.waitForTimeout(2500);
  ok('after "..", questions no longer go to /control', (await C.page.getByTestId("pending-question").count()) === 0);
  const reply3 = await lastReply(P.page);
  ok('after "..", phone answers normally', /incantation|focus|faint/i.test(reply3));

  /* 6. Code word turns it back on (Miracal look on a new phone) */
  await C.page.getByLabel("Code word").fill("teh");
  await C.page.getByRole("button", { name: "Save" }).click();
  await C.page.getByText("Saved.").waitFor();
  const M = await phone(browser, phoneDev, "miracal");
  await M.page.goto(BASE, { waitUntil: "networkidle" });
  await ask(M.page, "is teh weather nice today");
  const codeReply = await lastReply(M.page);
  ok("code-word message answered normally (not sent to /control)", !/It's/.test(codeReply));
  await ask(M.page, "Where was I born?");
  await C.page.getByTestId("pending-question").waitFor({ timeout: 8000 });
  ok("after the code word, questions go to /control", (await C.page.getByTestId("pending-question").innerText()) === "Where was I born?");
  await M.page.waitForTimeout(500);
  ok("Miracal phone shows Thinking while waiting", /Thinking/.test(await M.page.locator("main").innerText()));
  await C.page.getByRole("textbox", { name: "Answer", exact: true }).fill("Manchester");
  await C.page.getByRole("button", { name: "Send answer" }).click();
  const reply4 = await lastReply(M.page);
  ok("Miracal answer revealed", /It's Manchester\./.test(reply4));

  /* 7. Timeout -> plain failure line, no offer */
  await C.page.getByRole("radio", { name: "10s" }).click();
  await C.page.getByText("Saved.").waitFor();
  const t0 = Date.now();
  await ask(M.page, "What is my dog called?");
  const reply5 = await lastReply(M.page, 25000);
  const secs = (Date.now() - t0) / 1000;
  ok("unanswered question times out after the limit", secs >= 10 && secs < 20, `${secs.toFixed(1)} s incl. typing/typewriter`);
  ok("timeout shows Miracal's plain failure line", /something went wrong on my side/i.test(reply5));
  ok("no pack offer on timeout", (await M.page.getByText("Performer Pack").count()) === 0);
  await M.page.screenshot({ path: `${SHOTS}/phone-timeout-miracal.png` });
  await ask(P.page, "teh test"); // P back on (code word), Houdin look
  await lastReply(P.page);
  await ask(P.page, "What is my dog called?");
  const reply6 = await lastReply(P.page, 25000);
  ok("timeout shows Houdini's failure line", /The image is faint tonight/.test(reply6));

  /* 8. Isolation: another performer never sees these questions */
  const O = await controlPage(browser, ctrlDev);
  await signup(O.page, "other" + rnd(), "2222");
  await ask(P.page, "What colour am I thinking of?");
  await C.page.getByTestId("pending-question").waitFor({ timeout: 8000 });
  await O.page.waitForTimeout(1500);
  ok("another performer doesn't see the question", (await O.page.getByTestId("pending-question").count()) === 0);
  await C.page.getByRole("textbox", { name: "Answer", exact: true }).fill("Purple");
  await C.page.getByRole("button", { name: "Send answer" }).click();
  await lastReply(P.page);

  /* 9. New link revokes the old one */
  await C.page.evaluate(() => (window.confirm = () => true));
  await C.page.getByRole("button", { name: "New link" }).click();
  await C.page.getByText("New link made.").waitFor();
  const newLink = await C.page.getByTestId("show-link").innerText();
  ok("new link differs from the old one", newLink !== showLink);
  const N = await phone(browser, phoneDev);
  await N.page.goto(showLink, { waitUntil: "load" });
  await N.page.waitForURL(u => new URL(u).pathname === "/");
  await ask(N.page, "What card?");
  await N.page.waitForTimeout(2500);
  ok("old link no longer links a phone", (await C.page.getByTestId("pending-question").count()) === 0);
  await lastReply(N.page);
  await ask(P.page, "What card now?");
  await P.page.waitForTimeout(2500);
  ok("phones linked by the old link are unlinked", (await C.page.getByTestId("pending-question").count()) === 0);

  /* 10. Per-IP rate limit on login */
  const R = await controlPage(browser, ctrlDev);
  let last = 0;
  for (let i = 0; i < 25; i++) last = (await R.ctx.request.post(BASE + "api/control/login", { data: { username: "nobody" + i, pin: "1234" } })).status();
  ok("per-IP login rate limit kicks in", last === 429, String(last));

  await browser.close();
  const f = results.filter(r => !r[1]).length;
  console.log(`\n${results.length - f}/${results.length} passed`);
})().catch(e => { console.error(e); process.exit(1); });
