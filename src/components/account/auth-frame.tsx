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
  presentationBrand,
}: {
  title: string | null;
  description?: string | undefined;
  children: ReactNode;
  footer?: ReactNode;
  presentation?: ReactNode;
  presentationHeading?: ReactNode;
  presentationBrand?: ReactNode;
}) {
  const { t } = useI18n();
  const heading = title || description ? (
    <div className="grid gap-1">
      {title ? <h1 className={presentation ? "text-xl font-semibold tracking-tight sm:text-2xl" : "text-xl font-semibold"}>{title}</h1> : null}
      {description ? <p className="text-sm text-text-muted">{description}</p> : null}
    </div>
  ) : null;
  const form = <div className="grid grid-cols-1 content-center gap-4 rounded-card border border-line bg-surface p-4">{children}</div>;
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <header className="flex min-h-14 items-center justify-end gap-3 px-4 pt-[env(safe-area-inset-top)]">
        <div className="flex gap-2">
          <ThemeToggle />
          <LocaleToggle />
        </div>
      </header>
      <main className={presentation ? "mx-auto grid w-full max-w-6xl flex-1 content-center gap-6 px-5 pb-10 pt-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-16 lg:py-12" : "flex flex-1 items-start justify-center px-4 py-8 sm:items-center"}>
        {presentationBrand ? <div className="min-w-0 lg:col-span-2 lg:row-start-1">{presentationBrand}</div> : null}
        {presentationHeading ? <div className="min-w-0 lg:col-start-1 lg:row-start-2">{presentationHeading}</div> : null}
        {presentation ? <div aria-hidden="true" data-testid="auth-separator" className="hidden h-px self-center bg-line lg:col-span-2 lg:col-start-1 lg:row-start-3 lg:block" /> : null}
        {presentation}
        {presentation ? (
          <>
            <div className="min-w-0 lg:z-10 lg:col-start-2 lg:row-start-3 lg:w-fit lg:max-w-full lg:self-center lg:bg-bg lg:pr-4">{heading}</div>
            <div className="mx-auto grid w-full max-w-md lg:col-start-2 lg:row-start-4">{form}</div>
            {footer ? <div className="grid gap-2 text-sm text-text-muted lg:col-start-2 lg:row-start-5">{footer}</div> : null}
          </>
        ) : (
        <div className="mx-auto grid w-full max-w-md grid-cols-1 gap-6">
          {/* Original vertical logo with pay off, at its approved minimum width. */}
          <div className={presentation ? "hidden" : "@container mb-4 w-full"}>
            <BrandLogo payoff className="mx-auto hidden w-80 @[320px]:block" />
            <BrandLogo className="mx-auto w-64 max-w-full @[320px]:hidden" />
          </div>
          {heading}
          {form}
          {footer ? <div className="grid gap-2 text-sm text-text-muted">{footer}</div> : null}
        </div>
        )}
      </main>
      {presentation ? (
        <footer className="grid shrink-0 justify-items-center gap-3 border-t border-info/40 px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-7 text-center">
          <BrandLogo layout="horizontal" className="w-40" />
          <p className="font-mono text-xs tracking-widest text-text-muted">{t("auth.footer.credit")}</p>
        </footer>
      ) : null}
    </div>
  );
}
