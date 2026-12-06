// Test proxy for the simulator: logs every /api/chat prompt exactly as the
// server would receive it, answers valid tricks with a fake reply (no AI),
// and forwards everything else to the local Houdin.ai build on :5099.
const http = require("http");
const fs = require("fs");
const LOG = process.argv[2];
const prompts = [];
const sessions = [];
http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/__setup") {
    // Reset this browser's app settings, then open the app.
    const look = url.searchParams.get("look") === "miracal" ? "miracal" : "houdin";
    const show = url.searchParams.get("show") === "1";
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end(`<!doctype html><script>localStorage.clear();localStorage.setItem("houdinai_look","${look}");localStorage.setItem("houdinai_show_mode","${show}");location.replace("/");</script>`);
  }
  if (url.pathname === "/__prompts") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(prompts));
  }
  if (url.pathname === "/__reset") { prompts.length = 0; sessions.length = 0; res.writeHead(200); return res.end("ok"); }
  // Chat history in memory (no database locally), so saving a chat succeeds.
  if (url.pathname.startsWith("/api/sessions")) {
    let body = "";
    req.on("data", c => (body += c));
    req.on("end", () => {
      const now = new Date().toISOString();
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.method === "GET") return res.end(JSON.stringify(sessions));
      const data = body ? JSON.parse(body) : {};
      if (req.method === "POST") { const sess = { id: sessions.length + 1, createdAt: now, updatedAt: now, ...data }; sessions.unshift(sess); return res.end(JSON.stringify(sess)); }
      if (req.method === "PUT") { const id = +url.pathname.split("/").pop(); const sess = sessions.find(x => x.id === id) || {}; Object.assign(sess, data, { updatedAt: now }); return res.end(JSON.stringify(sess)); }
      return res.end("{}");
    });
    return;
  }
  if (req.method === "POST" && req.url === "/api/chat") {
    let body = "";
    req.on("data", c => (body += c));
    req.on("end", () => {
      const data = JSON.parse(body || "{}");
      prompts.push(data.prompt);
      fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), prompt: data.prompt, look: data.look, showMode: data.showMode }) + "\n");
      const m = (data.prompt || "").match(/\.(.*?)\./);
      const comma = (data.prompt || "").indexOf(",");
      if (m && m[1].trim() && comma !== -1) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ response: `I can see it clearly now. It's ${m[1].trim()}.` }));
      }
      forward(req, res, body);
    });
    return;
  }
  let body = "";
  req.on("data", c => (body += c));
  req.on("end", () => forward(req, res, body));
}).listen(5098, () => console.log("proxy on 5098"));

function forward(req, res, body) {
  const p = http.request({ host: "127.0.0.1", port: 5099, path: req.url, method: req.method, headers: req.headers }, r => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  p.on("error", e => { res.writeHead(502); res.end(String(e)); });
  p.end(body);
}
