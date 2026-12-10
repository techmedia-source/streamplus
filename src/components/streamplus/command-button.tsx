import { LoaderCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export interface CommandButtonProps {
  label: string;
  icon: LucideIcon;
  /** `primary` for the main action of the moment, `secondary` for the others. */
  tone?: "primary" | "secondary";
  /** The command is on its way: the button waits for the real outcome. */
  pending?: boolean | undefined;
  disabled?: boolean | undefined;
  onPress: () => void;
  className?: string | undefined;
}

const toneClass = {
  primary: "bg-info text-on-info",
  secondary: "border border-line-strong bg-surface text-text",
} as const;

/** Large one-tap command of a live. Commands that stop a live use HoldToConfirmButton instead. */
export function CommandButton({
  label,
  icon: Icon,
  tone = "secondary",
  pending = false,
  disabled = false,
  onPress,
  className,
}: CommandButtonProps) {
  return (
    <button
      type="button"
      onClick={onPress}
      disabled={disabled || pending}
      aria-busy={pending}
      className={cn(
        "focus-ring inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-button px-4 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-60",
        toneClass[tone],
        className,
      )}
    >
      {pending ? (
        <LoaderCircle aria-hidden="true" className="size-5 shrink-0 motion-safe:animate-spin" />
      ) : (
        <Icon aria-hidden="true" className="size-5 shrink-0" />
      )}
      <span className="min-w-0 break-words">{label}</span>
    </button>
  );
}
