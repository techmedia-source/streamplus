import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight } from "lucide-react";

import { LocaleToggle, ThemeToggle } from "@/components/streamplus";
import { useI18n } from "@/i18n";
import { getCatalogAccess } from "@/lib/catalog-access.functions";

export const Route = createFileRoute("/_authenticated/altro")({
  head: () => ({
    meta: [
      { title: "Altro · StreamPlus" },
      { name: "description", content: "Aspetto, lingua e strumenti di StreamPlus." },
      { property: "og:title", content: "Altro · StreamPlus" },
      { property: "og:description", content: "Aspetto, lingua e strumenti di StreamPlus." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: More,
});

function More() {
  const { t } = useI18n();
  const checkAccess = useServerFn(getCatalogAccess);
  const access = useQuery({ queryKey: ["catalog-access"], queryFn: () => checkAccess() });

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <h1 className="text-xl font-semibold">{t("nav.more")}</h1>

      <section className="grid gap-3 rounded-card border border-line bg-surface p-4">
        <h2 className="text-base font-semibold">{t("more.appearance")}</h2>
        <div className="flex flex-wrap gap-3">
          <ThemeToggle />
          <LocaleToggle />
        </div>
      </section>

      {access.data?.allowed ? (
        <section className="grid gap-3 rounded-card border border-line bg-surface p-4">
          <h2 className="text-base font-semibold">{t("more.tools")}</h2>
          <Link
            to="/catalog"
            className="focus-ring inline-flex min-h-12 items-center justify-between gap-3 rounded-button border border-line-strong px-4 text-base font-semibold"
          >
            {t("app.openCatalog")}
            <ArrowRight aria-hidden="true" className="size-5" />
          </Link>
        </section>
      ) : null}
    </div>
  );
}
