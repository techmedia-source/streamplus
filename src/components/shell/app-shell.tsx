import { Link } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { BrandLogo } from "@/components/streamplus/brand";
import { useI18n } from "@/i18n";
import { BRAND_DEFAULT, brandLabelKey } from "@/lib/brand";
import type { OrgRole } from "@/lib/roles";
import { cn } from "@/lib/utils";

import { DetailPanelContext } from "./detail-panel";
import { LiveBrandWatcher } from "./live-brand";
import { navItemsFor } from "./nav-items";

/** Number of open alerts on the Alarms entry: the error colour with the count, read out in words. */
function AlarmBadge({ value, className }: { value: string; className?: string }) {
  const { t } = useI18n();
  return (
    <span
      data-alarm-badge
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-error px-1.5 text-xs font-semibold text-on-error tabular-nums",
        className,
      )}
    >
      <span aria-hidden="true">{value}</span>
      <span className="sr-only">{t("alert.badge", { count: value })}</span>
    </span>
  );
}

/**
 * App frame. Below 1024 px: top bar, content, bottom navigation. From 1024 px: sidebar on the
 * left, status bar on top, content in the centre and, while a section fills it, a 400 px detail panel on the right.
 */
export function AppShell({
  children,
  headerEnd,
  role,
  orgId,
  alarmBadge,
}: {
  /** Open alerts, as shown on the Alarms tab ("3", "99+"); nothing when there is none. */
  alarmBadge?: string | null | undefined;
  children: ReactNode;
  /** Role in the organization in use: sections it may not open are left out of the navigation. */
  role?: OrgRole | undefined;
  /** Organization in use: the logo follows the state of its live feeds. */
  orgId?: string | undefined;
  /** Shown at the end of the top bar: the organization in use. */
  headerEnd?: ReactNode;
}) {
  const { t } = useI18n();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [users, setUsers] = useState(0);
  const retain = useCallback(() => {
    setUsers((count) => count + 1);
    return () => setUsers((count) => count - 1);
  }, []);
  const slot = useMemo(() => ({ container, retain }), [container, retain]);
  const items = navItemsFor(role);
  const [brand, setBrand] = useState(BRAND_DEFAULT);
  const brandKey = brandLabelKey(brand);
  const brandLabel = brandKey ? t(brandKey) : undefined;

  return (
    <DetailPanelContext.Provider value={slot}>
    {orgId ? <LiveBrandWatcher key={orgId} orgId={orgId} onChange={setBrand} /> : null}
    <div className="flex min-h-dvh bg-bg text-text">
      <nav
        aria-label={t("nav.aria")}
        className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r border-line bg-surface p-3 lg:flex"
      >
        <div className="grid gap-2 px-3 pt-3 pb-5">
          <BrandLogo
            layout="horizontal"
            dot={brand.dot}
            degraded={brand.degraded}
            label={brandLabel}
            className="w-44"
          />
          {brandLabel ? (
            <p data-brand-state className="text-xs text-text-muted">{brandLabel}</p>
          ) : null}
        </div>
        {items.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="focus-ring flex min-h-12 items-center gap-3 rounded-button border-l-4 border-transparent px-3 text-base font-medium text-text-muted hover:text-text data-[status=active]:border-info data-[status=active]:bg-surface-raised data-[status=active]:font-semibold data-[status=active]:text-text"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            {t(label)}
            {to === "/allarmi" && alarmBadge ? <AlarmBadge value={alarmBadge} className="ml-auto" /> : null}
          </Link>
        ))}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 items-center gap-3 border-b border-line bg-surface px-4 pt-[env(safe-area-inset-top)]">
          <BrandLogo
            layout="horizontal"
            dot={brand.dot}
            degraded={brand.degraded}
            label={brandLabel}
            className="w-36 lg:hidden"
          />
          <p className="hidden text-sm text-text-muted lg:block">{t("app.tagline")}</p>
          {headerEnd ? <div className="ml-auto flex min-w-0 items-center">{headerEnd}</div> : null}
        </header>

        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 px-4 py-6 pb-28 lg:pb-6">{children}</main>
          <aside
            ref={setContainer}
            aria-label={t("shell.detail")}
            className={cn(
              "sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-100 shrink-0 overflow-y-auto border-l border-line bg-surface p-4",
              users > 0 && "lg:block",
            )}
          />
        </div>
      </div>

      <nav
        aria-label={t("nav.aria")}
        className="fixed inset-x-0 bottom-0 z-40 grid auto-cols-fr grid-flow-col border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {items.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="focus-ring -outline-offset-2 flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 border-t-2 border-transparent px-1 text-xs font-medium text-text-muted data-[status=active]:border-info data-[status=active]:font-semibold data-[status=active]:text-text"
          >
            <span className="relative">
              <Icon aria-hidden="true" className="size-6 shrink-0" />
              {to === "/allarmi" && alarmBadge ? (
                <AlarmBadge value={alarmBadge} className="absolute -top-2 left-4" />
              ) : null}
            </span>
            <span className="max-w-full truncate">{t(label)}</span>
          </Link>
        ))}
      </nav>
    </div>
    </DetailPanelContext.Provider>
  );
}
