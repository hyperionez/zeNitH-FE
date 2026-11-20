import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { readStorage, writeStorage } from "@/lib/storage";
import en from "@/locales/en/common.json";
import id from "@/locales/id/common.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: { common: typeof id };
  }
}

const storageKey = "locale";

export function detectLanguage() {
  const stored = readStorage(storageKey);
  if (stored === "id" || stored === "en") {
    return stored;
  }
  return navigator.language.toLowerCase().startsWith("id") ? "id" : "en";
}

void i18next.use(initReactI18next).init({
  resources: { id: { common: id }, en: { common: en } },
  lng: detectLanguage(),
  fallbackLng: "en",
  supportedLngs: ["id", "en"],
  ns: ["common"],
  defaultNS: "common",
  interpolation: { escapeValue: false },
  returnNull: false,
});

document.documentElement.lang = i18next.language;

i18next.on("languageChanged", (language) => {
  writeStorage(storageKey, language);
  document.documentElement.lang = language;
});
