import type { LinkStatistic, QualityClass, QualityReason, StreamStats } from "./contract.js";

/** Starting thresholds, used until the heartbeat brings the organization's own. */
export const DEFAULT_THRESHOLDS = { residual_loss_warn_pct: 0.1, residual_loss_bad_pct: 1 };
export type Thresholds = typeof DEFAULT_THRESHOLDS;

/** A live that keeps fewer than this share of the links it started with is graded "bad". */
export const MIN_LINK_SHARE = 0.5;
/** Residual loss is the mean of the intervals that fall in this window. */
export const LOSS_WINDOW_MS = 10_000;

export interface LossReading {
  ts: number;
  rx_packets: number;
  rx_lost_packets: number;
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Sum of the `ip` group counters at one poll; null when StreamHub gave none. */
export function lossReading(stats: StreamStats | null, ts: number): LossReading | null {
  const entries = stats?.ip;
  if (!entries || entries.length === 0) return null;
  return {
    ts,
    rx_packets: entries.reduce((sum, entry) => sum + count(entry["rx_packets"]), 0),
    rx_lost_packets: entries.reduce((sum, entry) => sum + count(entry["rx_lost_packets"]), 0),
  };
}

export function keepLossWindow(readings: readonly LossReading[], now: number): LossReading[] {
  return readings
    .filter((reading) => reading.ts <= now && now - reading.ts <= LOSS_WINDOW_MS)
    .sort((a, b) => a.ts - b.ts);
}

/**
 * Residual loss in percent: for every pair of consecutive readings in the window, difference of
 * `rx_lost_packets` divided by difference of `rx_packets`; the result is the mean. An interval in
 * which a counter went down (restart) or no packet arrived is discarded. Null when none is left.
 */
export function residualLossPct(readings: readonly LossReading[], now: number): number | null {
  const window = keepLossWindow(readings, now);
  const intervals: number[] = [];
  for (let index = 1; index < window.length; index += 1) {
    const previous = window[index - 1];
    const current = window[index];
    if (!previous || !current) continue;
    const packets = current.rx_packets - previous.rx_packets;
    const lost = current.rx_lost_packets - previous.rx_lost_packets;
    if (packets < 0 || lost < 0 || packets === 0) continue;
    intervals.push((lost / packets) * 100);
  }
  if (intervals.length === 0) return null;
  return intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
}

export function activeLinkCount(links: readonly LinkStatistic[]): number {
  return links.filter((link) => link.rx_bitrate > 0).length;
}

export interface StreamHealth {
  residualLossPct: number;
  activeLinks: number;
  linksAtStart: number | null;
}

/** Why the grade is not "good", in the order of the checks; null when it is. */
export function qualityReason(health: StreamHealth, thresholds: Thresholds): QualityReason | null {
  const { residualLossPct: loss, activeLinks, linksAtStart } = health;
  const started = linksAtStart !== null && linksAtStart > 0 ? linksAtStart : null;
  if (activeLinks <= 0) return "no_links";
  if (loss >= thresholds.residual_loss_bad_pct) return "residual_loss";
  if (started !== null && activeLinks < started * MIN_LINK_SHARE) return "links_lost";
  if (loss >= thresholds.residual_loss_warn_pct) return "residual_loss";
  if (started !== null && activeLinks < started) return "links_lost";
  return null;
}

export function inputQuality(health: StreamHealth, thresholds: Thresholds): QualityClass {
  const { residualLossPct: loss, activeLinks, linksAtStart } = health;
  const started = linksAtStart !== null && linksAtStart > 0 ? linksAtStart : null;
  if (activeLinks <= 0) return "bad";
  if (loss >= thresholds.residual_loss_bad_pct) return "bad";
  if (started !== null && activeLinks < started * MIN_LINK_SHARE) return "bad";
  if (loss >= thresholds.residual_loss_warn_pct) return "warn";
  if (started !== null && activeLinks < started) return "warn";
  return "good";
}

/** The organization's thresholds from the heartbeat, falling back field by field. */
export function thresholdsFrom(quality: Record<string, unknown> | null | undefined): Thresholds {
  const pick = (key: keyof Thresholds): number => {
    const value = quality?.[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : DEFAULT_THRESHOLDS[key];
  };
  return {
    residual_loss_warn_pct: pick("residual_loss_warn_pct"),
    residual_loss_bad_pct: pick("residual_loss_bad_pct"),
  };
}
