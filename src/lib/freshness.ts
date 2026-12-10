import { useEffect, useState } from "react";

/** Data older than this is shown grey with the time of its last update. */
export const STALE_AFTER_MS = 10_000;

export function isStale(updatedAt: number, now: number): boolean {
  return now - updatedAt > STALE_AFTER_MS;
}

/** Current time, refreshed on an interval. Browser-only value: render it after mount. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
