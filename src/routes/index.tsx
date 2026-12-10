import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight } from "lucide-react";

import { LocaleToggle, ThemeToggle } from "@/components/streamplus";
import { useI18n } from "@/i18n";
import { getCatalogAccess } from "@/lib/catalog-access.functions";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "StreamPlus · Control room in tasca" },
      {
        name: "description",
        content: "Gestisci dal telefono le dirette che arrivano sui tuoi Haivision StreamHub.",
      },
      { property: "og:title", content: "StreamPlus · Control room in tasca" },
      {
        property: "og:description",
        content: "Gestisci dal telefono le dirette che arrivano sui tuoi Haivision StreamHub.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { t } = useI18n();
  const checkAccess = useServerFn(getCatalogAccess);
  const access = useQuery({ queryKey: ["catalog-access"], queryFn: () => checkAccess() });

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 text-text">
      <div className="grid w-full max-w-md gap-6">
        <div className="grid gap-2">
          <p className="text-xs font-semibold tracking-wide text-text-muted uppercase">
            {t("app.tagline")}
          </p>
          <h1 className="text-2xl font-semibold">StreamPlus</h1>
          <p className="text-base text-text-muted">{t("app.description")}</p>
          <p className="text-sm text-text-muted">{t("app.inProgress")}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <ThemeToggle />
          <LocaleToggle />
        </div>
        {access.data?.allowed ? (
          <Link
            to="/catalog"
            className="focus-ring inline-flex min-h-12 items-center justify-between gap-3 rounded-button bg-info px-4 text-base font-semibold text-on-info"
          >
            {t("app.openCatalog")}
            <ArrowRight aria-hidden="true" className="size-5" />
          </Link>
        ) : null}
      </div>
    </main>
  );
}
