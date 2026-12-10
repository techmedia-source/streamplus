import { useEffect, useState } from "react";

export const VU_MIN_DB = -60;
export const VU_MAX_DB = 0;
/** Below this the level is nominal. */
export const VU_NOMINAL_DB = -18;
/** From this level up the signal is close to clipping. */
export const VU_PEAK_DB = -6;
export const PEAK_HOLD_MS = 1500;

export type VuZone = "nominal" | "hot" | "peak";

export function vuZone(db: number): VuZone {
  if (db >= VU_PEAK_DB) return "peak";
  if (db >= VU_NOMINAL_DB) return "hot";
  return "nominal";
}

/** Position of a level on the meter, from 0 to 1. */
export function vuFraction(db: number): number {
  const clamped = Math.min(VU_MAX_DB, Math.max(VU_MIN_DB, db));
  return (clamped - VU_MIN_DB) / (VU_MAX_DB - VU_MIN_DB);
}

export interface HeldPeak {
  value: number;
  at: number;
}

/** A new maximum replaces the held peak at once; a lower level only after the hold time. */
export function nextPeak(
  previous: HeldPeak | null,
  level: number,
  now: number,
  holdMs = PEAK_HOLD_MS,
): HeldPeak {
  if (!previous || level >= previous.value || now - previous.at >= holdMs) {
    return { value: level, at: now };
  }
  return previous;
}

export function usePeakHold(level: number, holdMs = PEAK_HOLD_MS): number {
  const [peak, setPeak] = useState<HeldPeak>(() => ({ value: level, at: Date.now() }));

  useEffect(() => {
    setPeak((previous) => nextPeak(previous, level, Date.now(), holdMs));
  }, [level, holdMs]);

  useEffect(() => {
    if (peak.value <= level) return;
    const remaining = Math.max(0, peak.at + holdMs - Date.now());
    const id = window.setTimeout(() => {
      setPeak((previous) => nextPeak(previous, level, Date.now(), holdMs));
    }, remaining);
    return () => window.clearTimeout(id);
  }, [peak, level, holdMs]);

  return Math.max(peak.value, level);
}
