import { createFileRoute } from "@tanstack/react-router";
import { Map as MapIcon } from "lucide-react";

import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const Route = createFileRoute("/_authenticated/mappa")({
  head: () => ({
    meta: [
      { title: "Mappa · StreamPlus" },
      { name: "description", content: "Mappa: sezione di StreamPlus in preparazione." },
      { property: "og:title", content: "Mappa · StreamPlus" },
      { property: "og:description", content: "Mappa: sezione di StreamPlus in preparazione." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Section,
});

function Section() {
  return <SectionPlaceholder title="nav.map" icon={MapIcon} />;
}
