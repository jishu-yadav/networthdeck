"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { LocaleCode, LocaleMeta, TranslationDictionary } from "./types";
import {
  DEFAULT_LOCALE,
  getDictionary,
  getLocaleMeta,
  isSupportedLocale,
  SUPPORTED_LOCALES,
} from "./registry";

const STORAGE_KEY = "networthdeck_locale";

interface I18nContextValue {
  locale: LocaleCode;
  meta: LocaleMeta;
  t: TranslationDictionary;
  setLocale: (next: LocaleCode) => void;
  supportedLocales: LocaleMeta[];
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  meta: getLocaleMeta(DEFAULT_LOCALE),
  t: getDictionary(DEFAULT_LOCALE),
  setLocale: () => {},
  supportedLocales: SUPPORTED_LOCALES,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<LocaleCode>(DEFAULT_LOCALE);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (isSupportedLocale(saved)) {
        setLocaleState(saved);
        document.documentElement.lang = saved;
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const setLocale = (next: LocaleCode) => {
    setLocaleState(next);
    document.documentElement.lang = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  return (
    <I18nContext.Provider
      value={{
        locale,
        meta: getLocaleMeta(locale),
        t: getDictionary(locale),
        setLocale,
        supportedLocales: SUPPORTED_LOCALES,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}

export * from "./registry";
export type { LocaleCode, LocaleMeta, TranslationDictionary } from "./types";
