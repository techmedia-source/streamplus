import { BellOff, LoaderCircle, X } from "lucide-react";
import { useId, useState, type ElementType } from "react";

import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { useI18n } from "@/i18n";
import { ALERT_NOTE_MAX, isAlertNoteValid, type AlertCloseKind } from "@/lib/alerts";
import { cn } from "@/lib/utils";

export interface AlertNoteSheetBodyProps {
  /** `silence` for a condition that lasts, `close` for a momentary event. */
  kind: AlertCloseKind;
  /** What the alert is about, e.g. "Unità disconnessa · IN 5". */
  subject: string;
  pending?: boolean | undefined;
  onConfirm: (note: string) => void;
  onCancel: () => void;
  titleAs?: ElementType | undefined;
  descriptionAs?: ElementType | undefined;
  className?: string | undefined;
}

/** The note asked to whoever silences or closes an alert by hand. */
export function AlertNoteSheetBody({
  kind,
  subject,
  pending = false,
  onConfirm,
  onCancel,
  titleAs: Title = "h2",
  descriptionAs: Description = "p",
  className,
}: AlertNoteSheetBodyProps) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const fieldId = useId();
  const valid = isAlertNoteValid(note);
  const Icon = kind === "silence" ? BellOff : X;
  return (
    <form
      className={cn("grid gap-4 p-4 text-text", className)}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !pending) onConfirm(note.trim());
      }}
    >
      <div className="grid gap-1">
        <Title className="text-lg font-semibold">
          {t(kind === "silence" ? "alert.silence.title" : "alert.close.title")}
        </Title>
        <Description className="text-sm text-text-muted">
          {t(kind === "silence" ? "alert.silence.body" : "alert.close.body")}
        </Description>
      </div>
      <p className="rounded-button border border-line bg-bg p-3 text-sm font-semibold break-words">{subject}</p>
      <div className="grid gap-1">
        <label htmlFor={fieldId} className="text-sm font-semibold">
          {t("alert.note.label")}
        </label>
        <textarea
          id={fieldId}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={ALERT_NOTE_MAX}
          rows={3}
          required
          className="focus-ring w-full rounded-button border border-line-strong bg-bg px-3 py-2 text-base text-text"
        />
        <p className="text-xs text-text-muted">{t("alert.note.hint")}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={onCancel}
          className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center rounded-button border border-line-strong bg-surface px-4 text-base font-semibold text-text"
        >
          {t("confirm.cancel")}
        </button>
        <button
          type="submit"
          disabled={!valid || pending}
          aria-busy={pending}
          className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-button bg-info px-4 text-base font-semibold text-on-info disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
          ) : (
            <Icon aria-hidden="true" className="size-5" />
          )}
          {t(kind === "silence" ? "alert.silence" : "alert.close")}
        </button>
      </div>
    </form>
  );
}

export interface AlertNoteSheetProps extends Omit<AlertNoteSheetBodyProps, "onCancel" | "titleAs" | "descriptionAs"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Bottom sheet asking for the note before an alert is silenced or closed by hand. */
export function AlertNoteSheet({ open, onOpenChange, ...body }: AlertNoteSheetProps) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
      <DrawerContent className="mx-auto max-w-xl rounded-t-card border-line bg-surface pb-4">
        <AlertNoteSheetBody
          {...body}
          titleAs={DrawerTitle}
          descriptionAs={DrawerDescription}
          onCancel={() => onOpenChange(false)}
        />
      </DrawerContent>
    </Drawer>
  );
}
