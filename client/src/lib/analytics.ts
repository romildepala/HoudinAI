/**
 * PostHog product analytics + session replay, privacy-first.
 *
 * On for the live houdin.ai domains (built-in public project token) or when
 * VITE_POSTHOG_KEY is set. Anywhere else (local dev, tests) the PostHog
 * library is never downloaded or run. Host: VITE_POSTHOG_HOST (default EU).
 *
 * This is a magic trick, so replays and events must never reveal the secret
 * answer or anything a volunteer types:
 *  - every input is masked, and the chat, composer and history drawer are
 *    blocked from replays (class "ph-no-capture") and their text masked;
 *  - autocapture never sends element text or attribute values;
 *  - network request/response bodies and headers are never recorded;
 *  - custom events carry no free text, only fixed names and small enums;
 *  - nothing is recorded on /instructions (the method). The paid pack
 *    (/pack/access/…) is served by the server and never runs this code.
 */
import type { PostHog } from "posthog-js";

/**
 * The houdin.ai PostHog project token (EU). It is a public, write-only key:
 * it ships in every visitor's browser and can only send events, never read
 * them. It is used only on the live houdin.ai domains, so local builds and
 * tests send nothing. VITE_POSTHOG_KEY overrides it (e.g. for staging).
 */
const HOUDINAI_PROJECT_TOKEN = "phc_siAiFmjhKy5wJN9WjH8uMbsFu42ZbhmuVcqjasyQwHrb"; // gitleaks:allow (public, write-only project token)
const LIVE_HOSTS = new Set(["houdin.ai", "www.houdin.ai"]);
const KEY =
  (import.meta.env.VITE_POSTHOG_KEY as string | undefined) ||
  (typeof window !== "undefined" && LIVE_HOSTS.has(window.location.hostname) ? HOUDINAI_PROJECT_TOKEN : undefined);
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || "https://eu.i.posthog.com";

/** Selectors whose text is always masked in replays. */
const MASKED = [
  "textarea",
  "input",
  "main",
  "[role='dialog']",
  ".ph-no-capture",
  "[data-ph-no-capture]",
].join(", ");

const PRIVATE_PATHS = [/^\/instructions/, /^\/pack\/access\//, /^\/control/, /^\/s\//];
const isPrivatePath = (path: string) => PRIVATE_PATHS.some(re => re.test(path));

export type AnalyticsEvent =
  | "trick_success"
  | "trick_failed_prompt"
  | "pack_offer_clicked"
  | "pack_page_viewed"
  | "buy_clicked"
  | "new_volunteer"
  | "look_switched";

let client: PostHog | null = null;
let loading: Promise<PostHog | null> | null = null;

function load(): Promise<PostHog | null> {
  if (!KEY || typeof window === "undefined") return Promise.resolve(null);
  if (loading) return loading;
  // Never even start PostHog on private pages (/control, show links, …).
  if (isPrivatePath(window.location.pathname)) return Promise.resolve(null);
  loading = import("posthog-js").then(({ default: posthog }) => {
    posthog.init(KEY, {
      api_host: HOST,
      persistence: "localStorage+cookie",
      respect_dnt: true,
      person_profiles: "identified_only",
      capture_pageview: true,
      capture_pageleave: true,
      // Autocapture clicks, but never element text or attribute values.
      autocapture: { capture_copied_text: false },
      mask_all_text: true,
      mask_all_element_attributes: true,
      disable_session_recording: isPrivatePath(location.pathname),
      enable_recording_console_log: false,
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: MASKED,
        blockClass: "ph-no-capture",
        blockSelector: "[data-ph-no-capture]",
        recordHeaders: false,
        recordBody: false,
      },
      // Last line of defence: drop anything from private pages, and strip any
      // element text that might slip through autocapture.
      before_send: event => {
        if (!event) return event;
        const url = String(event.properties?.$current_url || "");
        try {
          if (url && isPrivatePath(new URL(url).pathname)) return null;
        } catch {
          // ignore malformed URLs
        }
        if (event.properties) {
          delete event.properties.$el_text;
          delete event.properties.$elements_chain_texts;
        }
        if (Array.isArray(event.properties?.$elements)) {
          for (const el of event.properties.$elements) {
            delete el.$el_text;
            delete el.attr__value;
          }
        }
        return event;
      },
    });
    client = posthog;
    return posthog;
  });
  return loading;
}

/** Start analytics (no-op without a key). Call once at startup. */
export function initAnalytics() {
  void load();
}

/** Keep replays off on private pages as the user navigates. */
export function trackRoute(path: string) {
  if (!KEY) return;
  void load().then(ph => {
    if (!ph) return;
    if (isPrivatePath(path)) ph.stopSessionRecording();
    else if (!ph.sessionRecordingStarted()) ph.startSessionRecording();
  });
}

/** Send a fixed, text-free event. Properties are limited to small enums. */
export function track(event: AnalyticsEvent, properties?: { look?: "houdin" | "miracal" }) {
  if (!KEY) return;
  void load().then(ph => ph?.capture(event, properties ?? {}));
}
