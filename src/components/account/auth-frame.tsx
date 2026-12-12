import type { ReactNode } from "react";

import { BrandLogo, LocaleToggle, ThemeToggle } from "@/components/streamplus";
import { useI18n } from "@/i18n";

/** Centred frame for the screens shown before the app: sign-in, invitation, first steps. */
export function AuthFrame({
  title,
  description,
  children,
  footer,
  presentation,
  presentationHeading,
}: {
  title: string | null;
  description?: string | undefined;
  children: ReactNode;
  footer?: ReactNode;
  presentation?: ReactNode;
  presentationHeading?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <header className="flex min-h-14 items-center justify-end gap-3 px-4 pt-[env(safe-area-inset-top)]">
        <div className="flex gap-2">
          <ThemeToggle />
          <LocaleToggle />
        </div>
      </header>
      <main className={presentation ? "mx-auto grid w-full max-w-6xl flex-1 content-center items-start gap-8 px-5 pb-10 pt-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-16 lg:gap-y-10 lg:py-12" : "flex flex-1 items-start justify-center px-4 py-8 sm:items-center"}>
        {presentationHeading ? <div className="min-w-0 lg:col-span-2">{presentationHeading}</div> : null}
        {presentation}
        <div className="mx-auto grid w-full max-w-md grid-cols-1 gap-6">
          {/* Original vertical logo with pay off, at its approved minimum width. */}
          <div className={presentation ? "hidden" : "@container mb-4 w-full"}>
            <BrandLogo payoff className="mx-auto hidden w-80 @[320px]:block" />
            <BrandLogo className="mx-auto w-64 max-w-full @[320px]:hidden" />
          </div>
          {title || description ? (
            <div className="grid gap-1">
              {title ? <h1 className="text-xl font-semibold">{title}</h1> : null}
              {description ? <p className="text-sm text-text-muted">{description}</p> : null}
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-4 rounded-card border border-line bg-surface p-4">
            {children}
          </div>
          {footer ? <div className="grid gap-2 text-sm text-text-muted">{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}
