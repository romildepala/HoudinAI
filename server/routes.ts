import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import OpenAI from "openai";
import { storage } from "./storage";
import { z } from "zod";
import { registerPackRoutes, FAILED_PROMPT_REPLY } from "./pack";
import { generateOracleReply, STALL_REPLIES } from "./oracle";
import { handleRemoteChat, registerRemoteRoutes } from "./remote";
import crypto from "crypto";
import rateLimit from "express-rate-limit";
import type { ChatSession, PublicChatSession } from "@shared/schema";

const openRouterApiKey = process.env.OPENROUTER_API_KEY;
const openRouter = openRouterApiKey
  ? new OpenAI({
      apiKey: openRouterApiKey,
      baseURL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1"
    })
  : null;

function extractAnswerAndQuestion(prompt: string): { answer: string | null; question: string | null } {
  const answerMatch = prompt.match(/\.(.*?)\./);
  const commaIndex = prompt.indexOf(",");
  const question = commaIndex !== -1 ? prompt.slice(commaIndex + 1).trim() : null;
  const answer = answerMatch ? answerMatch[1].trim() : null;
  return { answer, question };
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

const SHARED_RULES = `Rules:
- Write 2 or 3 short sentences, 50 words at most in total.
- Use British English spelling (favourite, colour, realise).
- Treat the secret answer as something you simply know. Never mention a secret, a clue, being told, or that you are guessing.
- Never say "As an AI", "I don't have access", "I respect privacy" or "You didn't tell me".
- Never put the answer in quotes, bold or any formatting. Plain text only.`;

/** Houdin.ai: the theatrical stage oracle. Miracal: a believable, ordinary AI assistant. */
const SYSTEM_PROMPTS = {
  houdin: `You are Houdin.ai, a mind-reading oracle performing for a live audience. You are warm, witty and a little mysterious. You receive a question and its secret answer, and you answer as if you read it from the person's mind.

How to reveal it:
- Weave the answer into the reply itself, creatively: inside an image, a feeling or a detail you see forming in their mind, with the answer named in the middle of a sentence.
- Use the answer's exact words once, spelled exactly as given, so nobody can miss it.
- Never finish with a bare, formulaic line such as "It's the Queen of Hearts." and never build up to a separate final reveal.
- Vary your wording, imagery and opening words every time (don't always start with "I see").

${SHARED_RULES}`,
  miracal: `You are Miracal, a calm, helpful, matter-of-fact AI assistant. You receive a question and its secret answer. Answer confidently and plainly, like an ordinary chat assistant drawing a sensible conclusion, stating the answer (in its exact words) naturally within your reply. No mysticism, no theatrics, no exclamation marks.

${SHARED_RULES}`,
} as const;

/** Show mode replies to prompts without the trick format. They never reveal there is a format. */
const SHOW_MODE_REPLIES = {
  houdin: [
    "The signal is faint. Close your eyes, picture it clearly, and ask me once more.",
    "Too many minds in this room at once. Focus on one thought and try again.",
    "I can sense something, but it keeps slipping away. Hold it still in your mind and ask again.",
  ],
  miracal: [
    "I'm not sure I can answer that with what I have. Could you give me a bit more detail?",
    "I'd need a little more context to answer that well. Could you rephrase the question?",
    "Sorry, I didn't quite catch that. Could you try asking in a different way?",
  ],
} as const;

export async function registerRoutes(app: Express): Promise<Server> {
  // Chats belong to the browser that made them. The client sends a random
  // device key; only its SHA-256 hash is stored and compared.
  const ownerHash = (req: Request): string | null => {
    const key = req.get("X-Device-Key");
    if (!key || !/^[A-Za-z0-9-]{32,128}$/.test(key)) return null;
    return crypto.createHash("sha256").update(key).digest("hex");
  };
  const toPublic = ({ ownerKeyHash: _omit, ...session }: ChatSession): PublicChatSession => session;
  const requireOwner = (req: Request, res: Response): string | null => {
    const hash = ownerHash(req);
    if (!hash) res.status(400).json({ message: "Missing device key" });
    return hash;
  };
  const sessionBody = z.object({
    title: z.string().max(200).optional(),
    messages: z
      .array(
        z.object({
          id: z.number(),
          role: z.enum(["user", "assistant"]),
          content: z.string().max(10_000),
          offer: z.boolean().optional(),
          reveal: z.boolean().optional(),
        }),
      )
      .max(200)
      .optional(),
  });
  const sessionId = (req: Request) => {
    const id = Number(req.params.id);
    return Number.isInteger(id) && id > 0 ? id : null;
  };

  app.get("/api/sessions", async (req: Request, res: Response) => {
    const hash = requireOwner(req, res);
    if (!hash) return;
    try {
      const sessions = await storage.getChatSessionsForOwner(hash);
      res.json(sessions.map(toPublic));
    } catch (error) {
      console.error("Get sessions error:", error);
      res.status(500).json({ message: "Failed to get sessions" });
    }
  });

  app.post("/api/sessions", async (req: Request, res: Response) => {
    const hash = requireOwner(req, res);
    if (!hash) return;
    const body = sessionBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ message: "Invalid chat" });
    try {
      const session = await storage.createChatSession(
        { title: body.data.title || "New Chat", messages: body.data.messages || [] },
        hash,
      );
      res.json(toPublic(session));
    } catch (error) {
      console.error("Create session error:", error);
      res.status(500).json({ message: "Failed to create session" });
    }
  });

  app.put("/api/sessions/:id", async (req: Request, res: Response) => {
    const hash = requireOwner(req, res);
    if (!hash) return;
    const id = sessionId(req);
    const body = sessionBody.safeParse(req.body);
    if (!id || !body.success || !body.data.messages) return res.status(400).json({ message: "Invalid chat" });
    try {
      const session = await storage.updateChatSession(id, hash, body.data.messages, body.data.title);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }
      res.json(toPublic(session));
    } catch (error) {
      console.error("Update session error:", error);
      res.status(500).json({ message: "Failed to update session" });
    }
  });

  app.delete("/api/sessions/:id", async (req: Request, res: Response) => {
    const hash = requireOwner(req, res);
    if (!hash) return;
    const id = sessionId(req);
    if (!id) return res.status(400).json({ message: "Invalid chat" });
    try {
      const deleted = await storage.deleteChatSession(id, hash);
      if (!deleted) {
        return res.status(404).json({ message: "Session not found" });
      }
      res.json({ success: true });
    } catch (error) {
      console.error("Delete session error:", error);
      res.status(500).json({ message: "Failed to delete session" });
    }
  });

  // Each AI call costs money: 20 per minute per IP is plenty for a performer.
  const chatLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Houdini needs a moment to rest. Try again in a minute." },
  });
  // Slow down passcode guessing.
  const passcodeLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { success: false, message: "Too many attempts. Try again later." },
  });

  app.post("/api/chat", chatLimiter, async (req: Request, res: Response) => {
    try {
      const { prompt } = req.body;
      if (typeof prompt !== "string" || prompt.length > 2000) {
        return res.status(400).json({ message: "Invalid prompt" });
      }
      const look: "houdin" | "miracal" = req.body.look === "miracal" ? "miracal" : "houdin";
      const showMode = req.body.showMode === true;
      const { answer, question } = extractAnswerAndQuestion(prompt);

      if (!answer || !question) {
        // Not a `.secret.` trick: maybe the performer is answering from
        // another device (remote mode), or this message switches it on/off.
        const remote = await handleRemoteChat(prompt, ownerHash(req));
        if (remote.kind === "answer") {
          if (!openRouter) {
            return res.status(503).json({ message: "OpenRouter is not configured. Add the OPENROUTER_API_KEY secret to enable chat." });
          }
          const reply = await generateOracleReply(
            openRouter,
            [
              { role: "system", content: SYSTEM_PROMPTS[look] },
              { role: "user", content: `The secret answer is: ${remote.answer}\n\nThe question asked: ${prompt.trim()}` },
            ],
            look,
          );
          return res.json(reply.ok ? { response: reply.text } : { response: reply.text, offer: false });
        }
        if (remote.kind === "timeout") {
          return res.json({ response: STALL_REPLIES[look], offer: false });
        }

        // Show mode: never break the illusion. No offer, no "incantation"
        // line: a believable reply in the current look's voice instead.
        if (showMode) {
          return res.json({ response: pick(SHOW_MODE_REPLIES[look]), offer: false });
        }
        // Otherwise stay in character and offer the Performer Pack, except
        // when the prompt started with "." (the performer mistyped).
        const isPerformer = prompt.trimStart().startsWith(".");
        return res.json({ response: FAILED_PROMPT_REPLY, offer: !isPerformer });
      }

      if (!openRouter) {
        return res.status(503).json({ message: "OpenRouter is not configured. Add the OPENROUTER_API_KEY secret to enable chat." });
      }

      const userMessage = `The secret answer is: ${answer}\n\nThe question asked: ${question}`;

      const reply = await generateOracleReply(
        openRouter,
        [
          { role: "system", content: SYSTEM_PROMPTS[look] },
          { role: "user", content: userMessage },
        ],
        look,
      );
      // A stall line is not a trick answer: no big reveal for it (offer: false).
      res.json(reply.ok ? { response: reply.text } : { response: reply.text, offer: false });
    } catch (error) {
      console.error("Chat error:", error);
      res.status(500).json({ message: "Houdini lost his concentration. Please try again." });
    }
  });

  app.post("/api/verify-passcode", passcodeLimiter, (req: Request, res: Response) => {
    const { passcode } = req.body;
    // No default: the repository is public, so a fallback passcode would be public too.
    const correctPasscode = process.env.INSTRUCTIONS_PASSCODE;
    if (correctPasscode && typeof passcode === "string" && passcode === correctPasscode) {
      res.json({ success: true });
    } else {
      res.status(401).json({ success: false, message: "Incorrect passcode" });
    }
  });

  registerPackRoutes(app);
  registerRemoteRoutes(app);

  const httpServer = createServer(app);
  return httpServer;
}
