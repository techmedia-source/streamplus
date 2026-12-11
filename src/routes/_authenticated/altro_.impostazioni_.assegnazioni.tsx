import { createFileRoute } from "@tanstack/react-router";

import { AssignmentsPage } from "@/components/impostazioni/assignments-page";

export const Route = createFileRoute("/_authenticated/altro_/impostazioni_/assegnazioni")({
  head: () => ({
    meta: [
      { title: "Assegnazione degli ingressi · StreamPlus" },
      { name: "description", content: "Quali operatori comandano quali ingressi." },
      { property: "og:title", content: "Assegnazione degli ingressi · StreamPlus" },
      { property: "og:description", content: "Quali operatori comandano quali ingressi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AssignmentsPage,
});
