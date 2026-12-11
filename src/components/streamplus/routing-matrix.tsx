import {
  ArrowRight,
  CircleCheck,
  CirclePause,
  CirclePlay,
  CircleStop,
  Info,
  LoaderCircle,
  Lock,
  Minus,
  TriangleAlert,
  Unplug,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n, type MessageKey } from "@/i18n";
import type { InputStage } from "@/lib/inputs";
import {
  routeCommandType,
  type OutputKind,
  type OutputState,
  type RouteCell,
} from "@/lib/routing";
import { cn } from "@/lib/utils";

import { InputStageBadge } from "./input-stage-badge";

export interface MatrixRow {
  id: string;
  name: string;
  /** Slot of the input on its StreamHub, e.g. "IN 3". */
  slot: string;
  stage: InputStage;
}

export interface MatrixOutput {
  id: string;
  kind: OutputKind;
  name: string;
  /** Locked on its input by StreamHub: shown with a padlock, no command. */
  locked: boolean;
  state: OutputState;
  /** Name of the input the output carries now; null when it carries none. */
  sourceName: string | null;
}

export interface RoutingMatrixProps {
  /** What the table is, for screen readers. */
  caption: string;
  rows: MatrixRow[];
  /** Outputs by kind; pass one group to show a single kind (phones). */
  groups: { kind: OutputKind; outputs: MatrixOutput[] }[];
  cell: (row: MatrixRow, output: MatrixOutput) => RouteCell;
  onPick: (row: MatrixRow, output: MatrixOutput) => void;
  /** Preview of an input, shown at the start of its row from 1024 px. */
  thumbnail?: ((row: MatrixRow) => ReactNode) | undefined;
  /** Data older than 10 s: marks turn grey. Commands can still be sent. */
  stale?: boolean | undefined;
  /** Commands are off (Agent in test mode): the cells to route stay visible, disabled. */
  commandsOff?: boolean | undefined;
  className?: string | undefined;
}

const stateView: Record<OutputState, { icon: LucideIcon; label: MessageKey; tone: string }> = {
  playing: { icon: CirclePlay, label: "regia.output.playing", tone: "text-ready" },
  paused: { icon: CirclePause, label: "regia.output.paused", tone: "text-warn" },
  stopped: { icon: CircleStop, label: "regia.output.stopped", tone: "text-offline" },
  error: { icon: TriangleAlert, label: "regia.output.error", tone: "text-error" },
  absent: { icon: Unplug, label: "regia.output.absent", tone: "text-offline" },
};

const cellBase =
  "flex min-h-12 w-full min-w-20 flex-col items-center justify-center gap-0.5 rounded-button border px-1 text-xs font-semibold";

/**
 * Routing matrix of the Regia: one row per active input, one column per output, grouped by kind.
 * A cell shows what is true now and never anticipates a command: it changes when the real data
 * of the output arrives.
 */
export function RoutingMatrix({
  caption,
  rows,
  groups,
  cell,
  onPick,
  thumbnail,
  stale = false,
  commandsOff = false,
  className,
}: RoutingMatrixProps) {
  const { t } = useI18n();
  const outputs = groups.flatMap((group) => group.outputs);

  const renderCell = (row: MatrixRow, output: MatrixOutput) => {
    const state = cell(row, output);
    if (state === "current") {
      return (
        <div className={cn(cellBase, "border-info bg-surface-raised text-text")}>
          <CircleCheck
            aria-hidden="true"
            className={cn("size-5 shrink-0", stale ? "text-offline" : "text-ready")}
          />
          {t("regia.cell.current")}
        </div>
      );
    }
    if (state === "pending") {
      return (
        <div aria-busy="true" className={cn(cellBase, "border-info text-info")}>
          <LoaderCircle aria-hidden="true" className="size-5 shrink-0 motion-safe:animate-spin" />
          {t("regia.cell.pending")}
        </div>
      );
    }
    if (state === "locked") {
      return (
        <div className={cn(cellBase, "border-line text-text-muted")}>
          <Lock aria-hidden="true" className="size-5 shrink-0 text-offline" />
          {t("regia.cell.locked")}
        </div>
      );
    }
    if (state === "absent") {
      return (
        <div className={cn(cellBase, "border-transparent text-text-muted")}>
          <Unplug aria-hidden="true" className="size-5 shrink-0 text-offline" />
          <span className="sr-only">{t("regia.output.absent")}</span>
        </div>
      );
    }
    if (state === "readonly") {
      return (
        <div className={cn(cellBase, "border-transparent text-text-muted")}>
          <Minus aria-hidden="true" className="size-5 shrink-0 text-offline" />
          <span className="sr-only">{t("regia.ndi.note")}</span>
        </div>
      );
    }
    return (
      <button
        type="button"
        disabled={state === "waiting" || commandsOff}
        onClick={() => onPick(row, output)}
        aria-label={t("regia.cell.send", { input: row.name, output: output.name })}
        className={cn(
          cellBase,
          "focus-ring cursor-pointer border-dashed border-line-strong bg-bg text-text-muted hover:border-info hover:text-text disabled:cursor-not-allowed disabled:opacity-60",
        )}
      >
        <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
        {t("regia.cell.route")}
      </button>
    );
  };

  return (
    <div
      data-matrix
      data-stale={stale ? "true" : undefined}
      className={cn("overflow-x-auto rounded-card border border-line bg-surface", className)}
    >
      <table className="w-full border-separate border-spacing-0 text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th
              scope="col"
              rowSpan={2}
              className="sticky left-0 z-10 w-36 min-w-36 border-b border-line bg-surface px-3 py-2 align-bottom text-xs font-semibold text-text-muted lg:w-72 lg:min-w-72"
            >
              {t("regia.col.input")}
            </th>
            {groups.map((group) => (
              <th
                key={group.kind}
                scope="colgroup"
                colSpan={group.outputs.length}
                className="border-l border-line px-2 pt-2 text-xs font-semibold text-text-muted"
              >
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm text-text">{group.kind.toUpperCase()}</span>
                  {routeCommandType(group.kind) === null ? (
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Info aria-hidden="true" className="size-3.5 shrink-0 text-offline" />
                      {t("regia.ndi.note")}
                    </span>
                  ) : null}
                </span>
              </th>
            ))}
          </tr>
          <tr>
            {groups.flatMap((group) =>
              group.outputs.map((output, index) => {
                const view = stateView[output.state];
                return (
                  <th
                    key={output.id}
                    scope="col"
                    data-output={output.id}
                    className={cn(
                      "min-w-28 border-b border-line px-2 py-2 align-top font-normal",
                      index === 0 && "border-l",
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-text">
                      <span className="min-w-0 truncate">{output.name}</span>
                      {output.locked ? (
                        <Lock
                          role="img"
                          aria-label={t("regia.output.locked")}
                          className="size-4 shrink-0 text-offline"
                        />
                      ) : null}
                    </span>
                    <span className="block truncate text-xs text-text-muted">
                      {output.sourceName ?? t("regia.output.free")}
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-xs font-medium text-text-muted",
                      )}
                    >
                      <view.icon
                        aria-hidden="true"
                        className={cn("size-3.5 shrink-0", stale ? "text-offline" : view.tone)}
                      />
                      {t(view.label)}
                    </span>
                  </th>
                );
              }),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-row={row.id}>
              <th
                scope="row"
                className="sticky left-0 z-10 border-b border-line bg-surface px-3 py-2 font-normal"
              >
                <span className="flex min-w-0 items-center gap-3">
                  {thumbnail ? (
                    <span className="hidden w-24 shrink-0 lg:block">{thumbnail(row)}</span>
                  ) : null}
                  <span className="grid min-w-0 gap-1">
                    <span className="truncate text-sm font-semibold text-text">{row.name}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <InputStageBadge stage={row.stage} stale={stale} />
                      <span className="text-xs text-text-muted tabular-nums">{row.slot}</span>
                    </span>
                  </span>
                </span>
              </th>
              {groups.flatMap((group) =>
                group.outputs.map((output, index) => (
                  <td
                    key={output.id}
                    data-cell={`${row.id}:${output.id}`}
                    className={cn("border-b border-line p-1.5", index === 0 && "border-l")}
                  >
                    {renderCell(row, output)}
                  </td>
                )),
              )}
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={outputs.length + 1}
                className="px-3 py-8 text-center text-sm text-text-muted"
              >
                {t("regia.empty.inputs")}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
