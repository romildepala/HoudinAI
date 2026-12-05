import { useCallback, useEffect, useState } from "react";

export type Look = "miracal" | "houdin";

const LOOK_KEY = "houdinai_look";
const HIDE_HISTORY_KEY = "houdinai_hide_history";
const CLEARED_BEFORE_KEY = "houdinai_cleared_before_id";
const SHOW_MODE_KEY = "houdinai_show_mode";

const MIRACAL_FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44"><rect width="44" height="44" rx="10" fill="#fff"/><circle cx="22" cy="22" r="15" fill="none" stroke="#0D0D0D" stroke-width="3.5"/><circle cx="22" cy="26" r="6" fill="#0D0D0D"/></svg>`,
  );

const HOUDIN_FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44"><defs><radialGradient id="g" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#D9C8FF"/><stop offset=".4" stop-color="#9B74F2"/><stop offset="1" stop-color="#2B1C4F"/></radialGradient></defs><rect width="44" height="44" rx="10" fill="#09080B"/><circle cx="22" cy="22" r="13" fill="url(#g)"/></svg>`,
  );

export const LOOKS: Record<
  Look,
  { label: string; title: string; description: string; themeColor: string; favicon: string }
> = {
  miracal: {
    label: "Miracal",
    title: "Houdin.ai",
    description: "Chat with an AI assistant.",
    themeColor: "#FFFFFF",
    favicon: MIRACAL_FAVICON,
  },
  houdin: {
    label: "Houdin.ai",
    title: "Houdin.ai",
    description: "The universe's only mind-reading AI.",
    themeColor: "#09080B",
    favicon: HOUDIN_FAVICON,
  },
};

function readLook(): Look {
  try {
    const stored = localStorage.getItem(LOOK_KEY);
    return stored === "miracal" ? "miracal" : "houdin";
  } catch {
    return "houdin";
  }
}

function setMeta(name: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.name = name;
    document.head.appendChild(el);
  }
  el.content = content;
}

function setFavicon(href: string) {
  let el = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!el) {
    el = document.createElement("link");
    el.rel = "icon";
    document.head.appendChild(el);
  }
  el.type = "image/svg+xml";
  el.href = href;
}

export function applyLook(look: Look) {
  const meta = LOOKS[look];
  document.documentElement.dataset.look = look;
  document.title = meta.title;
  setMeta("description", meta.description);
  setMeta("theme-color", meta.themeColor);
  setFavicon(meta.favicon);
}

function usePersistentState<T>(key: string, initial: () => T, parse: (raw: string) => T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial() : parse(raw);
    } catch {
      return initial();
    }
  });

  const update = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, String(next));
      } catch {
        // Storage can be unavailable (private mode); the setting then lasts for this visit only.
      }
    },
    [key],
  );

  return [value, update] as const;
}

export function useLook() {
  const [look, setLookState] = useState<Look>(readLook);

  useEffect(() => {
    applyLook(look);
  }, [look]);

  const setLook = useCallback((next: Look) => {
    setLookState(next);
    try {
      localStorage.setItem(LOOK_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  return [look, setLook] as const;
}

export function useHideHistory() {
  return usePersistentState<boolean>(HIDE_HISTORY_KEY, () => false, raw => raw === "true");
}

/**
 * "Clear all chats" only hides chats in this browser: it remembers the newest
 * chat id at the moment of clearing and hides everything up to it. Nothing is
 * deleted on the server, so other visitors' chats are untouched.
 */
export function useClearedBefore() {
  return usePersistentState<number>(CLEARED_BEFORE_KEY, () => 0, raw => Number(raw) || 0);
}

/**
 * Show mode: for performing. Prompts without the trick format get a
 * believable reply in the current look's voice: no "incantation" line and
 * no Performer Pack offer, so nothing on screen breaks the illusion.
 */
export function useShowMode() {
  return usePersistentState<boolean>(SHOW_MODE_KEY, () => false, raw => raw === "true");
}
