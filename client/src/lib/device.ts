const DEVICE_KEY = "houdinai_device_key";

/**
 * A random key that identifies this browser to the server, so each phone only
 * ever sees (and can only change) its own chats. Stored in localStorage; the
 * server keeps only a SHA-256 hash of it.
 */
export function getDeviceKey(): string {
  try {
    let key = localStorage.getItem(DEVICE_KEY);
    if (!key || !/^[A-Za-z0-9-]{32,128}$/.test(key)) {
      key = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, key);
    }
    return key;
  } catch {
    // Storage unavailable (private mode): a per-visit key still works for this visit.
    return (sessionFallback ??= crypto.randomUUID());
  }
}

let sessionFallback: string | undefined;
