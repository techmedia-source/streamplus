import { useI18n } from "@/i18n";
import {
  chartCeiling,
  chartSegments,
  latestValue,
  LINK_CHART_WINDOW_MS,
  type LinkMetric,
  type LinkSeries,
} from "@/lib/link-samples";
import { cn } from "@/lib/utils";

// Series are told apart by colour and by dash, and named in the legend. The state colours
// (green, amber, orange, red) are never used for a series.
const STROKES = [
  { tone: "text-text", dash: undefined },
  { tone: "text-info", dash: undefined },
  { tone: "text-text", dash: "6 4" },
  { tone: "text-info", dash: "6 4" },
  { tone: "text-text-muted", dash: undefined },
  { tone: "text-text-muted", dash: "2 4" },
] as const;
const WIDTH = 300;
const HEIGHT = 80;

export interface LinkChartProps {
  title: string;
  metric: LinkMetric;
  series: LinkSeries[];
  /** Right edge of the chart, epoch milliseconds. */
  now: number;
  /** The scale never tops out below this value. */
  floor: number;
  /** Turns a value into text with its unit. */
  format: (value: number) => string;
  stale?: boolean | undefined;
  className?: string | undefined;
}

/** Last 5 minutes of one metric, one line per link. */
export function LinkChart({
  title,
  metric,
  series,
  now,
  floor,
  format,
  stale = false,
  className,
}: LinkChartProps) {
  const { t } = useI18n();
  const top = chartCeiling(series, metric, floor);
  const from = now - LINK_CHART_WINDOW_MS;
  const x = (time: number) => ((time - from) / LINK_CHART_WINDOW_MS) * WIDTH;
  const y = (value: number) => HEIGHT - (Math.min(value, top) / top) * HEIGHT;
  const drawn = series.filter((item) => item.points.length > 0);

  return (
    <figure className={cn("grid gap-1.5", className)}>
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div className="flex flex-col justify-between text-right text-xs tabular-nums text-text-muted">
          <span>{format(top)}</span>
          <span>{format(0)}</span>
        </div>
        <svg
          role="img"
          aria-label={t("chart.aria", { metric: title, count: drawn.length })}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="h-24 w-full rounded-md border border-line bg-bg"
        >
          <line
            x1="0"
            x2={WIDTH}
            y1={HEIGHT / 2}
            y2={HEIGHT / 2}
            stroke="currentColor"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
            className="text-line"
          />
          {drawn.map((item, index) => {
            const stroke = STROKES[index % STROKES.length] ?? STROKES[0];
            return chartSegments(item.points, metric).map((segment, part) => (
              <polyline
                key={`${item.name}-${part}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray={stroke.dash}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className={stale ? "text-offline" : stroke.tone}
                points={
                  segment.length === 1
                    ? `${x(segment[0]?.t ?? 0) - 1},${y(segment[0]?.v ?? 0)} ${x(segment[0]?.t ?? 0)},${y(segment[0]?.v ?? 0)}`
                    : segment.map((point) => `${x(point.t).toFixed(1)},${y(point.v).toFixed(1)}`).join(" ")
                }
              />
            ));
          })}
        </svg>
        <span />
        <div className="flex justify-between text-xs text-text-muted">
          <span>{t("chart.ago")}</span>
          <span>{t("chart.now")}</span>
        </div>
      </div>
      {drawn.length === 0 ? (
        <p className="text-xs text-text-muted">{t("chart.empty")}</p>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {drawn.map((item, index) => {
            const stroke = STROKES[index % STROKES.length] ?? STROKES[0];
            const latest = latestValue(item.points, metric);
            return (
              <li key={item.name} className="inline-flex items-center gap-1.5">
                <svg aria-hidden="true" viewBox="0 0 20 4" className="h-1 w-5 shrink-0">
                  <line
                    x1="0"
                    x2="20"
                    y1="2"
                    y2="2"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray={stroke.dash}
                    className={stale ? "text-offline" : stroke.tone}
                  />
                </svg>
                <span className="font-semibold">{item.name}</span>
                <span className="tabular-nums text-text-muted">
                  {latest === null ? "—" : format(latest)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}
