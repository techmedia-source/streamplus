import { createFileRoute } from "@tanstack/react-router";
import { Radio } from "lucide-react";

import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const Route = createFileRoute("/_authenticated/dirette")({
  head: () => ({
    meta: [
      { title: "Dirette · StreamPlus" },
      { name: "description", content: "Dirette: sezione di StreamPlus in preparazione." },
      { property: "og:title", content: "Dirette · StreamPlus" },
      { property: "og:description", content: "Dirette: sezione di StreamPlus in preparazione." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Section,
});

function Section() {
  return <SectionPlaceholder title="nav.live" icon={Radio} />;
}
