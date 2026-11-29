/**
 * Where "Buy now" on /pack sends people: a Stripe Payment Link.
 * Set VITE_PACK_CHECKOUT_URL at build time (Replit Secrets) to the live link;
 * until then it falls back to the Stripe TEST-mode link below.
 */
const TEST_MODE_CHECKOUT_URL = "";

export const PACK_CHECKOUT_URL: string =
  (import.meta.env.VITE_PACK_CHECKOUT_URL as string | undefined) || TEST_MODE_CHECKOUT_URL;

export const PACK_PRICE = "£9.99";
