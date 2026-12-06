// Fake OpenAI-compatible endpoint for local tests: answers "It's <secret>."
const http = require("http");
http.createServer((req, res) => {
  let body = "";
  req.on("data", c => (body += c));
  req.on("end", () => {
    const data = JSON.parse(body || "{}");
    const user = (data.messages || []).find(m => m.role === "user")?.content || "";
    const secret = (user.match(/The secret answer is: (.*)/) || [])[1] || "something";
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ id: "x", object: "chat.completion", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: `I can see it clearly now. It's ${secret.trim()}.` } }] }));
  });
}).listen(5097, () => console.log("fake ai on 5097"));
