import { createFileRoute } from "@tanstack/react-router";


import { MappaPage } from "@/components/mappa/mappa-page";

export const Route = createFileRoute("/_authenticated/mappa")({
  validateSearch: (s: Record<string, unknown>): { sel?: string } => typeof s["sel"] === "string" && s["sel"] ? { sel: s["sel"] } : {},
  head: () => ({
    meta: [
      { title: "Mappa · StreamPlus" },
      { name: "description", content: "Ultima posizione e stato delle unità sul campo, aggiornati in tempo reale." },
      { property: "og:title", content: "Mappa · StreamPlus" },
      { property: "og:description", content: "Ultima posizione e stato delle unità sul campo, aggiornati in tempo reale." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MappaPage,
});
