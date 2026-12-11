import { Ban, CircleCheck, Clock, ClockAlert, LoaderCircle, OctagonAlert, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useI18n, type MessageKey } from "@/i18n";
import type { CommandPhase } from "@/lib/commands";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";

const view: Record<CommandPhase, { icon: LucideIcon; label: MessageKey; tone: string }> = {
  queued: { icon: Clock, label: "cmd.phase.queued", tone: "text-text-muted" },
  running: { icon: LoaderCircle, label: "cmd.phase.running", tone: "text-info" },
  done_late: { icon: ClockAlert, label: "cmd.phase.doneLate", tone: "text-warn" },
  sent_unverifiable: { icon: TriangleAlert, label: "cmd.phase.sentUnverifiable", tone: "text-warn" },
  done: { icon: CircleCheck, label: "cmd.phase.done", tone: "text-ready" },
  failed: { icon: OctagonAlert, label: "cmd.phase.failed", tone: "text-error" },
  expired: { icon: ClockAlert, label: "cmd.phase.expired", tone: "text-warn" },
  rejected: { icon: Ban, label: "cmd.phase.rejected", tone: "text-error" },
  // Accepted by StreamHub but never seen in its state: amber, never the green of "done".
  unverified: { icon: TriangleAlert, label: "cmd.phase.unverified", tone: "text-warn" },
};

/** Outcome of a command as icon plus text: colour never tells it alone. */
export function CommandPhaseBadge({
  phase,
  className,
}: {
  phase: CommandPhase;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const { icon: Icon, label, tone } = view[phase];
  return (
    <span
      data-phase={phase}
      className={cn("inline-flex items-center gap-1.5 text-xs font-semibold", tone, className)}
    >
      <Icon
        aria-hidden="true"
        className={cn("size-3.5 shrink-0", phase === "running" && "motion-safe:animate-spin")}
      />
      {t(label)}
    </span>
  );
}

export interface CommandStatusRowProps {
  /** The command in words, e.g. "Avvia diretta". */
  label: string;
  phase: CommandPhase;
  /** Error of a failed command, already in words: never the code the Agent wrote. */
  error?: string | null | undefined;
  /** Time the command was sent, epoch milliseconds. */
  sentAt: number;
  className?: string | undefined;
}

/** One command and its real state: queued, running, done, failed with its error, expired. */
export function CommandStatusRow({ label, phase, error, sentAt, className }: CommandStatusRowProps) {
  const { localeTag } = useI18n();
  return (
    <li
      data-phase={phase}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 rounded-button border border-line bg-bg px-3 py-2",
        className,
      )}
    >
      <span className="min-w-0 text-sm font-semibold break-words">{label}</span>
      <CommandPhaseBadge phase={phase} className="max-w-48 text-right" />
      <span className="col-span-2 min-w-0 text-xs break-words text-text-muted">
        <span className="tabular-nums">{formatClock(sentAt, localeTag)}</span>
        {(phase === "failed" || phase === "done_late") && error ? ` · ${error}` : null}
      </span>
    </li>
  );
}
