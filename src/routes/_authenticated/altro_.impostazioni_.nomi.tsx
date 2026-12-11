import { createFileRoute } from "@tanstack/react-router";

import { NamesPage } from "@/components/impostazioni/names-page";

export const Route = createFileRoute("/_authenticated/altro_/impostazioni_/nomi")({
  head: () => ({
    meta: [
      { title: "Nomi di ingressi e uscite · StreamPlus" },
      { name: "description", content: "Nomi personalizzati di ingressi e uscite." },
      { property: "og:title", content: "Nomi di ingressi e uscite · StreamPlus" },
      { property: "og:description", content: "Nomi personalizzati di ingressi e uscite." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: NamesPage,
});
