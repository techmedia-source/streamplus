import { createFileRoute } from "@tanstack/react-router";

import { DirettePage } from "@/components/dirette/dirette-page";

interface DiretteSearch {
  /** StreamHub filter. */
  hub?: string;
  /** State filter: live, connected, connecting or free. */
  stato?: string;
  /** Only the inputs assigned to me. */
  miei?: boolean;
  /** Input shown in the detail panel (from 1024 px). */
  sel?: string;
}

export const Route = createFileRoute("/_authenticated/dirette")({
  validateSearch: (search: Record<string, unknown>): DiretteSearch => ({
    ...(typeof search["hub"] === "string" && search["hub"] ? { hub: search["hub"] } : {}),
    ...(typeof search["stato"] === "string" && search["stato"] ? { stato: search["stato"] } : {}),
    ...(search["miei"] === true ? { miei: true } : {}),
    ...(typeof search["sel"] === "string" && search["sel"] ? { sel: search["sel"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Dirette · StreamPlus" },
      { name: "description", content: "Gli ingressi dei tuoi StreamHub, aggiornati in tempo reale." },
      { property: "og:title", content: "Dirette · StreamPlus" },
      {
        property: "og:description",
        content: "Gli ingressi dei tuoi StreamHub, aggiornati in tempo reale.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DirettePage,
});
