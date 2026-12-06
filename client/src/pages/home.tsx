import { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { sendMessage } from "@/lib/openai";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import {
  ArrowRight,
  ArrowUp,
  BookLock,
  Check,
  ChevronDown,
  Copy,
  Plus,
  RotateCcw,
  Search,
  Square,
  SquarePen,
  Trash2,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { type Look, LOOKS, useClearedBefore, useHideHistory, useLook, useShowMode } from "@/lib/look";
import { track } from "@/lib/analytics";
import { actualToDisplay, diffPromptEdit, displayToActual, editTouchesMask, isSecretLocked, isTypingSecret, maskPrompt, splitReveal, stripMaskPhrase } from "@/lib/trick";

interface Message {
  id: number;
  role: "user" | "assistant";
  content: string;
  offer?: boolean;
  reveal?: boolean;
}

interface ChatSession {
  id: number;
  title: string;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
}

const LONG_PRESS_MS = 2000;

const formatChatTitle = (text: string) => {
  const title = stripMaskPhrase(text) || text.trim();
  return title.slice(0, 40) + (title.length > 40 ? "..." : "");
};

const getSessionDisplayTitle = (session: ChatSession) => {
  const firstUserMessage = session.messages?.find(message => message.role === "user");
  return firstUserMessage ? formatChatTitle(firstUserMessage.content) : session.title;
};

function dayGroup(dateString: string): "Today" | "Yesterday" | "Earlier" {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "Earlier";
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  if (date >= startOfToday) return "Today";
  if (date >= startOfYesterday) return "Yesterday";
  return "Earlier";
}

function TypeWriter({ text, onComplete }: { text: string; onComplete?: () => void }) {
  const [displayedText, setDisplayedText] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    if (currentIndex < text.length) {
      const timeout = setTimeout(() => {
        setDisplayedText(prev => prev + text[currentIndex]);
        setCurrentIndex(prev => prev + 1);
      }, 15);
      return () => clearTimeout(timeout);
    } else if (onComplete) {
      onComplete();
    }
  }, [currentIndex, text, onComplete]);

  useEffect(() => {
    setDisplayedText("");
    setCurrentIndex(0);
  }, [text]);

  return <>{displayedText}</>;
}

/* ── Brand marks ───────────────────────────────────── */

function MiracalGlyph({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <circle cx="22" cy="22" r="19" stroke="currentColor" strokeWidth="3" />
      <circle cx="22" cy="27" r="7" fill="currentColor" />
    </svg>
  );
}

function HoudinWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display", className)}>
      Houdin<span className="text-lk-accent-text">.</span>ai
    </span>
  );
}

/* ── Long-press (hidden look switcher) ─────────────── */

function useLongPress(onLongPress: () => void, ms = LONG_PRESS_MS) {
  const timer = useRef<number | null>(null);

  const clear = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => clear, []);

  return {
    onPointerDown: () => {
      clear();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        if (navigator.vibrate) navigator.vibrate(15);
        onLongPress();
      }, ms);
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

/* ── Look switcher sheet ───────────────────────────── */

function LookCard({
  look,
  selected,
  onSelect,
}: {
  look: Look;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex-1 flex flex-col gap-2.5 p-2.5 rounded-[20px] border-2 text-left transition-colors",
        selected ? "border-lk-accent-text" : "border-lk-line",
      )}
    >
      {look === "miracal" ? (
        <div className="h-[120px] rounded-xl bg-white border border-[#E5E5E5] flex flex-col items-center justify-center gap-2 p-2.5 text-[#0D0D0D]">
          <MiracalGlyph size={20} />
          <div className="w-[70px] h-1.5 rounded-full bg-[#0D0D0D]" />
          <div className="w-full h-[18px] rounded-full bg-[#F2F2F2]" />
        </div>
      ) : (
        <div
          className="h-[120px] rounded-xl flex flex-col items-center justify-center gap-2 p-2.5"
          style={{ backgroundImage: "radial-gradient(circle at 50% 30%, #3A2370 0%, #09080B 70%)" }}
        >
          <span className="font-['Instrument_Serif'] text-lg text-[#F4F1EA]">
            Houdin<span className="text-[#A07BFF]">.</span>ai
          </span>
          <div className="w-full h-[18px] rounded-full bg-[#1C1923] border border-[#2A2733]" />
        </div>
      )}
      <div className="flex items-center justify-between px-1">
        <span className="text-[17px] font-semibold">{LOOKS[look].label}</span>
        <span
          className={cn(
            "w-[22px] h-[22px] rounded-full flex items-center justify-center",
            selected ? "bg-lk-accent text-lk-accent-fg" : "border-2 border-lk-line-strong",
          )}
        >
          {selected && <Check className="w-3 h-3" strokeWidth={3.5} />}
        </span>
      </div>
    </button>
  );
}

/* ── The reveal (Houdin.ai look): the last sentence, big, in the serif ── */

function HoudinReveal({ content }: { content: string }) {
  const { body, reveal } = splitReveal(content);
  return (
    <>
      {body && (
        <p className="text-[19px] leading-[29px] whitespace-pre-wrap break-words text-lk-fg-soft">{body}</p>
      )}
      {reveal && (
        <div
          className="mt-2 py-4 pl-5 pr-2 border-l-2 border-lk-accent"
          style={{ backgroundImage: "linear-gradient(90deg, rgba(123,75,224,0.16) 0%, rgba(123,75,224,0) 85%)" }}
        >
          <p className="font-display text-[34px] leading-[40px] tracking-[-0.01em] text-lk-fg break-words">{reveal}</p>
        </div>
      )}
    </>
  );
}

/* ── Performer Pack offer (shown under the failed-prompt reply) ── */

function PackOffer({ isHoudin }: { isHoudin: boolean }) {
  return (
    <Link
      href="/pack"
      onClick={() => track("pack_offer_clicked")}
      className={cn(
        "mt-1 flex items-center gap-4 rounded-2xl border p-4 pr-3 no-underline transition-colors",
        isHoudin
          ? "border-lk-line bg-lk-surface hover:border-lk-accent-text"
          : "border-lk-line bg-lk-bg hover:bg-lk-surface",
      )}
    >
      <div className="flex-1 min-w-0">
        <div
          className={cn(
            "text-[12px] font-semibold uppercase tracking-[0.2em]",
            isHoudin ? "text-lk-accent-text" : "text-lk-muted",
          )}
        >
          Learn the secret
        </div>
        <div className={cn("text-lk-fg", isHoudin ? "font-display text-[26px] leading-8" : "text-[18px] font-semibold mt-0.5")}>
          Houdin.ai Performer Pack
        </div>
        <div className="text-[15px] text-lk-muted mt-0.5">Scripts, routines and the method · £9.99</div>
      </div>
      <span className="w-11 h-11 shrink-0 rounded-full bg-lk-accent text-lk-accent-fg flex items-center justify-center">
        <ArrowRight className="w-5 h-5" />
      </span>
    </Link>
  );
}

/* ── Page ──────────────────────────────────────────── */

export default function Home() {
  const [, setLocation] = useLocation();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const cursorPositionRef = useRef<number | null>(null);

  const [look, setLook] = useLook();
  const [hideHistory, setHideHistory] = useHideHistory();
  const [clearedBefore, setClearedBefore] = useClearedBefore();
  const [showMode, setShowMode] = useShowMode();
  /** The prompt that was sent, so it can be put back if sending fails. */
  const sentPromptRef = useRef<string | null>(null);

  const [actualPrompt, setActualPrompt] = useState("");
  const [currentSessionId, setCurrentSessionId] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lookSheetOpen, setLookSheetOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [typingMessageId, setTypingMessageId] = useState<number | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<Message | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const displayPrompt = useMemo(() => maskPrompt(actualPrompt), [actualPrompt]);
  const isUnlocked = isSecretLocked(actualPrompt);
  /* Keyboard help (autocorrect, predictive text, auto-capitalise). Keys
     that edit the hidden secret are handled by the app (see handleKeyDown),
     so the keyboard can never "correct" the masked words; everything else is
     typed natively and gets normal autocorrect. The attributes are also
     switched off while the secret is typed, as a second guard for keyboards
     that apply them live. Tested with the real iOS keyboard in the simulator. */
  const typingSecret = isTypingSecret(actualPrompt);
  const keyboardHelp = !typingSecret;
  const isHoudin = look === "houdin";

  const { toast } = useToast();
  const longPress = useLongPress(() => setLookSheetOpen(true));

  const { data: chatSessions = [] } = useQuery<ChatSession[]>({
    queryKey: ["/api/sessions"],
  });

  // "Clear all chats" hides chats in this browser only (see useClearedBefore).
  const visibleSessions = useMemo(
    () => chatSessions.filter(s => s.id > clearedBefore),
    [chatSessions, clearedBefore],
  );

  const currentSession = chatSessions.find(s => s.id === currentSessionId);
  const savedMessages = currentSession?.messages || [];
  const messages = pendingUserMessage ? [...savedMessages, pendingUserMessage] : savedMessages;

  useEffect(() => {
    if (messages.length === 0) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, typingMessageId]);

  const { mutate: deleteSession } = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/sessions/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
    },
  });

  /** One tap between volunteers: empty screen, empty composer. The chat is saved on first send. */
  const startNewChat = () => {
    setCurrentSessionId(null);
    setPendingUserMessage(null);
    setTypingMessageId(null);
    setActualPrompt("");
    setDrawerOpen(false);
  };

  const deleteChat = (sessionId: number) => {
    deleteSession(sessionId);
    if (currentSessionId === sessionId) setCurrentSessionId(null);
  };

  const clearAllChats = () => {
    const newestId = chatSessions.reduce((max, s) => Math.max(max, s.id), 0);
    setClearedBefore(newestId);
    startNewChat();
    setLookSheetOpen(false);
  };

  const { mutate: submitPrompt, isPending } = useMutation({
    mutationFn: async ({ userMsg, actualText, displayText }: { userMsg: Message; actualText: string; displayText: string }) => {
      // Never answer instantly: keep "Reading your mind…" (or Miracal's
      // "Thinking") on screen for a natural 4–6 s, measured from send. If the
      // AI takes longer than that, there's no extra wait.
      const minimumPause = 4000 + Math.random() * 2000;
      const sentAt = Date.now();
      const chatResponse = await sendMessage(actualText, { look, showMode });
      const waited = Date.now() - sentAt;
      if (waited < minimumPause) await new Promise(resolve => setTimeout(resolve, minimumPause - waited));
      // Analytics: outcome only, never any text.
      if (chatResponse.offer) track("trick_failed_prompt", { look });
      else if (!("offer" in chatResponse) && actualText.startsWith(".")) track("trick_success", { look });

      const assistantMessageId = Date.now() + 1;
      const assistantMessage: Message = {
        id: assistantMessageId,
        role: "assistant",
        content: chatResponse.response,
        ...(chatResponse.offer ? { offer: true } : {}),
        // Successful tricks (no "offer" field at all) get the big reveal.
        ...(!("offer" in chatResponse) ? { reveal: true } : {}),
      };
      const userMessage = userMsg;

      if (currentSessionId === null) {
        const title = formatChatTitle(displayText);
        const res = await apiRequest("POST", "/api/sessions", {
          title,
          messages: [userMessage, assistantMessage],
        });
        const session = await res.json();
        return { session, isNew: true, assistantMessageId };
      } else {
        const currentMessages = currentSession?.messages || [];
        const updatedMessages = [...currentMessages, userMessage, assistantMessage];
        const title = currentMessages.length === 0 ? formatChatTitle(displayText) : undefined;
        await apiRequest("PUT", `/api/sessions/${currentSessionId}`, {
          messages: updatedMessages,
          title,
        });
        return { isNew: false, assistantMessageId };
      }
    },
    onSuccess: result => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
      if (result.isNew && result.session) {
        setCurrentSessionId(result.session.id);
      }
      setPendingUserMessage(null);
      setTypingMessageId(result.assistantMessageId);
      sentPromptRef.current = null;
    },
    onError: error => {
      setPendingUserMessage(null);
      // Put the prompt back so it can be resent, unless something new was typed.
      const sent = sentPromptRef.current;
      sentPromptRef.current = null;
      if (sent) setActualPrompt(current => (current ? current : sent));
      // Never show raw server errors (status codes, JSON) on stage.
      const rateLimited = error instanceof Error && error.message.startsWith("429");
      toast({
        title: isHoudin ? "Houdini lost the connection" : "Something went wrong",
        description: rateLimited
          ? "Too many requests. Wait a minute and try again."
          : "Your message is still in the box. Try sending it again.",
      });
    },
  });

  /** Send a prompt. `text` lets a keyboard event send the prompt it just produced. */
  const handleSubmit = (text: string = actualPrompt) => {
    if (!text.trim() || isPending) return;
    const shown = maskPrompt(text);

    const userMessage: Message = {
      id: Date.now(),
      role: "user",
      content: shown,
    };
    setPendingUserMessage(userMessage);
    submitPrompt({ userMsg: userMessage, actualText: text, displayText: shown });
    // Clear the composer straight away, like a real chat app. This also
    // resets the header cue (18.74 / Miracal 2.0) for the next trick.
    sentPromptRef.current = text;
    setActualPrompt("");
  };

  /* ── Trick input ───────────────────────────────────
     The textarea shows the masked prompt; the real prompt lives in state.
     Every edit is applied to the real prompt and the textarea re-renders
     from it. Desktop keys are handled on keydown; everything else (Android
     and predictive keyboards, autocorrect, dictation, drag-and-drop) arrives
     as an input event and is recovered by diffing the textarea value. */

  /**
   * The real prompt, including any change the browser made to the box that
   * hasn't reached our state yet (some keyboards and automation insert text
   * without an input event). Used right before sending.
   */
  const promptFromBox = (textarea: HTMLTextAreaElement | null): string => {
    if (!textarea || textarea.value === displayPrompt) return actualPrompt;
    const edit = diffPromptEdit(displayPrompt, textarea.value, textarea.selectionEnd);
    if (!edit) return actualPrompt;
    const start = displayToActual(actualPrompt, edit.start);
    const end = displayToActual(actualPrompt, edit.end);
    return actualPrompt.slice(0, start) + edit.inserted.replace(/\n$/, "") + actualPrompt.slice(end);
  };

  const replacePromptSelection = (start: number, end: number, insertedText: string) => {
    const nextPrompt = actualPrompt.slice(0, start) + insertedText + actualPrompt.slice(end);
    cursorPositionRef.current = start + insertedText.length;
    setActualPrompt(nextPrompt);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Keys pressed while an IME/predictive composition is active are reported
    // through input events instead.
    if (e.nativeEvent.isComposing) return;

    const textarea = e.currentTarget;
    // Positions in the real prompt (the shown text can be a different length
    // once the secret is closed).
    const selStart = displayToActual(actualPrompt, textarea.selectionStart);
    const selEnd = displayToActual(actualPrompt, textarea.selectionEnd);
    const hasSelection = textarea.selectionStart !== textarea.selectionEnd;

    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) {
        if (!isPending) replacePromptSelection(selStart, selEnd, "\n");
      } else if (!isPending) {
        const text = promptFromBox(textarea);
        if (text.trim()) handleSubmit(text);
      }
      return;
    }

    // Outside the hidden secret, let the phone type natively so its own
    // autocorrect, predictive text and auto-capitalise work. The input event
    // (handlePromptChange) then mirrors the change into the real prompt.
    // Only keys that would change the masked part are handled by hand.
    const touchesMask =
      e.key === "Backspace"
        ? editTouchesMask(actualPrompt, hasSelection ? selStart : Math.max(0, selStart - 1), selEnd)
        : editTouchesMask(actualPrompt, selStart, selEnd);
    if (!touchesMask) return;

    if (e.key === "Backspace") {
      e.preventDefault();
      if (hasSelection) {
        replacePromptSelection(selStart, selEnd, "");
      } else if (selStart > 0) {
        replacePromptSelection(selStart - 1, selStart, "");
      }
      return;
    }

    if (e.key === "Delete") {
      e.preventDefault();
      if (hasSelection) {
        replacePromptSelection(selStart, selEnd, "");
      } else if (selStart < actualPrompt.length) {
        replacePromptSelection(selStart, selStart + 1, "");
      }
      return;
    }

    if (Array.from(e.key).length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      replacePromptSelection(selStart, selEnd, e.key);
      return;
    }
  };

  const handlePromptPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    const textarea = e.currentTarget;
    replacePromptSelection(
      displayToActual(actualPrompt, textarea.selectionStart),
      displayToActual(actualPrompt, textarea.selectionEnd),
      e.clipboardData.getData("text"),
    );
  };

  const handlePromptCut = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const textarea = e.currentTarget;
    if (textarea.selectionStart === textarea.selectionEnd) return;

    e.preventDefault();
    replacePromptSelection(
      displayToActual(actualPrompt, textarea.selectionStart),
      displayToActual(actualPrompt, textarea.selectionEnd),
      "",
    );
  };

  const handlePromptChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const textarea = e.target;
    const edit = diffPromptEdit(displayPrompt, textarea.value, textarea.selectionEnd);
    if (!edit) return;

    // The phone keyboard's return/send key arrives as a line break, sometimes
    // together with an autocorrection or suggestion in the same edit. Apply
    // the rest of the edit, then send, like Enter on desktop.
    if (edit.inserted.endsWith("\n")) {
      const start = displayToActual(actualPrompt, edit.start);
      const end = displayToActual(actualPrompt, edit.end);
      const next = actualPrompt.slice(0, start) + edit.inserted.slice(0, -1) + actualPrompt.slice(end);
      textarea.value = maskPrompt(next);
      if (next.trim() && !isPending) handleSubmit(next);
      else setActualPrompt(next);
      return;
    }

    replacePromptSelection(
      displayToActual(actualPrompt, edit.start),
      displayToActual(actualPrompt, edit.end),
      edit.inserted,
    );
  };

  /* Phone keyboards can send their return/send key as a "line break" input
     with no usable keydown. Catch it before it reaches the box and send. */
  const submitRef = useRef(handleSubmit);
  submitRef.current = handleSubmit;
  const promptFromBoxRef = useRef(promptFromBox);
  promptFromBoxRef.current = promptFromBox;
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const onBeforeInput = (e: InputEvent) => {
      if ((e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") && !e.isComposing) {
        e.preventDefault();
        submitRef.current(promptFromBoxRef.current(textarea));
      }
    };
    textarea.addEventListener("beforeinput", onBeforeInput);
    return () => textarea.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    if (cursorPositionRef.current !== null) {
      const pos = actualToDisplay(actualPrompt, cursorPositionRef.current);
      textarea.setSelectionRange(pos, pos);
      cursorPositionRef.current = null;
    }

    // Grow with the text, up to a few lines.
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  }, [displayPrompt]);

  const copyMessage = async (message: Message) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(id => (id === message.id ? null : id)), 1500);
    } catch {
      // Clipboard can be blocked; nothing else to do.
    }
  };

  /* ── History drawer ─────────────────────────────── */

  const filteredSessions = visibleSessions.filter(session =>
    getSessionDisplayTitle(session).toLowerCase().includes(search.trim().toLowerCase()),
  );

  const groupedSessions = (["Today", "Yesterday", "Earlier"] as const)
    .map(label => ({
      label,
      sessions: filteredSessions.filter(s => dayGroup(s.updatedAt || s.createdAt) === label),
    }))
    .filter(group => group.sessions.length > 0);

  const drawer = (
    <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
      <SheetContent
        side="left"
        data-ph-no-capture
        className="ph-no-capture w-[318px] max-w-[85vw] sm:max-w-[318px] p-0 bg-lk-drawer text-lk-fg border-r border-lk-line font-ui flex flex-col gap-0 [&>button:last-child]:hidden"
        style={{ paddingTop: "max(env(safe-area-inset-top), 16px)" }}
      >
        <SheetTitle className="sr-only">Chats</SheetTitle>
        <SheetDescription className="sr-only">Your previous chats</SheetDescription>

        <div className="flex items-center gap-2 pl-4 pr-3 pt-2">
          <label className="flex-1 h-11 rounded-xl bg-lk-surface flex items-center gap-2.5 px-3.5">
            <Search className="w-[18px] h-[18px] text-lk-muted shrink-0" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search"
              className="flex-1 min-w-0 bg-transparent text-[17px] text-lk-fg placeholder:text-lk-muted focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={startNewChat}
            aria-label="New chat"
            className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl hover:bg-lk-surface"
          >
            <SquarePen className="w-[22px] h-[22px]" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pt-4 pb-2">
          {hideHistory ? (
            <p className="text-lk-muted text-[15px] text-center py-10 px-6">Chat history is hidden.</p>
          ) : groupedSessions.length === 0 ? (
            <p className="text-lk-muted text-[15px] text-center py-10 px-6">
              {search ? "No chats match." : "No chats yet."}
            </p>
          ) : (
            groupedSessions.map(group => (
              <div key={group.label} className="pb-3">
                <div
                  className={cn(
                    "px-3 pt-2 pb-1.5",
                    isHoudin
                      ? "text-xs font-semibold uppercase tracking-[0.2em] text-lk-accent-text"
                      : "text-sm font-semibold text-lk-muted",
                  )}
                >
                  {group.label}
                </div>
                {group.sessions.map(session => (
                  <div
                    key={session.id}
                    className={cn(
                      "group flex items-center rounded-xl",
                      session.id === currentSessionId ? "bg-lk-row-active" : "hover:bg-lk-surface",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentSessionId(session.id);
                        setTypingMessageId(null);
                        setDrawerOpen(false);
                      }}
                      className={cn(
                        "flex-1 min-w-0 h-12 px-3 text-left text-[17px] truncate",
                        session.id === currentSessionId && "font-medium",
                      )}
                    >
                      {getSessionDisplayTitle(session)}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteChat(session.id)}
                      aria-label="Delete chat"
                      className="hidden md:flex w-11 h-11 shrink-0 items-center justify-center text-lk-muted opacity-0 group-hover:opacity-100 hover:text-lk-danger transition-opacity"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div
          className="border-t border-lk-line px-3 pt-2"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 12px)" }}
        >
          <p className="text-lk-muted text-xs text-center py-2">{isHoudin ? "by mvrxlabs" : "Miracal can make mistakes."}</p>
        </div>
      </SheetContent>
    </Sheet>
  );

  /* ── Look switcher sheet ────────────────────────── */

  const lookSheet = (
    <Sheet open={lookSheetOpen} onOpenChange={setLookSheetOpen}>
      <SheetContent
        side="bottom"
        className="bg-lk-drawer text-lk-fg border-t border-lk-line rounded-t-[28px] px-5 pt-2.5 font-ui flex flex-col gap-5 max-w-xl mx-auto [&>button:last-child]:hidden"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 28px)" }}
      >
        <div className="flex justify-center">
          <div className="w-10 h-[5px] rounded-full bg-lk-line-strong" />
        </div>
        <div className="flex flex-col gap-1">
          <SheetTitle
            className={cn(
              "text-lk-fg",
              isHoudin ? "font-display font-normal text-[30px] leading-9" : "text-[22px] font-semibold tracking-tight",
            )}
          >
            Look
          </SheetTitle>
          <SheetDescription className="sr-only">Performer settings</SheetDescription>
        </div>

        <div className="flex gap-3">
          <LookCard look="miracal" selected={look === "miracal"} onSelect={() => { if (look !== "miracal") track("look_switched", { look: "miracal" }); setLook("miracal"); }} />
          <LookCard look="houdin" selected={look === "houdin"} onSelect={() => { if (look !== "houdin") track("look_switched", { look: "houdin" }); setLook("houdin"); }} />
        </div>

        <div className="flex flex-col rounded-2xl bg-lk-surface">
          <label className="min-h-14 py-2 flex items-center justify-between gap-4 px-4 border-b border-lk-line cursor-pointer">
            <span className="flex flex-col">
              <span className="text-[17px]">Show mode</span>
              <span className="text-[13px] leading-[18px] text-lk-muted">No offers. Stays in character for any question.</span>
            </span>
            <Switch
              checked={showMode}
              onCheckedChange={setShowMode}
              className="shrink-0 data-[state=checked]:bg-lk-accent data-[state=unchecked]:bg-lk-line-strong"
            />
          </label>
          <label className="h-14 flex items-center justify-between px-4 border-b border-lk-line cursor-pointer">
            <span className="text-[17px]">Hide chat history</span>
            <Switch
              checked={hideHistory}
              onCheckedChange={setHideHistory}
              className="data-[state=checked]:bg-lk-accent data-[state=unchecked]:bg-lk-line-strong"
            />
          </label>
          <button
            type="button"
            onClick={clearAllChats}
            className="h-14 flex items-center px-4 border-b border-lk-line text-[17px] font-medium text-lk-danger text-left"
          >
            Clear all chats
          </button>
          <button
            type="button"
            onClick={() => setLocation("/instructions")}
            className="h-14 flex items-center gap-2.5 px-4 text-[17px] text-left"
          >
            <BookLock className="w-[18px] h-[18px] shrink-0 text-lk-muted" />
            How it works
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );

  /* ── Render ─────────────────────────────────────── */

  const hasMessages = messages.length > 0;

  return (
    <div className="h-dvh w-full overflow-hidden bg-lk-bg text-lk-fg font-ui flex flex-col">
      {/* Header */}
      <header
        className="shrink-0 z-10 px-3"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="max-w-3xl mx-auto h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open chats"
            className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isHoudin ? 1.75 : 2} strokeLinecap="round" aria-hidden="true">
              <path d="M4 8h16M4 16h10" />
            </svg>
          </button>

          {/* Hold for 2 s to open the look switcher. The small label change when
              the secret is locked in is the performer's cue (was "Model 18.74" → "1874"). */}
          <div
            {...longPress}
            className="select-none [-webkit-touch-callout:none] [-webkit-user-select:none] flex flex-col items-center cursor-default px-3 py-1"
          >
            {isHoudin ? (
              <>
                <HoudinWordmark className="text-[28px] leading-8 tracking-[-0.01em]" />
                <span className="text-[11px] leading-3 text-lk-muted tracking-wide">
                  Model {isUnlocked ? "1874" : "18.74"}
                </span>
              </>
            ) : (
              <span className="flex items-center gap-1.5 text-lg font-semibold tracking-[-0.01em]">
                Miracal <span className="text-[#8A8A8A] font-medium">{isUnlocked ? "2" : "2.0"}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[#8A8A8A]" strokeWidth={2.5} />
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={startNewChat}
            aria-label="New chat"
            className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl"
          >
            <SquarePen className="w-[22px] h-[22px]" strokeWidth={isHoudin ? 1.75 : 2} />
          </button>
        </div>
      </header>

      {/* Messages */}
      <main className="ph-no-capture flex-1 min-h-0 overflow-y-auto" data-ph-no-capture>
        {!hasMessages ? (
          <div className="relative h-full flex flex-col items-center justify-center gap-4 px-8 pb-10 text-center overflow-hidden">
            {isHoudin ? (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[420px]"
                  style={{
                    backgroundImage:
                      "radial-gradient(ellipse 50% 50% at 50% 50%, rgba(123,75,224,0.34) 0%, rgba(123,75,224,0.10) 45%, rgba(9,8,11,0) 75%)",
                  }}
                />
                <span className="relative text-[13px] font-semibold tracking-[0.22em] uppercase text-lk-accent-text">
                  Houdini is listening
                </span>
                <h2 className="relative font-display text-[44px] leading-[48px] tracking-[-0.015em]">
                  Picture it <em>clearly.</em>
                </h2>
              </>
            ) : (
              <>
                <MiracalGlyph />
                <h2 className="text-[30px] leading-9 font-semibold tracking-[-0.025em]">What's on your mind?</h2>
              </>
            )}
          </div>
        ) : (
          <div className="max-w-3xl mx-auto flex flex-col gap-5 px-5 pt-5 pb-6">
            {messages.map(message =>
              message.role === "user" ? (
                <div key={message.id} className="flex justify-end pl-14 pb-2">
                  <div
                    className={cn(
                      "rounded-3xl px-[18px] py-3 text-[19px] leading-[27px] whitespace-pre-wrap break-words bg-lk-surface",
                      isHoudin && "border border-lk-line",
                    )}
                  >
                    {message.content}
                  </div>
                </div>
              ) : (
                <div key={message.id} className="flex flex-col gap-2">
                  {isHoudin && (
                    <span className="text-[13px] leading-4 font-semibold tracking-[0.22em] uppercase text-lk-accent-text">
                      Houdini
                    </span>
                  )}
                  {message.id === typingMessageId ? (
                    <p className="text-[19px] leading-[29px] whitespace-pre-wrap break-words text-lk-fg-soft">
                      <TypeWriter text={message.content} onComplete={() => setTypingMessageId(null)} />
                    </p>
                  ) : isHoudin && message.reveal ? (
                    <HoudinReveal content={message.content} />
                  ) : (
                    <p className="text-[19px] leading-[29px] whitespace-pre-wrap break-words text-lk-fg-soft">
                      {message.content}
                    </p>
                  )}
                  {message.offer && message.id !== typingMessageId && <PackOffer isHoudin={isHoudin} />}
                  {!isHoudin && message.id !== typingMessageId && (
                    <div className="flex -ml-2.5">
                      <button
                        type="button"
                        onClick={() => copyMessage(message)}
                        aria-label="Copy"
                        className="w-11 h-11 flex items-center justify-center text-lk-muted hover:text-lk-fg"
                      >
                        {copiedId === message.id ? <Check className="w-[18px] h-[18px]" /> : <Copy className="w-[18px] h-[18px]" />}
                      </button>
                    </div>
                  )}
                </div>
              ),
            )}

            {isPending &&
              (isHoudin ? (
                <div className="relative flex flex-col items-center justify-center gap-6 py-16" aria-live="polite">
                  {/* The pulse animates transform, so it sits inside a separately centred wrapper. */}
                  <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div
                      className="stage-pulse shrink-0 w-[430px] h-[430px]"
                      style={{
                        backgroundImage:
                          "radial-gradient(circle at 50% 50%, rgba(123,75,224,0.42) 0%, rgba(123,75,224,0.14) 38%, rgba(9,8,11,0) 68%)",
                      }}
                    />
                  </div>
                  <div
                    aria-hidden="true"
                    className="orb-pulse relative w-[76px] h-[76px] rounded-full"
                    style={{
                      backgroundImage:
                        "radial-gradient(circle at 35% 30%, #D9C8FF 0%, #9B74F2 35%, #4A2A9E 75%, #1E1330 100%)",
                    }}
                  />
                  <span
                    className="shimmer-text relative font-display italic text-[34px] leading-10"
                    style={{ ["--shimmer-dim" as string]: "#6E6A78", ["--shimmer-bright" as string]: "#F4F1EA" }}
                  >
                    Reading your mind…
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 text-[19px] leading-[27px]" aria-live="polite">
                  <span className="w-3 h-3 rounded-full bg-lk-fg animate-pulse" />
                  <span className="shimmer-text font-medium">Thinking</span>
                </div>
              ))}

            <div ref={messagesEndRef} />
          </div>
        )}
      </main>

      {/* Composer */}
      <footer
        className="shrink-0 px-3.5 pt-2"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 12px)" }}
      >
        <div className="max-w-3xl mx-auto">
          {isHoudin && hasMessages && !isPending && (
            <div className="flex justify-center pb-3">
              <button
                type="button"
                onClick={() => {
                  track("new_volunteer");
                  startNewChat();
                }}
                className="h-12 flex items-center gap-2.5 px-[22px] rounded-full border border-lk-line-strong bg-[#121016] text-[17px] font-semibold"
              >
                <RotateCcw className="w-[18px] h-[18px] text-lk-accent-text" />
                New volunteer
              </button>
            </div>
          )}

          <div
            className={cn(
              "flex items-end gap-1 p-1.5 rounded-[30px] bg-lk-surface min-h-[60px]",
              isHoudin && "border border-lk-line",
            )}
          >
            <div className="w-12 h-12 shrink-0 flex items-center justify-center text-lk-muted" aria-hidden="true">
              <Plus className="w-[22px] h-[22px]" strokeWidth={isHoudin ? 1.75 : 2} />
            </div>
            <textarea
              ref={textareaRef}
              data-ph-no-capture
              placeholder={isHoudin ? "Ask Houdini anything" : "Ask anything"}
              aria-label="Message"
              value={displayPrompt}
              onChange={handlePromptChange}
              onKeyDown={handleKeyDown}
              onPaste={handlePromptPaste}
              onCut={handlePromptCut}
              rows={1}
              autoComplete={keyboardHelp ? "on" : "off"}
              autoCorrect={keyboardHelp ? "on" : "off"}
              autoCapitalize={keyboardHelp ? "sentences" : "off"}
              // Spellcheck stays off for any trick prompt: red squiggles under the
              // masked words ("Master Houd") would look odd on stage.
              spellCheck={keyboardHelp && !actualPrompt.startsWith(".")}
              enterKeyHint="send"
              className="ph-no-capture flex-1 min-w-0 self-center bg-transparent text-lk-fg placeholder:text-lk-muted resize-none focus:outline-none py-3 text-[18px] leading-6 max-h-40 overflow-y-auto"
            />
            <button
              type="button"
              onClick={() => handleSubmit(promptFromBox(textareaRef.current))}
              disabled={!isPending && !actualPrompt.trim()}
              aria-label={isPending ? "Waiting for reply" : "Send message"}
              className="w-12 h-12 shrink-0 rounded-full bg-lk-accent text-lk-accent-fg flex items-center justify-center disabled:opacity-40 transition-opacity"
            >
              {isPending ? (
                <Square className="w-3.5 h-3.5" fill="currentColor" strokeWidth={0} />
              ) : (
                <ArrowUp className="w-5 h-5" strokeWidth={2.5} />
              )}
            </button>
          </div>
        </div>
      </footer>

      {drawer}
      {lookSheet}
    </div>
  );
}
