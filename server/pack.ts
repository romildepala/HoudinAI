import type { Express, Request, Response } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";

export const FAILED_PROMPT_REPLY = "Houdini only answers those who know the incantation.";

/**
 * Paid Performer Pack delivery.
 *
 * The pack lives in server/pack/ and is never part of the client bundle. It
 * is served only at /pack/access/<PACK_TOKEN>, where PACK_TOKEN is a long
 * random secret set in the environment (Replit Secrets). There is no default:
 * if PACK_TOKEN is unset or too short, every pack URL is a 404.
 *
 * The Stripe Payment Link redirects buyers to that URL after payment and the
 * Stripe receipt repeats it.
 */
const PACK_DIR = path.resolve(process.cwd(), "server", "pack");
const PDF_NAME = "houdinai-performer-pack.pdf";

function tokenMatches(candidate: string): boolean {
  const token = process.env.PACK_TOKEN;
  if (!token || token.length < 24) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function privateHeaders(res: Response) {
  res.set({
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  });
}

export function registerPackRoutes(app: Express) {
  app.get("/pack/access/:token", (req: Request, res: Response) => {
    if (!tokenMatches(req.params.token)) return res.status(404).send("Not found");
    privateHeaders(res);
    const html = fs
      .readFileSync(path.join(PACK_DIR, "pack.html"), "utf8")
      .replaceAll("{{PDF_URL}}", `/pack/access/${req.params.token}/${PDF_NAME}`);
    res.type("html").send(html);
  });

  app.get(`/pack/access/:token/${PDF_NAME}`, (req: Request, res: Response) => {
    if (!tokenMatches(req.params.token)) return res.status(404).send("Not found");
    privateHeaders(res);
    res.download(path.join(PACK_DIR, PDF_NAME), "Houdin.ai Performer Pack.pdf");
  });
}
