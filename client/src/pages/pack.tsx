import { Link } from "wouter";
import { ArrowLeft, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLook } from "@/lib/look";
import { PACK_CHECKOUT_URL, PACK_PRICE } from "@/lib/pack";
import { useEffect } from "react";
import { track } from "@/lib/analytics";

const INCLUDED = [
  ["The method", "How Houdin.ai “reads minds”, explained in one line, plus the silent cue that tells you it's ready."],
  ["Five ways to get the answer", "From an easy whisper to an accomplice and a card force, so it works for friends, dates and stages."],
  ["Performance scripts", "Opener, setup, reveal and kicker, word for word, so the moment lands every time."],
  ["Ten ready-made routines", "Favourite film, playing card, first crush, the number, the drawing and more."],
  ["Staying in character", "The hidden look switcher, the plain “AI app” disguise and resetting between volunteers."],
  ["When things go wrong", "Fixes for typos, slow Wi-Fi, Android keyboards and sceptics."],
  ["Printable cheat card", "Everything on one card for your wallet, plus the whole pack as a PDF."],
] as const;

export default function Pack() {
  const [look] = useLook();
  const isHoudin = look === "houdin";
  const canBuy = PACK_CHECKOUT_URL.length > 0;

  useEffect(() => {
    track("pack_page_viewed");
  }, []);

  return (
    <div className="min-h-dvh bg-lk-bg text-lk-fg font-ui">
      <header className="px-3" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="max-w-2xl mx-auto h-14 flex items-center">
          <Link href="/" aria-label="Back" className="w-11 h-11 flex items-center justify-center rounded-xl">
            <ArrowLeft className="w-[22px] h-[22px]" />
          </Link>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-6 pb-16">
        <section className="relative text-center pt-6 pb-10">
          {isHoudin && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-10 h-[360px]"
              style={{
                backgroundImage:
                  "radial-gradient(ellipse 55% 55% at 50% 50%, rgba(123,75,224,0.32) 0%, rgba(123,75,224,0.08) 50%, rgba(9,8,11,0) 75%)",
              }}
            />
          )}
          <div
            className={cn(
              "relative text-[13px] font-semibold tracking-[0.22em] uppercase",
              isHoudin ? "text-lk-accent-text" : "text-lk-muted",
            )}
          >
            Performer Pack
          </div>
          <h1
            className={cn(
              "relative mt-3",
              isHoudin
                ? "font-display text-[48px] leading-[50px] tracking-[-0.015em]"
                : "text-[34px] leading-10 font-semibold tracking-[-0.025em]",
            )}
          >
            Learn to read minds <em className={isHoudin ? "text-lk-accent-soft" : "not-italic"}>with Houdin.ai</em>
          </h1>
          <p className="relative mt-4 text-[18px] leading-7 text-lk-fg-soft max-w-md mx-auto">
            The guide I use to perform Houdin.ai: the method, the scripts and ten routines that leave people speechless.
          </p>
        </section>

        <section className={cn("rounded-3xl p-6", isHoudin ? "bg-lk-surface border border-lk-line" : "bg-lk-surface")}>
          <h2 className="text-[13px] font-semibold tracking-[0.18em] uppercase text-lk-muted">What you get</h2>
          <ul className="mt-4 flex flex-col gap-4">
            {INCLUDED.map(([title, body]) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full bg-lk-accent text-lk-accent-fg flex items-center justify-center">
                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                </span>
                <div>
                  <div className="text-[17px] font-semibold">{title}</div>
                  <div className="text-[15px] leading-6 text-lk-muted">{body}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-8 text-center">
          <div className={cn(isHoudin ? "font-display text-[56px] leading-none" : "text-[44px] font-semibold tracking-tight")}>
            {PACK_PRICE}
          </div>
          <div className="text-[15px] text-lk-muted mt-1">One-off payment · Instant access · PDF included</div>

          {canBuy ? (
            <a
              href={PACK_CHECKOUT_URL}
              onClick={() => track("buy_clicked")}
              className="mt-6 inline-flex h-14 w-full max-w-sm items-center justify-center rounded-full bg-lk-accent text-lk-accent-fg text-[18px] font-semibold"
            >
              Buy now
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="mt-6 inline-flex h-14 w-full max-w-sm items-center justify-center rounded-full bg-lk-accent text-lk-accent-fg text-[18px] font-semibold opacity-40"
            >
              Coming soon
            </button>
          )}

          <p className="mt-4 text-[14px] text-lk-muted">
            Secure checkout by Stripe. All sales final – digital product.
          </p>
          <p className="mt-1 text-[14px] text-lk-muted">After paying you'll go straight to your pack, and the link is in your receipt.</p>
        </section>
      </main>
    </div>
  );
}
