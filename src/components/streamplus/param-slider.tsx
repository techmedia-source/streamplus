import * as SliderPrimitive from "@radix-ui/react-slider";
import { LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

export interface ParamSliderProps {
  label: string;
  min: number;
  max: number;
  step?: number;
  /** The real value reported by StreamHub; null when it reports none. */
  value: number | null;
  /** Turns a number into text with its unit, e.g. "1500 ms". */
  format: (value: number) => string;
  /** The command is on its way. */
  pending?: boolean | undefined;
  disabled?: boolean | undefined;
  /** Called once, when the thumb is released on a new value. */
  onCommit: (value: number) => void;
  className?: string | undefined;
}

/**
 * Slider of a live parameter. The command is sent when the thumb is released; the "current" value
 * always shows the real one, and the thumb goes back to it once the command has an outcome.
 */
export function ParamSlider({
  label,
  min,
  max,
  step = 1,
  value,
  format,
  pending = false,
  disabled = false,
  onCommit,
  className,
}: ParamSliderProps) {
  const { t } = useI18n();
  const labelId = useId();
  const [draft, setDraft] = useState<number | null>(null);
  const wasPending = useRef(pending);
  useEffect(() => {
    if (wasPending.current && !pending) setDraft(null);
    wasPending.current = pending;
  }, [pending]);

  const shown = draft ?? value ?? min;
  return (
    <div className={cn("grid gap-1", className)}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-sm">
        <span id={labelId} className="font-semibold">
          {label}
        </span>
        <span className="text-right tabular-nums text-text-muted">
          {t("slider.current", { value: value === null ? "—" : format(value) })}
        </span>
      </div>
      <SliderPrimitive.Root
        min={min}
        max={max}
        step={step}
        value={[shown]}
        disabled={disabled || pending}
        aria-labelledby={labelId}
        onValueChange={([next]) => {
          if (next !== undefined) setDraft(next);
        }}
        onValueCommit={([next]) => {
          if (next === undefined || next === value) {
            setDraft(null);
            return;
          }
          onCommit(next);
        }}
        className="relative flex min-h-12 w-full touch-none items-center select-none data-disabled:opacity-60"
      >
        <SliderPrimitive.Track className="relative h-2 w-full grow overflow-hidden rounded-full border border-line-strong bg-bg">
          <SliderPrimitive.Range className="absolute h-full bg-info" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-valuetext={format(shown)}
          className="focus-ring block size-7 cursor-grab rounded-full border-2 border-info bg-surface-raised active:cursor-grabbing"
        />
      </SliderPrimitive.Root>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs tabular-nums text-text-muted">
        <span>{format(min)}</span>
        <span className="flex items-center justify-center gap-1.5 text-center text-text">
          {pending ? (
            <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 motion-safe:animate-spin" />
          ) : null}
          {draft !== null && draft !== value ? t("slider.new", { value: format(draft) }) : null}
        </span>
        <span>{format(max)}</span>
      </div>
    </div>
  );
}
