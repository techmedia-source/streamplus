import { Languages, Moon, Sun } from "lucide-react";

import { useI18n } from "@/i18n";
import { useTheme } from "@/lib/theme";

const controlClass =
  "focus-ring inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-button border border-line-strong bg-surface px-4 text-sm font-semibold text-text";

/** Lets the user switch to the high-contrast light theme (for use in sunlight) and back. */
export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <button type="button" onClick={toggleTheme} className={controlClass}>
      <Icon aria-hidden="true" className="size-4" />
      {t(theme === "dark" ? "theme.toLight" : "theme.toDark")}
    </button>
  );
}

export function LocaleToggle() {
  const { locale, setLocale, t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => setLocale(locale === "it" ? "en" : "it")}
      aria-label={`${t("locale.switch")}: ${locale === "it" ? "English" : "Italiano"}`}
      className={controlClass}
    >
      <Languages aria-hidden="true" className="size-4" />
      {locale === "it" ? "EN" : "IT"}
    </button>
  );
}
