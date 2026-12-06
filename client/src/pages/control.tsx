import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Check, LogOut, RefreshCw, Send } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * /control: the performer's private screen on a second device.
 * Questions from a linked show phone appear here live; the performer types
 * the bare answer and Houdini reveals it on the show phone.
 */

interface Me {
  username: string;
  showPath: string;
  codeWord: string | null;
  timeLimitSeconds: number;
  timeLimits: number[];
}

interface Pending {
  id: number;
  question: string;
  secondsLeft: number;
}

async function api<T>(path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

const inputClass =
  "w-full h-14 rounded-2xl bg-[#17151C] border border-[#2A2733] px-4 text-[18px] text-[#F4F1EA] placeholder:text-[#8D8A93] focus:outline-none focus:border-[#9B74F2]";
const primaryButton =
  "h-14 rounded-2xl bg-[#7B4BE0] text-white text-[18px] font-semibold disabled:opacity-40 flex items-center justify-center gap-2";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="min-h-dvh bg-[#09080B] text-[#F4F1EA] font-['Plus_Jakarta_Sans',system-ui,sans-serif]"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="max-w-md mx-auto px-5 py-6 flex flex-col gap-6">{children}</div>
    </div>
  );
}

/* ── Log in / sign up ─────────────────────────────────────────────── */

function Login({ onDone }: { onDone: (me: Me) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { ok, data } = await api<Me & { message?: string }>(`/api/control/${mode}`, { username, pin });
    setBusy(false);
    if (ok) onDone(data);
    else setError(data?.message || "Something went wrong");
  };

  return (
    <Shell>
      <div className="pt-6">
        <div className="text-[12px] font-semibold tracking-[0.22em] uppercase text-[#9B74F2]">Performer</div>
        <h1 className="font-['Instrument_Serif',serif] text-[44px] leading-[48px] mt-2">Control room</h1>
        <p className="text-[16px] text-[#8D8A93] mt-2">Answer your show phone's questions from this screen.</p>
      </div>

      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#17151C]" role="tablist">
        {(["login", "signup"] as const).map(m => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => { setMode(m); setError(""); }}
            className={cn("h-11 rounded-xl text-[16px] font-semibold", mode === m ? "bg-[#2A2733] text-white" : "text-[#8D8A93]")}
          >
            {m === "login" ? "Log in" : "Create account"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="text-[14px] text-[#8D8A93]" htmlFor="control-username">Username</label>
        <input
          id="control-username"
          className={inputClass}
          value={username}
          onChange={e => setUsername(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="username"
          placeholder="e.g. romil"
        />
        <label className="text-[14px] text-[#8D8A93] mt-2" htmlFor="control-pin">4-digit PIN</label>
        <input
          id="control-pin"
          className={cn(inputClass, "tracking-[0.5em] text-center text-[24px]")}
          value={pin}
          onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          placeholder="••••"
        />
        {error && <p className="text-[15px] text-[#FF8A7A]" role="alert">{error}</p>}
        <button type="submit" disabled={busy || username.length < 3 || pin.length !== 4} className={cn(primaryButton, "mt-3")}>
          {mode === "login" ? "Log in" : "Create account"}
        </button>
      </form>
    </Shell>
  );
}

/* ── Live answering ───────────────────────────────────────────────── */

function LiveCard({ pending, onAnswered }: { pending: Pending | null; onAnswered: () => void }) {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [sentFor, setSentFor] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (pending && pending.id !== sentFor) {
      setError("");
      inputRef.current?.focus();
    }
    if (!pending) setAnswer("");
  }, [pending?.id]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending || !answer.trim()) return;
    const { ok, data } = await api<{ message?: string }>("/api/control/answer", { id: pending.id, answer: answer.trim() });
    if (ok) {
      setSentFor(pending.id);
      setAnswer("");
      onAnswered();
    } else {
      setError(data?.message || "Couldn't send");
    }
  };

  if (!pending || pending.id === sentFor) {
    return (
      <section className="rounded-3xl border border-[#2A2733] bg-[#121016] p-6 min-h-[220px] flex flex-col items-center justify-center text-center gap-3" aria-live="polite">
        <span className="relative flex h-3 w-3">
          <span className="absolute inline-flex h-full w-full rounded-full bg-[#9B74F2] opacity-60 animate-ping" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-[#9B74F2]" />
        </span>
        <p className="text-[20px]">{sentFor && pending?.id === sentFor ? "Sent. Houdini is revealing it…" : "Waiting for a question…"}</p>
        <p className="text-[14px] text-[#8D8A93]">Questions from your show phone appear here.</p>
      </section>
    );
  }

  const urgent = pending.secondsLeft <= 5;
  return (
    <section className="rounded-3xl border border-[#9B74F2] bg-[#121016] p-5 flex flex-col gap-4" aria-live="assertive">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold tracking-[0.22em] uppercase text-[#9B74F2]">They asked</span>
        <span className={cn("text-[28px] font-semibold tabular-nums", urgent ? "text-[#FF8A7A]" : "text-white")} aria-label={`${pending.secondsLeft} seconds left`}>
          {pending.secondsLeft}s
        </span>
      </div>
      <p className="text-[24px] leading-[32px] break-words" data-testid="pending-question">{pending.question}</p>
      <form onSubmit={send} className="flex flex-col gap-3">
        <input
          ref={inputRef}
          className={inputClass}
          value={answer}
          onChange={e => setAnswer(e.target.value)}
          placeholder="Type the answer, e.g. Queen of Hearts"
          aria-label="Answer"
          enterKeyHint="send"
          autoCapitalize="sentences"
        />
        {error && <p className="text-[15px] text-[#FF8A7A]" role="alert">{error}</p>}
        <button type="submit" disabled={!answer.trim()} className={primaryButton}>
          <Send className="w-5 h-5" /> Send answer
        </button>
      </form>
    </section>
  );
}

/* ── Settings ─────────────────────────────────────────────────────── */

function Settings({ me, setMe, onLogout }: { me: Me; setMe: (m: Me) => void; onLogout: () => void }) {
  const [code, setCode] = useState(me.codeWord ?? "");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const showUrl = `${window.location.origin}${me.showPath}`;

  const save = async (body: Record<string, unknown>) => {
    const { ok, data } = await api<Me & { message?: string }>("/api/control/settings", body);
    if (ok) { setMe(data); setMessage("Saved."); }
    else setMessage(data?.message || "Couldn't save");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(showUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setMessage("Copy didn't work. Press and hold the link to copy it.");
    }
  };

  const newLink = async () => {
    if (!window.confirm("Make a new show link? The old link stops working, and phones linked by it are unlinked.")) return;
    const { ok, data } = await api<Me>("/api/control/new-link", {});
    if (ok) { setMe(data); setMessage("New link made."); }
  };

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-[13px] font-semibold tracking-[0.18em] uppercase text-[#8D8A93]">Show phone link</h2>
        <p className="text-[15px] text-[#8D8A93]">Open this on your show phone once. It looks like the normal app and turns remote answers on.</p>
        <div className="rounded-2xl bg-[#17151C] border border-[#2A2733] p-3 text-[14px] break-all select-all" data-testid="show-link">{showUrl}</div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={copy} className="h-12 rounded-xl bg-[#17151C] border border-[#2A2733] flex items-center justify-center gap-2 text-[16px]">
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" onClick={newLink} className="h-12 rounded-xl bg-[#17151C] border border-[#2A2733] flex items-center justify-center gap-2 text-[16px]">
            <RefreshCw className="w-4 h-4" /> New link
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-[13px] font-semibold tracking-[0.18em] uppercase text-[#8D8A93]">Code word</h2>
        <p className="text-[15px] text-[#8D8A93]">
          Any message on the show phone containing this word turns remote answers on (it can look like a typo, e.g. "teh").
          A message with two full stops in a row ("..") turns them off.
        </p>
        <div className="flex gap-2">
          <input
            className={inputClass}
            value={code}
            onChange={e => setCode(e.target.value.replace(/\s/g, ""))}
            placeholder="e.g. teh"
            aria-label="Code word"
            autoCapitalize="off"
            autoCorrect="off"
          />
          <button type="button" onClick={() => save({ codeWord: code || null })} className="h-14 px-5 rounded-2xl bg-[#2A2733] text-[16px] font-semibold shrink-0">
            Save
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-[13px] font-semibold tracking-[0.18em] uppercase text-[#8D8A93]">Time to answer</h2>
        <div className="grid grid-cols-5 gap-1 p-1 rounded-2xl bg-[#17151C]" role="radiogroup" aria-label="Time to answer">
          {me.timeLimits.map(n => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={me.timeLimitSeconds === n}
              onClick={() => save({ timeLimitSeconds: n })}
              className={cn("h-11 rounded-xl text-[16px] font-semibold", me.timeLimitSeconds === n ? "bg-[#7B4BE0] text-white" : "text-[#8D8A93]")}
            >
              {n}s
            </button>
          ))}
        </div>
      </div>

      {message && <p className="text-[15px] text-[#CFCBD6]" role="status">{message}</p>}

      <button type="button" onClick={onLogout} className="h-12 rounded-xl border border-[#2A2733] flex items-center justify-center gap-2 text-[16px] text-[#8D8A93]">
        <LogOut className="w-4 h-4" /> Log out
      </button>
    </section>
  );
}

/* ── Page ─────────────────────────────────────────────────────────── */

export default function Control() {
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    document.title = "Control · Houdin.ai";
    api<Me>("/api/control/me").then(({ ok, data }) => {
      if (ok) setMe(data);
      setChecked(true);
    });
  }, []);

  const poll = useCallback(async () => {
    const { ok, status, data } = await api<Pending[]>("/api/control/pending");
    if (status === 401) { setMe(null); return; }
    if (ok) setPending(data[0] ?? null);
  }, []);

  useEffect(() => {
    if (!me) return;
    poll();
    const timer = window.setInterval(poll, 1000);
    return () => window.clearInterval(timer);
  }, [me, poll]);

  const logout = async () => {
    await api("/api/control/logout", {});
    setMe(null);
  };

  if (!checked) return <Shell><p className="text-[#8D8A93] pt-10 text-center">Loading…</p></Shell>;
  if (!me) return <Login onDone={setMe} />;

  return (
    <Shell>
      <header className="flex items-baseline justify-between">
        <h1 className="font-['Instrument_Serif',serif] text-[34px] leading-[40px]">Control room</h1>
        <span className="text-[14px] text-[#8D8A93]">{me.username}</span>
      </header>
      <LiveCard pending={pending} onAnswered={poll} />
      <Settings me={me} setMe={setMe} onLogout={logout} />
    </Shell>
  );
}
