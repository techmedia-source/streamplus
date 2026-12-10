import { LoaderCircle, TriangleAlert } from "lucide-react";
import { useId } from "react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

const controlClass =
  "focus-ring min-h-12 w-full rounded-button border border-line-strong bg-bg px-3 text-base text-text placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60";

interface FieldProps {
  label: string;
  hint?: string | undefined;
}

export function TextField({
  label,
  hint,
  className,
  ...props
}: FieldProps & ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={cn(controlClass, className)}
        {...props}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  hint,
  className,
  children,
  ...props
}: FieldProps & ComponentProps<"select">) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select id={id} className={cn(controlClass, "cursor-pointer", className)} {...props}>
        {children}
      </select>
      {hint ? <p className="text-xs text-text-muted">{hint}</p> : null}
    </div>
  );
}

/** Six-digit code from an authenticator app. */
export function CodeField({ label, ...props }: { label: string } & ComponentProps<"input">) {
  return (
    <TextField
      label={label}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      required
      className="font-mono tracking-[0.4em] tabular-nums"
      {...props}
    />
  );
}

type ButtonTone = "primary" | "secondary" | "error";

const toneClass: Record<ButtonTone, string> = {
  primary: "bg-info text-on-info",
  secondary: "border border-line-strong bg-surface text-text",
  error: "border border-error text-error",
};

export function ActionButton({
  tone = "primary",
  pending = false,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: { tone?: ButtonTone; pending?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending}
      className={cn(
        "focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-button px-4 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-60",
        toneClass[tone],
        className,
      )}
      {...props}
    >
      {pending ? (
        <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
      ) : null}
      {children}
    </button>
  );
}

/** Errors always carry an icon: colour alone never tells the state. */
export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 text-sm font-medium text-error">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className="grid grid-cols-1 gap-4 rounded-card border border-line bg-surface p-4">
      <div className="grid gap-1">
        <h2 className="text-base font-semibold">{title}</h2>
        {description ? <p className="text-sm text-text-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}
