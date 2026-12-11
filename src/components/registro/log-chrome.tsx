import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

const route = getRouteApi("/_authenticated/altro_/registro");

/** The two logs: commands sent to the StreamHubs, and changes to the organization's settings. */
export type LogKind = "comandi" | "amministrazione";
export const ADMIN_VIEW: LogKind = "amministrazione";

export function LogBackLink() {
  const { t } = useI18n();
  return (
    <Link
      to="/altro"
      className="focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t("nav.more")}
    </Link>
  );
}

/** Switch between the two logs; the filters of one do not carry over to the other. */
export function LogKindSwitch({ kind }: { kind: LogKind }) {
  const { t } = useI18n();
  const navigate = route.useNavigate();
  const options: { value: LogKind; label: string }[] = [
    { value: "comandi", label: t("log.kind.commands") },
    { value: "amministrazione", label: t("log.kind.admin") },
  ];
  return (
    <div
      role="group"
      aria-label={t("log.kind")}
      className="inline-flex gap-1 justify-self-start rounded-button border border-line-strong p-1"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={kind === option.value}
          onClick={() =>
            void navigate({
              to: ".",
              replace: true,
              search: option.value === ADMIN_VIEW ? { vista: ADMIN_VIEW } : {},
            })
          }
          className={cn(
            "focus-ring min-h-11 cursor-pointer rounded-button px-4 text-sm font-semibold",
            kind === option.value ? "bg-surface-raised text-text underline underline-offset-4" : "text-text-muted",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
