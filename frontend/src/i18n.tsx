import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import brand from "@esekoko-brand/brand.json";
import english from "@esekoko-brand/locales/en.json";
import kinyarwanda from "@esekoko-brand/locales/rw.json";
import french from "@esekoko-brand/locales/fr.json";
import { ApiError } from "@/lib/api";
import marketTitles from "@esekoko-brand/locales/market-titles.json";
import rwMonths from "@esekoko-brand/locales/months.rw.json";

export type Locale = "rw" | "en" | "fr";
type Dictionary = Record<string, string | { needsReview: string[] }>;

const dictionaries: Record<Locale, Dictionary> = {
  rw: kinyarwanda,
  en: english,
  fr: french,
};
const localeNames: Record<Locale, string> = {
  rw: "Kinyarwanda",
  en: "English",
  fr: "Français",
};
const categoryKeys: Record<string, string> = {
  Economy: "category.economy",
  Sports: "category.sports",
  "Weather & farming": "category.weather",
  "Tech & business": "category.business",
};

interface I18nValue {
  locale: Locale;
  locales: Locale[];
  localeNames: Record<Locale, string>;
  setLocale: (locale: Locale) => void;
  t: (key: string, values?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const supported = brand.locales as Locale[];
  const defaultLocale = brand.defaultLocale as Locale;
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = localStorage.getItem("esekoko.locale");
    return supported.includes(saved as Locale) ? (saved as Locale) : defaultLocale;
  });

  const setLocale = (next: Locale) => {
    if (!supported.includes(next)) {
      throw new Error(`Unsupported locale: ${next}`);
    }
    localStorage.setItem("esekoko.locale", next);
    setLocaleState(next);
  };

  const t = (key: string, values: Record<string, string | number> = {}) => {
    const translated = dictionaries[locale][key];
    if (typeof translated !== "string") {
      console.error(`Missing ${locale} translation: ${key}`);
      return key;
    }
    return translated.replace(/\{([^}]+)\}/g, (placeholder, name: string) =>
      Object.hasOwn(values, name) ? String(values[name]) : placeholder,
    );
  };

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = `${brand.name} · ${dictionaries[locale].tagline}`;
  }, [locale]);

  const value = useMemo(
    () => ({ locale, locales: supported, localeNames, setLocale, t }),
    [locale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const value = useContext(I18nContext);
  if (!value) {
    throw new Error("useI18n must be used inside I18nProvider");
  }
  return value;
}

export function localizedMarketTitle(
  title: string,
  locale: Locale,
  translations: Partial<Record<Locale, string | null | undefined>> & {
    title_rw?: string | null;
    title_en?: string | null;
    title_fr?: string | null;
  } = {},
) {
  const translation = translations[locale] || (
    locale === "rw" ? translations.title_rw :
      locale === "en" ? translations.title_en : translations.title_fr
  );
  return translation ||
    marketTitles.find((entry) => entry.en === title)?.[locale] ||
    title;
}

export function localizedText(
  englishText: string,
  locale: Locale,
  translations: Partial<Record<Locale, string | null | undefined>> = {},
) {
  return translations[locale] || englishText;
}

export function localizedApiError(error: unknown, translate: (key: string) => string) {
  if (!(error instanceof ApiError)) return translate("error.request");
  const keys: Record<string, string> = {
    auth_required: "error.auth",
    permission_denied: "error.permission",
    not_found: "error.notFound",
    conflict: "error.conflict",
    invalid_request: "error.invalidRequest",
    rate_limited: "error.rateLimited",
    trade_error: "error.trade",
    server_error: "error.server",
  };
  return translate(keys[error.code] ?? "error.request");
}

export function localizedCategory(category: string, translate: (key: string) => string) {
  const key = categoryKeys[category];
  return key ? translate(key) : category;
}

export function formatRwf(amount: number, locale: Locale) {
  const number = new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-RW", {
    maximumFractionDigits: 0,
  }).format(amount);
  return locale === "fr" ? `${number} RWF` : `RWF ${number}`;
}

export function formatRwfPrice(amount: number, locale: Locale) {
  const number = new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-RW", {
    maximumFractionDigits: 2,
  }).format(amount);
  return locale === "fr" ? `${number} RWF` : `RWF ${number}`;
}

export function formatDate(timestamp: number, locale: Locale) {
  const date = new Date(timestamp * 1000);
  if (locale === "rw") {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: "Africa/Kigali",
      day: "numeric",
      month: "numeric",
      year: "numeric",
    }).formatToParts(date);
    const value = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
    return `${value.day} ${rwMonths[Number(value.month) - 1]} ${value.year}`;
  }
  return new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-RW", {
    timeZone: "Africa/Kigali",
    dateStyle: "medium",
  }).format(date);
}
