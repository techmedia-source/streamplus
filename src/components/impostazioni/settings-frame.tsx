import { Link } from "@tanstack/react-router";
import { ArrowLeft, Lock } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/i18n";

const backClass =
  "focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted";

/** Frame of every settings page: way back, title, and the notice for roles that may not open it. */
export function SettingsFrame({
  back,
  title,
  intro,
  allowed,
  children,
}: {
  back: "more" | "settings" | "hubs";
  title: string;
  intro?: string | undefined;
  allowed: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-6">
      {back === "more" ? (
        <Link to="/altro" className={backClass}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t("nav.more")}
        </Link>
      ) : back === "settings" ? (
        <Link to="/altro/impostazioni" className={backClass}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t("settings.title")}
        </Link>
      ) : (
        <Link to="/altro/impostazioni/streamhub" className={backClass}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t("install.back")}
        </Link>
      )}
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{title}</h1>
        {intro && allowed ? <p className="text-sm text-text-muted">{intro}</p> : null}
      </div>
      {allowed ? (
        children
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-12 text-center">
          <Lock aria-hidden="true" className="size-8 text-offline" />
          <p className="text-sm text-text-muted">{t("settings.restricted")}</p>
        </div>
      )}
    </div>
  );
}
