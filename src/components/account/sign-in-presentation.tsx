import { Radio, Layers3, MapPin, Bell } from "lucide-react";

import { BrandLogo } from "@/components/streamplus";
import { useI18n } from "@/i18n";
import clip from "@/assets/videos/streamplus-signin-loop.mp4.asset.json";
import poster from "@/assets/videos/streamplus-signin-loop-poster.jpg.asset.json";
import { BroadcastVideo } from "./broadcast-video";

/** Public introduction only; it never displays organization or operational state. */
export function SignInBrand() {
  const { t } = useI18n();
  return (
    <section className="grid min-w-0 gap-4 lg:gap-6" aria-label={t("auth.intro.label")}>
      <div className="@container w-full">
        <BrandLogo payoff className="hidden w-80 @[320px]:block" />
        <BrandLogo className="w-64 max-w-full @[320px]:hidden" />
      </div>
      <p className="hidden items-center gap-2 text-sm font-semibold text-info lg:flex">
          <Radio aria-hidden="true" className="size-4" />
          {t("auth.intro.eyebrow")}
      </p>
    </section>
  );
}

export function SignInHeading() {
  const { t } = useI18n();
  return (
      <div className="grid min-w-0 gap-3">
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t("auth.intro.title")}</h2>
        <p className="text-sm text-text-muted sm:text-base">{t("auth.intro.body")}</p>
      </div>
  );
}

export function SignInPresentation() {
  const { t } = useI18n();
  return (
    <div className="grid min-w-0 gap-4 lg:contents">
      <div className="grid min-w-0 lg:col-start-1 lg:row-start-4">
        <BroadcastVideo src={clip.url} poster={poster.url} />
      </div>
      <div className="hidden flex-wrap gap-x-5 gap-y-3 border-t border-line pt-5 text-sm text-text-muted lg:col-start-1 lg:row-start-5 lg:flex">
        <span className="flex items-center gap-2"><Layers3 aria-hidden="true" className="size-4 text-info" />{t("auth.intro.feeds")}</span>
        <span className="flex items-center gap-2"><MapPin aria-hidden="true" className="size-4 text-info" />{t("auth.intro.map")}</span>
        <span className="flex items-center gap-2"><Bell aria-hidden="true" className="size-4 text-info" />{t("auth.intro.alerts")}</span>
      </div>
    </div>
  );
}