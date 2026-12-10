import { ArrowRight, LoaderCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ElementType } from "react";

import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

import { actionToneClass, type ActionTone } from "./status";

export interface ConfirmDetail {
  label: string;
  value: string;
}

export interface ConfirmSheetBodyProps {
  title: string;
  description: string;
  /** What the action touches, e.g. source and destination of a routing. */
  details?: ConfirmDetail[] | undefined;
  confirmLabel: string;
  /** `info` for routing, `onair` (red) only to stop or eject a live feed, `error` for the rest. */
  tone?: ActionTone | undefined;
  icon?: LucideIcon | undefined;
  pending?: boolean | undefined;
  onConfirm: () => void;
  onCancel: () => void;
  /** Elements used for title and description, so a dialog can supply its own. */
  titleAs?: ElementType | undefined;
  descriptionAs?: ElementType | undefined;
  className?: string | undefined;
}

/** The content of the confirmation sheet, usable on its own inside any container. */
export function ConfirmSheetBody({
  title,
  description,
  details,
  confirmLabel,
  tone = "info",
  icon: Icon,
  pending = false,
  onConfirm,
  onCancel,
  titleAs: Title = "h2",
  descriptionAs: Description = "p",
  className,
}: ConfirmSheetBodyProps) {
  const { t } = useI18n();
  return (
    <div className={cn("grid gap-4 p-4 text-text", className)}>
      <div className="grid gap-1">
        <Title className="text-lg font-semibold">{title}</Title>
        <Description className="text-sm text-text-muted">{description}</Description>
      </div>

      {details && details.length > 0 ? (
        <dl className="grid gap-2 rounded-button border border-line bg-bg p-3 sm:flex sm:items-center sm:gap-3">
          {details.map((detail, index) => (
            <div key={detail.label} className="flex min-w-0 items-center gap-3 sm:flex-1">
              {index > 0 ? (
                <ArrowRight
                  aria-hidden="true"
                  className="hidden size-4 shrink-0 text-info sm:block"
                />
              ) : null}
              <div className="min-w-0">
                <dt className="text-xs text-text-muted">{detail.label}</dt>
                <dd className="truncate text-sm font-semibold">{detail.value}</dd>
              </div>
            </div>
          ))}
        </dl>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={onCancel}
          className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center rounded-button border border-line-strong bg-surface px-4 text-base font-semibold text-text sm:order-first"
        >
          {t("confirm.cancel")}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          aria-busy={pending}
          className={cn(
            "focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-button px-4 text-base font-semibold disabled:cursor-progress",
            actionToneClass[tone],
          )}
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
          ) : Icon ? (
            <Icon aria-hidden="true" className="size-5" />
          ) : null}
          {pending ? t("confirm.pending") : confirmLabel}
        </button>
      </div>
    </div>
  );
}

export interface ConfirmSheetProps extends Omit<
  ConfirmSheetBodyProps,
  "onCancel" | "titleAs" | "descriptionAs"
> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Bottom sheet asking to confirm an action that moves or stops a live feed. */
export function ConfirmSheet({ open, onOpenChange, ...body }: ConfirmSheetProps) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
      <DrawerContent className="mx-auto max-w-xl rounded-t-card border-line bg-surface pb-4">
        <ConfirmSheetBody
          {...body}
          titleAs={DrawerTitle}
          descriptionAs={DrawerDescription}
          onCancel={() => onOpenChange(false)}
        />
      </DrawerContent>
    </Drawer>
  );
}
