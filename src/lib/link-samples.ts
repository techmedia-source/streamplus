/** The link chart of the input detail covers this much time. */
export const LINK_CHART_WINDOW_MS = 5 * 60_000;
/** Two samples further apart than this are not joined by a line. */
export const LINK_CHART_GAP_MS = 10_000;

export interface LinkSample {
  ts: string;
  link_name: string;
  rtt_ms: number | null;
  loss_pct: number | null;
}

export type LinkMetric = "rtt" | "loss";

export interface LinkPoint {
  t: number;
  rtt: number | null;
  loss: number | null;
}

export interface LinkSeries {
  name: string;
  points: LinkPoint[];
}

/** One series per link, by name; only samples of the last 5 minutes, oldest first. */
export function linkSeries(samples: readonly LinkSample[], now: number): LinkSeries[] {
  const byName = new Map<string, LinkPoint[]>();
  for (const sample of samples) {
    const t = new Date(sample.ts).getTime();
    if (!Number.isFinite(t) || t > now || now - t > LINK_CHART_WINDOW_MS) continue;
    const points = byName.get(sample.link_name) ?? [];
    points.push({
      t,
      rtt: sample.rtt_ms === null ? null : Number(sample.rtt_ms),
      loss: sample.loss_pct === null ? null : Number(sample.loss_pct),
    });
    byName.set(sample.link_name, points);
  }
  return [...byName.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, points]) => ({ name, points: points.sort((a, b) => a.t - b.t) }));
}

/** Top of the vertical scale: the largest value, never below `floor`, rounded up to a clean step. */
export function chartCeiling(series: readonly LinkSeries[], metric: LinkMetric, floor: number): number {
  let max = floor;
  for (const item of series) {
    for (const point of item.points) max = Math.max(max, point[metric] ?? 0);
  }
  const step = max <= 10 ? 1 : max <= 100 ? 10 : 100;
  return Math.ceil(max / step) * step;
}

/** Runs of consecutive points with a value, split where the link was silent for a while. */
export function chartSegments(points: readonly LinkPoint[], metric: LinkMetric): { t: number; v: number }[][] {
  const segments: { t: number; v: number }[][] = [];
  let current: { t: number; v: number }[] = [];
  for (const point of points) {
    const value = point[metric];
    const previous = current.at(-1);
    if (value === null || (previous && point.t - previous.t > LINK_CHART_GAP_MS)) {
      if (current.length > 0) segments.push(current);
      current = [];
    }
    if (value !== null) current.push({ t: point.t, v: value });
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

/** Latest value of a link, when it has one in the window. */
export function latestValue(points: readonly LinkPoint[], metric: LinkMetric): number | null {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const value = points[index]?.[metric];
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
