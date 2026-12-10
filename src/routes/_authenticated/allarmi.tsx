import { createFileRoute } from "@tanstack/react-router";
import { Bell } from "lucide-react";

import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const Route = createFileRoute("/_authenticated/allarmi")({
  head: () => ({
    meta: [
      { title: "Allarmi · StreamPlus" },
      { name: "description", content: "Allarmi: sezione di StreamPlus in preparazione." },
      { property: "og:title", content: "Allarmi · StreamPlus" },
      { property: "og:description", content: "Allarmi: sezione di StreamPlus in preparazione." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Section,
});

function Section() {
  return <SectionPlaceholder title="nav.alarms" icon={Bell} />;
}
