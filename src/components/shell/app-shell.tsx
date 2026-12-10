import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useI18n } from "@/i18n";

import { navItems } from "./nav-items";

/**
 * App frame. Below 1024 px: top bar, content, bottom navigation. From 1024 px: sidebar on the
 * left, status bar on top, content in the centre and (from 1280 px) the detail panel on the right.
 */
export function AppShell({
  children,
  headerEnd,
}: {
  children: ReactNode;
  /** Shown at the end of the top bar: the organization in use. */
  headerEnd?: ReactNode;
}) {
  const { t } = useI18n();

  return (
    <div className="flex min-h-dvh bg-bg text-text">
      <nav
        aria-label={t("nav.aria")}
        className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r border-line bg-surface p-3 lg:flex"
      >
        <p className="px-3 pt-2 pb-4 text-lg font-semibold">StreamPlus</p>
        {navItems.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="focus-ring flex min-h-12 items-center gap-3 rounded-button border-l-4 border-transparent px-3 text-base font-medium text-text-muted hover:text-text data-[status=active]:border-info data-[status=active]:bg-surface-raised data-[status=active]:font-semibold data-[status=active]:text-text"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            {t(label)}
          </Link>
        ))}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 items-center gap-3 border-b border-line bg-surface px-4 pt-[env(safe-area-inset-top)]">
          <p className="text-base font-semibold lg:hidden">StreamPlus</p>
          <p className="hidden text-sm text-text-muted lg:block">{t("app.tagline")}</p>
          {headerEnd ? <div className="ml-auto flex min-w-0 items-center">{headerEnd}</div> : null}
        </header>

        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 px-4 py-6 pb-28 lg:pb-6">{children}</main>
          <aside
            aria-label={t("shell.detail")}
            className="hidden w-96 shrink-0 border-l border-line bg-surface p-4 xl:block"
          >
            <p className="text-sm font-semibold">{t("shell.detail")}</p>
            <p className="mt-1 text-sm text-text-muted">{t("shell.detail.empty")}</p>
          </aside>
        </div>
      </div>

      <nav
        aria-label={t("nav.aria")}
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {navItems.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="focus-ring -outline-offset-2 flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 border-t-2 border-transparent px-1 text-xs font-medium text-text-muted data-[status=active]:border-info data-[status=active]:font-semibold data-[status=active]:text-text"
          >
            <Icon aria-hidden="true" className="size-6 shrink-0" />
            <span className="max-w-full truncate">{t(label)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
