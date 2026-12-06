import type { Express, Request, Response } from "express";
import crypto from "crypto";
import { promisify } from "util";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Performer } from "@shared/schema";
import { MemRemoteStore, PgRemoteStore, type RemoteStore } from "./remote-store";
import { db } from "./db";

/**
 * Remote answers: the performer answers from a second device.
 *
 *  - /control: performer signs up / logs in with a username and 4-digit PIN.
 *  - A show phone is linked either by opening the private show link
 *    (/s/<token>) or by sending a message that contains the performer's code
 *    word. Remote mode then stays on for that phone until a message contains
 *    two full stops in a row ("..").
 *  - In remote mode, each question waits for the performer to type the bare
 *    answer on /control (up to their time limit). The answer is dressed up by
 *    the AI exactly like a `.secret.` trick. If time runs out, the phone gets
 *    the plain failure line.
 *  - Questions are kept only until answered or expired, then deleted.
 */

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

const SESSION_COOKIE = "houdin_control";
const SESSION_DAYS = 30;
const MAX_PIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
export const TIME_LIMITS = [10, 20, 30, 45, 60] as const;

let store: RemoteStore;
export function getRemoteStore(): RemoteStore {
  if (!store) {
    if (process.env.HOUDINAI_MEMORY_STORAGE === "1") {
      store = new MemRemoteStore();
    } else {
      store = new PgRemoteStore(db);
    }
  }
  return store;
}
/** For tests: swap in a store. */
export function setRemoteStore(s: RemoteStore) {
  store = s;
}

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const randomToken = () => crypto.randomBytes(24).toString("base64url");

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pin, salt, 32);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const hash = await scrypt(pin, Buffer.from(saltHex, "hex"), 32);
  const expected = Buffer.from(hashHex, "hex");
  return expected.length === hash.length && crypto.timingSafeEqual(expected, hash);
}

/* ── Messages that switch remote mode on or off ─────────────────────── */

/** Two full stops in a row turn remote mode off. */
export const containsRemoteOff = (prompt: string) => prompt.includes("..");

/** Whole-word, case-insensitive match of a code word inside a message. */
export function containsCodeWord(prompt: string, codeWord: string): boolean {
  const escaped = codeWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(prompt);
}

/* ── Cookies ─────────────────────────────────────────────────────────── */

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function setSessionCookie(res: Response, token: string | null) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const value = token
    ? `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`
    : `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  res.append("Set-Cookie", value);
}

async function currentPerformer(req: Request): Promise<Performer | null> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const session = await getRemoteStore().getSession(sha256(token));
  if (!session || session.expiresAt.getTime() < Date.now()) return null;
  return (await getRemoteStore().getPerformerById(session.performerId)) ?? null;
}

async function startSession(res: Response, performerId: number) {
  const token = randomToken();
  await getRemoteStore().createSession(sha256(token), performerId, new Date(Date.now() + SESSION_DAYS * 86400_000));
  setSessionCookie(res, token);
}

function performerView(p: Performer) {
  return {
    username: p.username,
    showPath: `/s/${p.showToken}`,
    codeWord: p.codeWord,
    timeLimitSeconds: p.timeLimitSeconds,
    timeLimits: TIME_LIMITS,
  };
}

/* ── The chat hook used by /api/chat ───────────────────────────────── */

export type RemoteDecision =
  | { kind: "none" }
  | { kind: "answer"; answer: string }
  | { kind: "timeout" };

/**
 * Called by /api/chat for prompts that are NOT a `.secret.` trick (a trick
 * always takes priority). Handles the on/off switches and, when remote mode
 * is on, waits for the performer's answer.
 */
export async function handleRemoteChat(prompt: string, deviceKeyHash: string | null): Promise<RemoteDecision> {
  if (!deviceKeyHash) return { kind: "none" };
  const s = getRemoteStore();
  const device = await s.getDevice(deviceKeyHash);

  if (device?.remoteMode && containsRemoteOff(prompt)) {
    await s.setRemoteMode(deviceKeyHash, false);
    return { kind: "none" };
  }

  const codeWords = await s.getAllCodeWords();
  const match = codeWords.find(c => containsCodeWord(prompt, c.codeWord));
  if (match) {
    await s.linkDevice(deviceKeyHash, match.id, true);
    return { kind: "none" }; // the message containing the code word is answered normally
  }

  if (!device?.remoteMode) return { kind: "none" };

  const performer = await s.getPerformerById(device.performerId);
  if (!performer) return { kind: "none" };

  const limitMs = performer.timeLimitSeconds * 1000;
  const question = await s.createQuestion(performer.id, prompt, new Date(Date.now() + limitMs));
  const deadline = Date.now() + limitMs;
  try {
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 400));
      const q = await s.getQuestion(question.id);
      if (q?.answer) return { kind: "answer", answer: q.answer };
    }
    return { kind: "timeout" };
  } finally {
    await s.deleteQuestion(question.id);
  }
}

/* ── /control API ──────────────────────────────────────────────────── */

export function registerRemoteRoutes(app: Express) {
  const loginLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many attempts. Try again in a few minutes." },
  });

  const credentials = z.object({
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{3,24}$/),
    pin: z.string().regex(/^\d{4}$/),
  });

  const noStore = (res: Response) => res.set("Cache-Control", "no-store");

  app.post("/api/control/signup", loginLimiter, async (req, res) => {
    noStore(res);
    const body = credentials.safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ message: "Username: 3–24 letters, numbers, . _ -. PIN: 4 digits." });
    }
    try {
      const performer = await getRemoteStore().createPerformer({
        username: body.data.username,
        pinHash: await hashPin(body.data.pin),
        showToken: randomToken(),
      });
      await startSession(res, performer.id);
      res.json(performerView(performer));
    } catch (error: any) {
      if (error?.code === "23505") return res.status(409).json({ message: "That username is taken." });
      console.error("Signup error:", error);
      res.status(500).json({ message: "Something went wrong" });
    }
  });

  app.post("/api/control/login", loginLimiter, async (req, res) => {
    noStore(res);
    const body = credentials.safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Wrong username or PIN." });
    const s = getRemoteStore();
    const performer = await s.getPerformerByUsername(body.data.username);
    if (!performer) {
      await hashPin(body.data.pin); // similar timing for unknown usernames
      return res.status(401).json({ message: "Wrong username or PIN." });
    }
    if (performer.lockedUntil && performer.lockedUntil.getTime() > Date.now()) {
      return res.status(423).json({ message: `Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes.` });
    }
    if (!(await verifyPin(body.data.pin, performer.pinHash))) {
      const attempts = performer.failedAttempts + 1;
      const locked = attempts >= MAX_PIN_ATTEMPTS;
      await s.updatePerformer(performer.id, {
        failedAttempts: locked ? 0 : attempts,
        lockedUntil: locked ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      });
      return res.status(locked ? 423 : 401).json({
        message: locked ? `Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes.` : "Wrong username or PIN.",
      });
    }
    await s.updatePerformer(performer.id, { failedAttempts: 0, lockedUntil: null });
    await startSession(res, performer.id);
    res.json(performerView(performer));
  });

  app.post("/api/control/logout", async (req, res) => {
    noStore(res);
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await getRemoteStore().deleteSession(sha256(token));
    setSessionCookie(res, null);
    res.json({ ok: true });
  });

  app.get("/api/control/me", async (req, res) => {
    noStore(res);
    const performer = await currentPerformer(req);
    if (!performer) return res.status(401).json({ message: "Not logged in" });
    res.json(performerView(performer));
  });

  const settings = z.object({
    codeWord: z
      .string()
      .trim()
      .toLowerCase()
      .regex(new RegExp("^[\\p{L}\\p{N}]{2,20}$", "u"))
      .nullable()
      .optional(),
    timeLimitSeconds: z.union(TIME_LIMITS.map(n => z.literal(n)) as unknown as [z.ZodLiteral<number>, z.ZodLiteral<number>]).optional(),
  });

  app.post("/api/control/settings", async (req, res) => {
    noStore(res);
    const performer = await currentPerformer(req);
    if (!performer) return res.status(401).json({ message: "Not logged in" });
    const body = settings.safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Code word: one word, 2–20 letters or numbers." });
    try {
      const fields: Record<string, unknown> = {};
      if (body.data.codeWord !== undefined) fields.codeWord = body.data.codeWord || null;
      if (body.data.timeLimitSeconds !== undefined) fields.timeLimitSeconds = body.data.timeLimitSeconds;
      await getRemoteStore().updatePerformer(performer.id, fields);
      res.json(performerView((await getRemoteStore().getPerformerById(performer.id))!));
    } catch (error: any) {
      if (error?.code === "23505") return res.status(409).json({ message: "That code word is taken. Pick another." });
      console.error("Settings error:", error);
      res.status(500).json({ message: "Something went wrong" });
    }
  });

  /** New show link: the old link stops working and phones linked by it are unlinked. */
  app.post("/api/control/new-link", async (req, res) => {
    noStore(res);
    const performer = await currentPerformer(req);
    if (!performer) return res.status(401).json({ message: "Not logged in" });
    const s = getRemoteStore();
    await s.updatePerformer(performer.id, { showToken: randomToken() });
    await s.unlinkPerformerDevices(performer.id);
    res.json(performerView((await s.getPerformerById(performer.id))!));
  });

  /** Questions waiting for this performer (short polling from /control). */
  app.get("/api/control/pending", async (req, res) => {
    noStore(res);
    const performer = await currentPerformer(req);
    if (!performer) return res.status(401).json({ message: "Not logged in" });
    const s = getRemoteStore();
    void s.deleteExpiredQuestions();
    const now = Date.now();
    const pending = await s.getPendingQuestions(performer.id);
    res.json(
      pending.map(q => ({
        id: q.id,
        question: q.question,
        secondsLeft: Math.max(0, Math.round((q.expiresAt.getTime() - now) / 1000)),
      })),
    );
  });

  const answerBody = z.object({ id: z.number().int().positive(), answer: z.string().trim().min(1).max(200) });

  app.post("/api/control/answer", async (req, res) => {
    noStore(res);
    const performer = await currentPerformer(req);
    if (!performer) return res.status(401).json({ message: "Not logged in" });
    const body = answerBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Type an answer first." });
    const ok = await getRemoteStore().answerQuestion(body.data.id, performer.id, body.data.answer);
    if (!ok) return res.status(410).json({ message: "Too late: that question has timed out." });
    res.json({ ok: true });
  });

  /** A show phone opened the private show link. */
  app.post("/api/remote/link", async (req, res) => {
    noStore(res);
    const key = req.get("X-Device-Key");
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    if (!key || !/^[A-Za-z0-9-]{32,128}$/.test(key) || !token) return res.status(400).json({ ok: false });
    const performer = await getRemoteStore().getPerformerByShowToken(token);
    if (!performer) return res.status(404).json({ ok: false });
    await getRemoteStore().linkDevice(sha256(key), performer.id, true);
    res.json({ ok: true });
  });
}
