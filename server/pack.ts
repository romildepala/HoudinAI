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
 * random secret from the PACK_TOKEN environment variable or, failing that,
 * the git-ignored file server/pack/.token. There is no default: if neither
 * is set, or the token is shorter than 32 characters, every pack URL is a 404.
 *
 * The Stripe Payment Link redirects buyers to that URL after payment and the
 * Stripe receipt repeats it.
 */
const PACK_DIR = path.resolve(process.cwd(), "server", "pack");
const PDF_NAME = "houdinai-performer-pack.pdf";

const MIN_TOKEN_LENGTH = 32;
let cachedToken: string | null | undefined;

/** Read the pack token once: env var first, then server/pack/.token. */
function packToken(): string | null {
  if (cachedToken !== undefined) return cachedToken;
  let token = process.env.PACK_TOKEN?.trim() || "";
  if (!token) {
    try {
      token = fs.readFileSync(path.join(PACK_DIR, ".token"), "utf8").trim();
    } catch {
      token = "";
    }
  }
  cachedToken = token.length >= MIN_TOKEN_LENGTH ? token : null;
  if (!cachedToken) console.warn("Performer Pack disabled: no PACK_TOKEN (env or server/pack/.token).");
  return cachedToken;
}

function tokenMatches(candidate: string): boolean {
  const token = packToken();
  if (!token) return false;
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
  packToken(); // read (and log if missing) at startup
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
