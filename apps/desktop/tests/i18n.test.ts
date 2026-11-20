import i18next from "i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLanguage } from "@/app/i18n";
import en from "@/locales/en/common.json";
import id from "@/locales/id/common.json";

const pluralSuffix = /_(zero|one|two|few|many|other)$/;

function keySet(dictionary: object, prefix = ""): Set<string> {
  const keys = Object.entries(dictionary).flatMap(([key, value]) =>
    typeof value === "object" && value !== null
      ? [...keySet(value as object, `${prefix}${key}.`)]
      : [`${prefix}${key}`.replace(pluralSuffix, "")],
  );
  return new Set(keys);
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("locale resources", () => {
  it("have the same keys in every language", () => {
    expect(keySet(en)).toEqual(keySet(id));
  });

  it("interpolate values", () => {
    expect(
      i18next.getFixedT("id")("pagination.pageOf", { current: 2, total: 5 }),
    ).toBe("Halaman 2 dari 5");
    expect(
      i18next.getFixedT("en")("pagination.pageOf", { current: 2, total: 5 }),
    ).toBe("Page 2 of 5");
  });

  it("pluralize per language", () => {
    const tEn = i18next.getFixedT("en");
    const tId = i18next.getFixedT("id");
    expect(tEn("events.count", { count: 1 })).toBe("1 event");
    expect(tEn("events.count", { count: 3 })).toBe("3 events");
    expect(tId("events.count", { count: 1 })).toBe("1 event");
    expect(tId("events.count", { count: 3 })).toBe("3 event");
  });
});

describe("detectLanguage", () => {
  it("prefers a stored choice over the system language", () => {
    vi.stubGlobal("navigator", { language: "id-ID" });
    localStorage.setItem("locale", "en");
    expect(detectLanguage()).toBe("en");
  });

  it("defaults to Indonesian for an Indonesian system", () => {
    vi.stubGlobal("navigator", { language: "id-ID" });
    expect(detectLanguage()).toBe("id");
  });

  it("defaults to English otherwise", () => {
    vi.stubGlobal("navigator", { language: "fr-FR" });
    expect(detectLanguage()).toBe("en");
  });
});
