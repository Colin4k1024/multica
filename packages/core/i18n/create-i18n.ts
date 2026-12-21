import { brand } from "../brand/generated";
import i18next, { type i18n as I18n } from "i18next";
import { initReactI18next } from "react-i18next";
import type { LocaleResources, SupportedLocale } from "./types";

// Both server (RSC) and client must call this with the SAME locale + resources
// to avoid hydration mismatch. `initAsync: false` forces synchronous init
// (renamed from `initImmediate` in i18next v25+); `useSuspense: false`
// prevents fallback rendering during hydration.
export function createI18n(
  locale: SupportedLocale,
  resources: Record<string, LocaleResources>,
): I18n {
  const fallbackSupport: Record<SupportedLocale, string> = {
    en: "your deployment administrator", "zh-Hans": "部署管理员", "zh-Hant": "部署管理員",
    ja: "管理者", ko: "배포 관리자", fr: "votre administrateur", es: "el administrador",
    ru: "администратор", "pt-BR": "o administrador",
  };
  const supportContact = brand.links.support?.replace(/^mailto:/, "") || fallbackSupport[locale];
  const instance = i18next.createInstance();
  instance.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources,
    interpolation: { escapeValue: false, defaultVariables: { brandName: brand.name, supportContact } },
    initAsync: false,
    react: { useSuspense: false },
  });
  return instance;
}
