import { hashPin, verifyPin, containsCodeWord, containsRemoteOff, handleRemoteChat, setRemoteStore } from "../../server/remote.ts";
import { MemRemoteStore } from "../../server/remote-store.ts";
let pass = 0, fail = 0;
const check = (n: string, c: boolean, d = "") => { c ? pass++ : fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`); };
(async () => {
  const h = await hashPin("4821");
  check("PIN hash is salted scrypt, not the PIN", !h.includes("4821") && h.split(":").length === 2);
  check("right PIN verifies", await verifyPin("4821", h));
  check("wrong PIN fails", !(await verifyPin("4822", h)));
  check("two hashes of the same PIN differ (salt)", (await hashPin("4821")) !== h);
  check("code word found as a word", containsCodeWord("is teh dog happy", "teh"));
  check("code word case-insensitive", containsCodeWord("Teh dog", "teh"));
  check("code word not matched inside another word", !containsCodeWord("tehran is nice", "teh"));
  check('".." detected', containsRemoteOff("ok.. next"));
  check('single "." not detected', !containsRemoteOff("ok. next"));

  const s = new MemRemoteStore(); setRemoteStore(s);
  const p = await s.createPerformer({ username: "romil", pinHash: h, showToken: "tok" });
  await s.updatePerformer(p.id, { codeWord: "teh", timeLimitSeconds: 10 });
  const dev = "devicehash1";
  check("unlinked phone: no remote", (await handleRemoteChat("what card", dev)).kind === "none");
  check("code word links + turns on (answered normally)", (await handleRemoteChat("is teh weather nice", dev)).kind === "none" && (await s.getDevice(dev))?.remoteMode === true);
  // answer arrives
  const pending = handleRemoteChat("what card am I thinking of?", dev);
  await new Promise(r => setTimeout(r, 600));
  const q = (await s.getPendingQuestions(p.id))[0];
  check("question visible to its performer", q?.question === "what card am I thinking of?");
  check("other performer can't answer it", !(await s.answerQuestion(q.id, p.id + 999, "x")));
  await s.answerQuestion(q.id, p.id, "Queen of Hearts");
  const r = await pending;
  check("answer returned to the phone", r.kind === "answer" && (r as any).answer === "Queen of Hearts");
  check("question deleted after answering", (await s.getQuestion(q.id)) === undefined);
  // timeout
  await s.updatePerformer(p.id, { timeLimitSeconds: 1 as any });
  const t0 = Date.now(); const r2 = await handleRemoteChat("which number?", dev);
  check("no answer -> timeout after the limit", r2.kind === "timeout" && Date.now() - t0 >= 900, `${Date.now() - t0} ms`);
  check("timed-out question deleted", (await s.getPendingQuestions(p.id)).length === 0);
  // off
  check('".." turns remote off (answered normally)', (await handleRemoteChat("thanks.. bye", dev)).kind === "none" && (await s.getDevice(dev))?.remoteMode === false);
  check("after off, questions are not sent to /control", (await handleRemoteChat("what card?", dev)).kind === "none");
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
})();
