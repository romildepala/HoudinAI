import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";

const app = express();
app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: false }));

// Behind Replit's proxy: use the first X-Forwarded-For hop as the client IP (rate limiting).
app.set("trust proxy", 1);

// CORS: only houdin.ai (plus localhost in development). Same-origin requests
// from the app itself don't need CORS at all. Extra origins can be added with
// ALLOWED_ORIGINS (comma-separated).
const allowedOrigins = new Set([
  "https://houdin.ai",
  "https://www.houdin.ai",
  ...(process.env.ALLOWED_ORIGINS || "").split(",").map(o => o.trim()).filter(Boolean),
]);
const isDev = process.env.NODE_ENV !== "production";

app.use((req, res, next) => {
  const origin = req.get("Origin");
  const allowed =
    !!origin && (allowedOrigins.has(origin) || (isDev && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)));
  if (allowed) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, X-Device-Key");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(allowed ? 204 : 403);
  }
  next();
});

// Request logging: method, path, status and timing only. Response bodies are
// never logged (they contain volunteers' answers).
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    if (req.path.startsWith("/api")) {
      log(`${req.method} ${req.path} ${res.statusCode} in ${Date.now() - start}ms`);
    }
  });
  next();
});

(async () => {
  const server = await registerRoutes(app);

  // Setup development middleware first
  if (process.env.NODE_ENV !== "production") {
    await setupVite(app, server);
  }

  // Error handling middleware
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error("Error:", err);
    const status = err.status || err.statusCode || 500;
    // Never send internal error details to the browser.
    const message = status < 500 && err.expose ? err.message : "Something went wrong";
    res.status(status).json({ message });
  });

  // Only serve static files in production
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  }

  const port = Number(process.env.PORT) || 5000;
  server.listen(port, "0.0.0.0", () => {
    log(`Server running at http://0.0.0.0:${port}`);
  });
})().catch(err => {
  console.error('Server startup error:', err);
  process.exit(1);
});