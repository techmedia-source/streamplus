import { createFileRoute } from "@tanstack/react-router";

import { StreamhubsPage } from "@/components/impostazioni/streamhubs-page";

export const Route = createFileRoute("/_authenticated/altro_/impostazioni_/streamhub")({
  head: () => ({
    meta: [
      { title: "StreamHub · StreamPlus" },
      { name: "description", content: "Elenco degli StreamHub, installazione e revoca dell'Agent." },
      { property: "og:title", content: "StreamHub · StreamPlus" },
      { property: "og:description", content: "Elenco degli StreamHub, installazione e revoca dell'Agent." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: StreamhubsPage,
});
