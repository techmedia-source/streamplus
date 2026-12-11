import { Check, Copy, Hourglass } from "lucide-react";
import { useEffect, useState } from "react";

import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

export interface CommandSnippetProps {
  /** What the command is, read out before it. */
  label: string;
  command: string;
  copyLabel: string;
  /** Why the command may not work yet; always shown with an icon. */
  notice?: string | undefined;
  onCopied?: (() => void) | undefined;
  className?: string | undefined;
}

/** A shell command to copy: the text stays selectable, the button copies all of it. */
export function CommandSnippet({
  label,
  command,
  copyLabel,
  notice,
  onCopied,
  className,
}: CommandSnippetProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2_000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      onCopied?.();
    } catch {
      // No clipboard access: the text can still be selected by hand.
    }
  };

  return (
    <div className={cn("grid gap-3", className)}>
      {notice ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-button border border-warn p-3 text-sm font-semibold"
        >
          <Hourglass aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
          <span>{notice}</span>
        </p>
      ) : null}
      <pre
        aria-label={label}
        tabIndex={0}
        className="focus-ring overflow-x-auto rounded-button border border-line-strong bg-bg p-3 font-mono text-xs leading-relaxed text-text select-all"
      >
        {command}
      </pre>
      <button
        type="button"
        onClick={() => void copy()}
        className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 justify-self-start rounded-button bg-info px-4 text-base font-semibold text-on-info"
      >
        {copied ? (
          <Check aria-hidden="true" className="size-5" />
        ) : (
          <Copy aria-hidden="true" className="size-5" />
        )}
        <span aria-live="polite">{copied ? t("common.copied") : copyLabel}</span>
      </button>
    </div>
  );
}
