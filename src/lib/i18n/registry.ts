import type { LocaleCode, LocaleMeta, TranslationDictionary } from "./types";
import { en } from "./locales/en";
import { hi } from "./locales/hi";

export const DEFAULT_LOCALE: LocaleCode = "en";

export const SUPPORTED_LOCALES: LocaleMeta[] = [
  {
    code: "en",
    nativeName: "English",
    englishName: "English",
    shortLabel: "EN",
    intlLocale: "en-IN",
    dir: "ltr",
  },
  {
    code: "hi",
    nativeName: "हिन्दी",
    englishName: "Hindi",
    shortLabel: "हिं",
    intlLocale: "hi-IN",
    dir: "ltr",
  },
];

export const DICTIONARIES: Record<LocaleCode, TranslationDictionary> = {
  en,
  hi,
};

export function isSupportedLocale(value: unknown): value is LocaleCode {
  return typeof value === "string" && value in DICTIONARIES;
}

export function getLocaleMeta(code: LocaleCode): LocaleMeta {
  return SUPPORTED_LOCALES.find((l) => l.code === code) ?? SUPPORTED_LOCALES[0];
}

export function getDictionary(code: LocaleCode): TranslationDictionary {
  return DICTIONARIES[code] ?? DICTIONARIES[DEFAULT_LOCALE];
}

export function formatTemplate(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    key in params ? String(params[key]) : `{${key}}`
  );
}

export function localizeAssetClass(code: string, locale: LocaleCode): string {
  const dict = getDictionary(locale);
  return dict.assetClasses[code] ?? code.replace(/_/g, " ");
}

export function localizeLiquidityTier(tier: string, locale: LocaleCode): string {
  const dict = getDictionary(locale);
  return dict.liquidityTiers[tier] ?? tier;
}
