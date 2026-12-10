import { ClientOnly, createFileRoute, notFound } from "@tanstack/react-router";

import { CatalogPage } from "@/components/catalog/catalog-page";
import { useI18n } from "@/i18n";
import { getCatalogAccess } from "@/lib/catalog-access.functions";

// Development tool: reachable in development environments and by signed-in owners and
// admins. Everyone else gets the standard not-found page.
export const Route = createFileRoute("/catalog")({
  // Rendered in the browser so the access check carries the signed-in user's session.
  ssr: false,
  beforeLoad: async () => {
    const { allowed } = await getCatalogAccess();
    if (!allowed) throw notFound();
  },
  head: () => ({
    meta: [
      { title: "Catalogo componenti · StreamPlus" },
      {
        name: "description",
        content: "Design system di StreamPlus: ogni componente in tutti gli stati.",
      },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Catalogo componenti · StreamPlus" },
      {
        property: "og:description",
        content: "Design system di StreamPlus: ogni componente in tutti gli stati.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Catalog,
});

function Catalog() {
  const { t } = useI18n();
  // The catalog shows clock times and ages: it renders in the browser, after load.
  return (
    <ClientOnly
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-bg text-sm text-text-muted">
          {t("catalog.loading")}
        </div>
      }
    >
      <CatalogPage />
    </ClientOnly>
  );
}
