import { createFileRoute } from "@tanstack/react-router";

import { NotificationsPage } from "@/components/allarmi/notifications-page";

export const Route = createFileRoute("/_authenticated/altro_/notifiche")({
  head: () => ({
    meta: [
      { title: "Notifiche · StreamPlus" },
      { name: "description", content: "Notifiche degli allarmi su questo dispositivo e regole di allarme." },
      { property: "og:title", content: "Notifiche · StreamPlus" },
      {
        property: "og:description",
        content: "Notifiche degli allarmi su questo dispositivo e regole di allarme.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: NotificationsPage,
});
