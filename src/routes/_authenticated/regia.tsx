import { createFileRoute } from "@tanstack/react-router";

import { RegiaPage } from "@/components/regia/regia-page";

interface RegiaSearch {
  /** Kind of output shown below 1024 px: sdi, ndi or ip. */
  tipo?: string;
}

export const Route = createFileRoute("/_authenticated/regia")({
  validateSearch: (search: Record<string, unknown>): RegiaSearch => ({
    ...(typeof search["tipo"] === "string" && search["tipo"] ? { tipo: search["tipo"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Regia · StreamPlus" },
      { name: "description", content: "Manda gli ingressi attivi sulle uscite dei tuoi StreamHub." },
      { property: "og:title", content: "Regia · StreamPlus" },
      {
        property: "og:description",
        content: "Manda gli ingressi attivi sulle uscite dei tuoi StreamHub.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RegiaPage,
});
