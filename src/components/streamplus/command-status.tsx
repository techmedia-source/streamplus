import { Ban, CircleCheck, Clock, ClockAlert, LoaderCircle, OctagonAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useI18n, type MessageKey } from "@/i18n";
import type { CommandStatus } from "@/lib/commands";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";

const view: Record<CommandStatus, { icon: LucideIcon; label: MessageKey; tone: string }> = {
  queued: { icon: Clock, label: "cmd.phase.queued", tone: "text-text-muted" },
  running: { icon: LoaderCircle, label: "cmd.phase.running", tone: "text-info" },
  done: { icon: CircleCheck, label: "cmd.phase.done", tone: "text-ready" },
  failed: { icon: OctagonAlert, label: "cmd.phase.failed", tone: "text-error" },
  expired: { icon: ClockAlert, label: "cmd.phase.expired", tone: "text-warn" },
  rejected: { icon: Ban, label: "cmd.phase.rejected", tone: "text-error" },
};

export interface CommandStatusRowProps {
  /** The command in words, e.g. "Avvia diretta". */
  label: string;
  phase: CommandStatus;
  /** Error reported by the Agent when the command failed. */
  error?: string | null | undefined;
  /** Time the command was sent, epoch milliseconds. */
  sentAt: number;
  className?: string | undefined;
}

/** One command and its real state: queued, running, done, failed with its error, expired. */
export function CommandStatusRow({ label, phase, error, sentAt, className }: CommandStatusRowProps) {
  const { t, localeTag } = useI18n();
  const { icon: Icon, label: phaseLabel, tone } = view[phase];
  return (
    <li
      data-phase={phase}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-button border border-line bg-bg px-3 py-2",
        className,
      )}
    >
      <span className="min-w-0 text-sm font-semibold break-words">{label}</span>
      <span className={cn("inline-flex items-center gap-1.5 text-xs font-semibold", tone)}>
        <Icon
          aria-hidden="true"
          className={cn("size-3.5 shrink-0", phase === "running" && "motion-safe:animate-spin")}
        />
        {t(phaseLabel)}
      </span>
      <span className="col-span-2 min-w-0 text-xs break-words text-text-muted">
        <span className="tabular-nums">{formatClock(sentAt, localeTag)}</span>
        {phase === "failed" && error ? ` · ${error}` : null}
      </span>
    </li>
  );
}
