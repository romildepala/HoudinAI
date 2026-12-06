/**
 * The trick's input masking.
 *
 * The performer types `.secret., question`. While the secret is being typed
 * (from the opening period up to and including the closing period) the
 * composer shows the matching characters of MASK_PHRASE instead, one
 * character per keystroke, so it looks like normal typing and the audience
 * only ever sees "Master Houdini, read my mind...". Everything after the
 * closing period is shown as typed.
 *
 * The display string always has exactly the same length as the real string,
 * so a cursor position or selection in one maps 1:1 onto the other.
 */
export const MASK_PHRASE = "Master Houdini, read my mind...";

/** Character used to keep masking once a secret runs past the end of MASK_PHRASE. */
const MASK_OVERFLOW_CHAR = ".";

export function maskPrompt(text: string): string {
  if (!text.startsWith(".")) return text;

  const closingPeriodIndex = text.indexOf(".", 1);
  let result = "";

  for (let i = 0; i < text.length; i++) {
    const isSecret = closingPeriodIndex === -1 || i <= closingPeriodIndex;
    if (isSecret) {
      // A secret longer than the phrase is padded with dots so its tail never leaks.
      result += i < MASK_PHRASE.length ? MASK_PHRASE[i] : MASK_OVERFLOW_CHAR;
    } else {
      result += text[i];
    }
  }

  return result;
}

/** Shown and real text are the same length, so positions map 1:1. */
export function displayToActual(_text: string, pos: number): number {
  return pos;
}

/** Shown and real text are the same length, so positions map 1:1. */
export function actualToDisplay(_text: string, pos: number): number {
  return pos;
}

/** Two periods typed means the secret is locked in (used for the performer's header cue). */
export function isSecretLocked(text: string): boolean {
  return (text.match(/\./g) || []).length >= 2;
}

export interface PromptEdit {
  start: number;
  end: number;
  inserted: string;
}

/**
 * Work out what the browser changed in the (masked) textarea, so it can be
 * applied to the real prompt instead.
 *
 * Desktop keyboards are handled on keydown, but Android keyboards (and
 * predictive text, swipe typing, autocorrect, dictation) report key
 * "Unidentified" and only tell us about the change through input events.
 * Comparing the old display value with the new textarea value, anchored on
 * the caret, recovers the exact edit.
 */
export function diffPromptEdit(previous: string, next: string, caret: number): PromptEdit | null {
  if (previous === next) return null;

  const suffixLength = Math.max(0, Math.min(next.length - caret, previous.length));
  const maxPrefix = Math.min(caret, previous.length - suffixLength);

  let prefix = 0;
  while (prefix < maxPrefix && previous[prefix] === next[prefix]) prefix++;

  return {
    start: prefix,
    end: previous.length - suffixLength,
    inserted: next.slice(prefix, caret),
  };
}

/**
 * History shows the question only. Strip the masked phrase (or the part of it
 * that was shown) from the start of a stored user message.
 */
export function stripMaskPhrase(text: string): string {
  const trimmed = text.trim();
  let matched = 0;
  while (
    matched < trimmed.length &&
    (matched < MASK_PHRASE.length
      ? trimmed[matched] === MASK_PHRASE[matched]
      : trimmed[matched] === MASK_OVERFLOW_CHAR)
  ) {
    matched++;
  }

  // Only treat it as the trick if a meaningful part of the phrase matched,
  // so an ordinary message like "Make me laugh" is left alone.
  if (matched < "Master".length) return trimmed;

  return trimmed.slice(matched).replace(/^[\s,.;:!?-]+/, "").trim();
}

/**
 * True while the performer is still typing the hidden part of a trick: from
 * the opening "." until the closing "." and the comma after it. Keyboard
 * help (autocorrect, predictive text, auto-capitalise, spellcheck) must be
 * off during this part: it would "correct" the masked words on screen and
 * corrupt the hidden secret. Once ".secret.," is complete, the rest is shown
 * as typed, so keyboard help can come back on for the question.
 */
export function isTypingSecret(text: string): boolean {
  return text.startsWith(".") && !/^\.[^.]*\.\s*,/.test(text);
}

/**
 * Split a reply into its body and the final sentence, which is the reveal
 * (the AI is asked to end with a plain statement of the answer).
 */
export function splitReveal(text: string): { body: string; reveal: string } {
  const trimmed = text.trim();
  const match = trimmed.match(/^([\s\S]*[.!?…]["”’)]?)\s+([^.!?…]+[.!?…]?["”’)]?)$/);
  // Only a finished sentence becomes the reveal: never "It's the" from a
  // reply that was cut off.
  if (!match || match[2].length > 90 || !/[.!?…]["”’)]?$/.test(match[2])) return { body: trimmed, reveal: "" };
  return { body: match[1].trim(), reveal: match[2].trim() };
}

/**
 * Does an edit of the real prompt from `start` to `end` touch the hidden
 * (masked) part? The masked part runs from the opening "." to the closing
 * "."; with no closing "." yet, everything typed is still masked.
 * Edits outside it can be left to the phone's own keyboard, so native
 * autocorrect and predictive text work for normal messages and the question.
 */
export function editTouchesMask(text: string, start: number, end: number = start): boolean {
  if (!text.startsWith(".")) return false;
  const closing = text.indexOf(".", 1);
  if (closing === -1) return true;
  return start <= closing || end <= closing;
}
