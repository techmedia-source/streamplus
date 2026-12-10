import { createFileRoute } from "@tanstack/react-router";
import { SlidersHorizontal } from "lucide-react";

import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const Route = createFileRoute("/_authenticated/regia")({
  head: () => ({
    meta: [
      { title: "Regia · StreamPlus" },
      { name: "description", content: "Regia: sezione di StreamPlus in preparazione." },
      { property: "og:title", content: "Regia · StreamPlus" },
      { property: "og:description", content: "Regia: sezione di StreamPlus in preparazione." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Section,
});

function Section() {
  return <SectionPlaceholder title="nav.control" icon={SlidersHorizontal} />;
}
