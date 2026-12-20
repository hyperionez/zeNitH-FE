import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import id from "./locales/id.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: { common: typeof en };
  }
}

export const languages = ["en", "id"] as const;
export type Language = (typeof languages)[number];

const storageKey = "locale";

function readStoredLanguage(): string | null {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function storeLanguage(language: string) {
  try {
    localStorage.setItem(storageKey, language);
  } catch {
    return;
  }
}

export function detectLanguage(): Language {
  const stored = readStoredLanguage();
  if (stored === "en" || stored === "id") {
    return stored;
  }
  return navigator.language.toLowerCase().startsWith("id") ? "id" : "en";
}

void i18next.use(initReactI18next).init({
  resources: { en: { common: en }, id: { common: id } },
  lng: detectLanguage(),
  fallbackLng: "en",
  supportedLngs: [...languages],
  ns: ["common"],
  defaultNS: "common",
  interpolation: { escapeValue: false },
  returnNull: false,
});

document.documentElement.lang = i18next.language;

i18next.on("languageChanged", (language) => {
  storeLanguage(language);
  document.documentElement.lang = language;
});

export default i18next;
