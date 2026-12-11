import type { LinkStatistic, QualityClass, QualityReason } from "@/contracts/agent-contract";

/** Grade of a contribution, as stored in `inputs.quality`. */
export type Quality = QualityClass;

/** One row of `org_quality_settings`: tuned per organization during the pilot. */
export interface QualityThresholds {
  residual_loss_warn_pct: number;
  residual_loss_bad_pct: number;
  link_loss_warn_pct: number;
  link_loss_bad_pct: number;
  link_rtt_warn_ms: number;
  link_rtt_bad_ms: number;
}

/** Starting values, the same as the column defaults of `org_quality_settings`. */
export const DEFAULT_QUALITY_THRESHOLDS: QualityThresholds = {
  residual_loss_warn_pct: 0.1,
  residual_loss_bad_pct: 1,
  link_loss_warn_pct: 1,
  link_loss_bad_pct: 5,
  link_rtt_warn_ms: 150,
  link_rtt_bad_ms: 400,
};

/** A live that keeps fewer than this share of the links it started with is graded "bad". */
export const MIN_LINK_SHARE = 0.5;

export interface StreamHealth {
  /** Loss left in the stream after recovery, in percent: `residualLossPct` of the Agent contract. */
  residualLossPct: number;
  activeLinks: number;
  /** Active links when the live started; null when there is no live to compare with. */
  linksAtStart: number | null;
}

/**
 * Quality of a contribution: residual loss of the stream and links lost since the live started.
 * Loss and round-trip time of a single link never enter this grade, and a live that started on
 * one link is not penalised for having one.
 */
export function inputQuality(
  health: StreamHealth,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
): Quality {
  const { residualLossPct: loss, activeLinks, linksAtStart } = health;
  const started = linksAtStart !== null && linksAtStart > 0 ? linksAtStart : null;
  if (activeLinks <= 0) return "bad";
  if (loss >= thresholds.residual_loss_bad_pct) return "bad";
  if (started !== null && activeLinks < started * MIN_LINK_SHARE) return "bad";
  if (loss >= thresholds.residual_loss_warn_pct) return "warn";
  if (started !== null && activeLinks < started) return "warn";
  return "good";
}

/** Why `inputQuality` is not "good", in the same order as its checks; null when it is. */
export function qualityReason(
  health: StreamHealth,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
): QualityReason | null {
  const { residualLossPct: loss, activeLinks, linksAtStart } = health;
  const started = linksAtStart !== null && linksAtStart > 0 ? linksAtStart : null;
  if (activeLinks <= 0) return "no_links";
  if (loss >= thresholds.residual_loss_bad_pct) return "residual_loss";
  if (started !== null && activeLinks < started * MIN_LINK_SHARE) return "links_lost";
  if (loss >= thresholds.residual_loss_warn_pct) return "residual_loss";
  if (started !== null && activeLinks < started) return "links_lost";
  return null;
}

export interface LinkHealth {
  rx_kbps: number;
  rtt_ms: number;
  loss_pct: number;
}

/** A StreamHub link as the single-link thresholds read it. */
export function linkHealth(link: LinkStatistic): LinkHealth {
  return { rx_kbps: link.rx_bitrate, rtt_ms: link.rtt, loss_pct: link.rx_percent_lost };
}

/** Colour of one link only; null for a link that carries nothing. */
export function linkQuality(
  link: LinkHealth,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
): Quality | null {
  if (link.rx_kbps <= 0) return null;
  if (link.loss_pct >= thresholds.link_loss_bad_pct || link.rtt_ms >= thresholds.link_rtt_bad_ms)
    return "bad";
  if (link.loss_pct >= thresholds.link_loss_warn_pct || link.rtt_ms >= thresholds.link_rtt_warn_ms)
    return "warn";
  return "good";
}

/** Thresholds of an organization, falling back to the starting values field by field. */
export function thresholdsFrom(
  row: Partial<QualityThresholds> | null | undefined,
): QualityThresholds {
  const merged = { ...DEFAULT_QUALITY_THRESHOLDS };
  if (!row) return merged;
  for (const key of Object.keys(merged) as (keyof QualityThresholds)[]) {
    const value = Number(row[key]);
    if (Number.isFinite(value)) merged[key] = value;
  }
  return merged;
}
