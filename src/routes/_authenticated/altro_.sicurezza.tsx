import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { AuthenticatorsPanel } from "@/components/account/authenticators-panel";
import { useI18n } from "@/i18n";

export const Route = createFileRoute("/_authenticated/altro_/sicurezza")({
  head: () => ({
    meta: [
      { title: "Sicurezza · StreamPlus" },
      { name: "description", content: "App di autenticazione e codice di accesso a StreamPlus." },
      { property: "og:title", content: "Sicurezza · StreamPlus" },
      {
        property: "og:description",
        content: "App di autenticazione e codice di accesso a StreamPlus.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Security,
});

function Security() {
  const { t } = useI18n();
  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
      <Link
        to="/altro"
        className="focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("nav.more")}
      </Link>
      <h1 className="text-xl font-semibold">{t("more.security")}</h1>
      <AuthenticatorsPanel />
    </div>
  );
}
