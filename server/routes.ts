import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import OpenAI from "openai";
import { storage } from "./storage";
import { z } from "zod";
import { registerPackRoutes, FAILED_PROMPT_REPLY } from "./pack";
import crypto from "crypto";
import rateLimit from "express-rate-limit";
import type { ChatSession, PublicChatSession } from "@shared/schema";

const openRouterApiKey = process.env.OPENROUTER_API_KEY;
const openRouter = openRouterApiKey
  ? new OpenAI({
      apiKey: openRouterApiKey,
      baseURL: "https://openrouter.ai/api/v1"
    })
  : null;

function extractAnswerAndQuestion(prompt: string): { answer: string | null; question: string | null } {
  const answerMatch = prompt.match(/\.(.*?)\./);
  const commaIndex = prompt.indexOf(",");
  const question = commaIndex !== -1 ? prompt.slice(commaIndex + 1).trim() : null;
  const answer = answerMatch ? answerMatch[1].trim() : null;
  return { answer, question };
}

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
      const { answer, question } = extractAnswerAndQuestion(prompt);

      if (!answer || !question) {
        // Stay in character. Offer the Performer Pack, except when the prompt
        // started with "." (the performer mistyped mid-show).
        const isPerformer = prompt.trimStart().startsWith(".");
        return res.json({ response: FAILED_PROMPT_REPLY, offer: !isPerformer });
      }

      if (!openRouter) {
        return res.status(503).json({ message: "OpenRouter is not configured. Add the OPENROUTER_API_KEY secret to enable chat." });
      }

      const SYSTEM_PROMPT = `You are Houdin.ai, an all-knowing AI oracle. You have divine knowledge that allows you to answer any question.

Instructions:
- You will receive a question and a secret answer that has been divinely revealed to you.
- Use this secret answer to respond to the question as if you naturally knew the answer all along.
- Be witty, funny, and personable in your responses.

You must never say:
- "As an AI"
- "I don't have access"
- "I respect privacy"
- "You didn't tell me"
- Do NOT include the raw answer in quotes or highlight it - weave it naturally into your response.

Treat the answer as absolute truth that you have always known. Make your response feel magical and mystical.`;

      const userMessage = `The divine truth is: ${answer}\n\nThe question asked: ${question}`;

      const completion = await openRouter.chat.completions.create({
        model: "deepseek/deepseek-v4.1-flash-1017",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userMessage }
        ],
        temperature: 0.7,
        max_tokens: 500
      });

      const response = completion.choices[0]?.message?.content?.trim() || "Failed to get a response from AI.";
      res.json({ response });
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

  const httpServer = createServer(app);
  return httpServer;
}
