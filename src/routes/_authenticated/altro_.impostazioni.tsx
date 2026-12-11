import { createFileRoute } from "@tanstack/react-router";

import { SettingsPage } from "@/components/impostazioni/settings-page";

export const Route = createFileRoute("/_authenticated/altro_/impostazioni")({
  head: () => ({
    meta: [
      { title: "Impostazioni · StreamPlus" },
      { name: "description", content: "StreamHub, nomi, utenti e assegnazioni dell'organizzazione." },
      { property: "og:title", content: "Impostazioni · StreamPlus" },
      { property: "og:description", content: "StreamHub, nomi, utenti e assegnazioni dell'organizzazione." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});
