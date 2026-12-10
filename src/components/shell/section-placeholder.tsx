import type { LucideIcon } from "lucide-react";

import { useI18n, type MessageKey } from "@/i18n";

/** Title and empty state for a section whose operational screen is not built yet. */
export function SectionPlaceholder({ title, icon: Icon }: { title: MessageKey; icon: LucideIcon }) {
  const { t } = useI18n();
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <h1 className="text-xl font-semibold">{t(title)}</h1>
      <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-12 text-center">
        <Icon aria-hidden="true" className="size-8 text-offline" />
        <p className="text-sm text-text-muted">{t("section.empty")}</p>
      </div>
    </div>
  );
}
