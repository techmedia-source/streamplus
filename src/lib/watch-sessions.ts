/** A watch session expires this long after it was opened or last renewed (set by the database). */
export const WATCH_SESSION_TTL_MS = 20_000;
/** The open screen renews its watch session this often. */
export const WATCH_SESSION_RENEW_MS = 10_000;

/** A session is still valid while its expiry lies in the future. */
export function isWatching(expiresAt: number, now: number): boolean {
  return expiresAt > now;
}
