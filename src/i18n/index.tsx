import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { en } from "./en";
import { it, type MessageKey } from "./it";

export type { MessageKey };
export type Locale = "it" | "en";
export type MessageParams = Record<string, string | number>;

export const DEFAULT_LOCALE: Locale = "it";
const STORAGE_KEY = "streamplus.locale";

const dictionaries: Record<Locale, Record<MessageKey, string>> = { it, en };
const localeTags: Record<Locale, string> = { it: "it-IT", en: "en-GB" };

export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  const template = dictionaries[locale][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

interface I18nValue {
  locale: Locale;
  /** BCP 47 tag for Intl formatters. */
  localeTag: string;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, params?: MessageParams) => string;
}

const I18nContext = createContext<I18nValue>({
  locale: DEFAULT_LOCALE,
  localeTag: localeTags[DEFAULT_LOCALE],
  setLocale: () => {},
  t: (key, params) => translate(DEFAULT_LOCALE, key, params),
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === "it" || stored === "en") setLocaleState(stored);
    } catch {
      // Storage unavailable: keep the default language.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage unavailable: the choice lasts for this visit only.
    }
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      localeTag: localeTags[locale],
      setLocale,
      t: (key, params) => translate(locale, key, params),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
