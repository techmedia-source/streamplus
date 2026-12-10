import { createFileRoute } from "@tanstack/react-router";

import { AllarmiPage } from "@/components/allarmi/allarmi-page";

export const Route = createFileRoute("/_authenticated/allarmi")({
  head: () => ({
    meta: [
      { title: "Allarmi · StreamPlus" },
      { name: "description", content: "Allarmi aperti e storico delle dirette dell'organizzazione." },
      { property: "og:title", content: "Allarmi · StreamPlus" },
      {
        property: "og:description",
        content: "Allarmi aperti e storico delle dirette dell'organizzazione.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AllarmiPage,
});
