import { Check, LoaderCircle, Square } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

import { actionToneClass } from "./status";

export const HOLD_DURATION_MS = 2000;
const CONFIRMED_DISPLAY_MS = 1500;
const RING_RADIUS = 13;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

type Phase = "idle" | "holding" | "confirmed";

export interface HoldToConfirmButtonProps {
  label: string;
  /** `onair` (red) only to stop or eject a live feed; `error` for other destructive actions. */
  tone?: "onair" | "error";
  onConfirm: () => void;
  disabled?: boolean;
  /** The command is on its way: the button is busy and cannot be held. */
  pending?: boolean;
  durationMs?: number;
  icon?: LucideIcon;
  /** Catalog only: freezes the ring at a fraction between 0 and 1. */
  previewProgress?: number | undefined;
  className?: string | undefined;
}

/**
 * Confirms only after an uninterrupted hold (2 s by default) with pointer, Space or Enter.
 * Releasing, leaving the button or losing focus cancels. Vibrates on confirm where supported.
 */
export function HoldToConfirmButton({
  label,
  tone = "onair",
  onConfirm,
  disabled = false,
  pending = false,
  durationMs = HOLD_DURATION_MS,
  icon: Icon = Square,
  previewProgress,
  className,
}: HoldToConfirmButtonProps) {
  const { t } = useI18n();
  const hintId = useId();
  const [phase, setPhase] = useState<Phase>("idle");
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;
  const inactive = disabled || pending;

  const clearHold = useCallback(() => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    if (!holdTimer.current) return;
    clearHold();
    setPhase("idle");
  }, [clearHold]);

  const start = () => {
    if (inactive || holdTimer.current || phase === "confirmed") return;
    setPhase("holding");
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      setPhase("confirmed");
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(60);
      }
      onConfirmRef.current();
      resetTimer.current = setTimeout(() => setPhase("idle"), CONFIRMED_DISPLAY_MS);
    }, durationMs);
  };

  useEffect(() => {
    if (inactive) cancel();
  }, [inactive, cancel]);

  useEffect(
    () => () => {
      clearHold();
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [clearHold],
  );

  const isHoldKey = (key: string) => key === " " || key === "Enter";
  const progress = previewProgress ?? (phase === "idle" ? 0 : 1);
  const text = pending
    ? t("hold.pending")
    : phase === "holding"
      ? t("hold.holding")
      : phase === "confirmed"
        ? t("hold.confirmed")
        : label;
  const CenterIcon = phase === "confirmed" ? Check : Icon;

  return (
    <div className={cn("grid gap-2", className)}>
      <button
        type="button"
        disabled={disabled}
        aria-disabled={inactive}
        aria-busy={pending}
        aria-describedby={hintId}
        data-phase={phase}
        onPointerDown={(event) => {
          if (event.button > 0) return;
          start();
        }}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onBlur={cancel}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (!isHoldKey(event.key)) return;
          event.preventDefault();
          if (!event.repeat) start();
        }}
        onKeyUp={(event) => {
          if (isHoldKey(event.key)) cancel();
        }}
        className={cn(
          "focus-ring inline-flex min-h-14 w-full touch-none items-center gap-3 rounded-button px-4 text-left text-base font-semibold select-none",
          disabled
            ? "cursor-not-allowed border border-line bg-surface-raised text-text-muted"
            : cn(actionToneClass[tone], pending ? "cursor-progress" : "cursor-pointer"),
        )}
      >
        <span className="relative flex size-8 shrink-0 items-center justify-center">
          {pending ? (
            <LoaderCircle aria-hidden="true" className="size-6 motion-safe:animate-spin" />
          ) : (
            <>
              <svg aria-hidden="true" viewBox="0 0 32 32" className="absolute inset-0 -rotate-90">
                <circle
                  cx="16"
                  cy="16"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  opacity="0.35"
                />
                <circle
                  data-testid="hold-ring"
                  cx="16"
                  cy="16"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={RING_LENGTH}
                  strokeDashoffset={RING_LENGTH * (1 - progress)}
                  style={{
                    transition:
                      previewProgress !== undefined
                        ? "none"
                        : phase === "holding"
                          ? `stroke-dashoffset ${durationMs}ms linear`
                          : "stroke-dashoffset 150ms ease-out",
                  }}
                />
              </svg>
              <CenterIcon aria-hidden="true" className="size-3.5" fill="currentColor" />
            </>
          )}
        </span>
        <span className="min-w-0 flex-1">{text}</span>
      </button>
      <p id={hintId} className="text-xs text-text-muted">
        {t("hold.hint", { seconds: durationMs / 1000 })}
      </p>
      <span role="status" className="sr-only">
        {phase === "idle" ? "" : text}
      </span>
    </div>
  );
}
