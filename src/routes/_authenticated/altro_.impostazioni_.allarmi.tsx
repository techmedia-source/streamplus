import { createFileRoute } from "@tanstack/react-router";

import { AlertRulesPage } from "@/components/impostazioni/alert-rules-page";

export const Route = createFileRoute("/_authenticated/altro_/impostazioni_/allarmi")({
  head: () => ({
    meta: [
      { title: "Regole di allarme · StreamPlus" },
      { name: "description", content: "Soglie, durate, fasce orarie e destinatari degli allarmi." },
      { property: "og:title", content: "Regole di allarme · StreamPlus" },
      { property: "og:description", content: "Soglie, durate, fasce orarie e destinatari degli allarmi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AlertRulesPage,
});
