import { UserCheck } from "lucide-react";

import { useI18n } from "@/i18n";
import { isStale } from "@/lib/freshness";
import type { InputStage, RecordingState, StaleReason } from "@/lib/inputs";
import type { Quality } from "@/lib/quality";
import { cn } from "@/lib/utils";

import { FreshnessIndicator } from "./freshness-indicator";
import { InputPreview } from "./input-preview";
import { InputStageBadge } from "./input-stage-badge";
import { QualityLight } from "./quality-light";
import { RecordingMark } from "./recording-mark";
import { StaleNote } from "./stale-note";

export interface InputTileProps {
  name: string;
  /** Input label on the StreamHub, e.g. "IN 3". */
  slot: string;
  stage: InputStage;
  leaving?: boolean | undefined;
  quality: Quality | null;
  recording: RecordingState;
  /** Address of the current preview image; null shows the placeholder. */
  previewSrc: string | null;
  /** The input is assigned to the signed-in person. */
  mine?: boolean | undefined;
  /** Time of the last successful poll of the input's StreamHub; null when there never was one. */
  updatedAt: number | null;
  now: number;
  /** Why the data is old, said on the grey card. */
  staleReason?: StaleReason | undefined;
  /** The signed-in person may install the Agent (owner, admin). */
  canInstall?: boolean | undefined;
  /** "row": preview beside the text (phone list). "tile": preview on top (multiviewer). */
  layout?: "row" | "tile";
  selected?: boolean | undefined;
  onSelect?: (() => void) | undefined;
  tabIndex?: number | undefined;
  onFocus?: (() => void) | undefined;
  /** Position in the list, used by keyboard navigation. */
  index?: number | undefined;
  className?: string | undefined;
}

/**
 * One input on the Dirette screen. When the last successful poll of its StreamHub is older than
 * 10 s the whole card turns grey and says why, with the time of the last data.
 */
export function InputTile({
  name,
  slot,
  stage,
  leaving,
  quality,
  recording,
  previewSrc,
  mine = false,
  updatedAt,
  now,
  staleReason = "agent_unreachable",
  canInstall,
  layout = "tile",
  selected = false,
  onSelect,
  tabIndex,
  onFocus,
  index,
  className,
}: InputTileProps) {
  const { t } = useI18n();
  const stale = updatedAt === null || isStale(updatedAt, now);
  const row = layout === "row";

  const body = (
    <>
      <InputPreview
        src={previewSrc}
        name={name}
        stage={stage}
        leaving={leaving}
        stale={stale}
        className={row ? "self-start" : undefined}
      />
      <div className="grid min-w-0 content-start gap-1.5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <p
            className={cn(
              "line-clamp-2 text-sm font-semibold break-words",
              stale && "text-text-muted",
            )}
          >
            {name}
          </p>
          <span className="shrink-0 rounded-md border border-line-strong px-1.5 font-mono text-xs text-text-muted">
            {slot}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <InputStageBadge stage={stage} leaving={leaving} stale={stale} />
          <RecordingMark state={recording} stale={stale} />
          {mine ? (
            <span className="inline-flex h-7 items-center gap-1 text-xs font-medium text-text-muted">
              <UserCheck aria-hidden="true" className="size-3.5 shrink-0" />
              {t("live.mine.mark")}
            </span>
          ) : null}
        </div>
      </div>
      <div
        className={cn(
          "grid min-w-0 gap-1.5 border-t border-line pt-2",
          row && "col-span-2",
        )}
      >
        <QualityLight quality={quality} stale={stale} />
        {updatedAt === null || stale ? (
          <StaleNote reason={staleReason} updatedAt={updatedAt} canInstall={canInstall} />
        ) : (
          <FreshnessIndicator updatedAt={updatedAt} now={now} />
        )}
      </div>
    </>
  );

  const tileClass = cn(
    "grid w-full content-start gap-2 rounded-card border bg-surface text-left text-text",
    row ? "grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 p-3" : "grid-cols-1 p-2",
    selected ? "border-info outline-1 -outline-offset-2 outline-info" : "border-line",
    className,
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={onSelect}
        onFocus={onFocus}
        tabIndex={tabIndex}
        aria-pressed={selected}
        data-stale={stale}
        data-stage={stage}
        data-tile-index={index}
        className={cn(tileClass, "focus-ring min-h-12 cursor-pointer hover:border-line-strong")}
      >
        {body}
      </button>
    );
  }
  return (
    <div data-stale={stale} data-stage={stage} className={tileClass}>
      {body}
    </div>
  );
}
