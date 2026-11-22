import i18next from "i18next";
import { afterEach, describe, expect, it } from "vitest";
import { errorMessageKey, isNotConfigured } from "@/app/errors";
import {
  formatDateTime,
  formatQuantity,
  formatSignedQuantity,
  formatSignedUsd,
  formatUsd,
  shortHash,
  signOf,
} from "@/lib/format";

afterEach(async () => {
  await i18next.changeLanguage("id");
});

describe("decimal formatting", () => {
  it("keeps an 18-decimal quantity exact up to the display limit", async () => {
    await i18next.changeLanguage("en");
    expect(formatQuantity("1234.123456789012345678")).toBe("1,234.12345679");
    expect(formatQuantity("0.000000010000000000")).toBe("0.00000001");
    expect(formatQuantity("1.500000000000000000")).toBe("1.5");
  });

  it("formats large values without float artefacts", async () => {
    await i18next.changeLanguage("en");
    expect(formatUsd("12345678901234567.89")).toBe(
      "$12,345,678,901,234,567.89",
    );
    await i18next.changeLanguage("id");
    expect(formatUsd("12345678901234567.89")).toBe(
      "US$12.345.678.901.234.567,89",
    );
  });

  it("signs gains and losses with a real minus sign and leaves zero unsigned", async () => {
    await i18next.changeLanguage("en");
    expect(formatSignedUsd("-1234.5")).toBe("−$1,234.50");
    expect(formatSignedUsd("1234.5")).toBe("+$1,234.50");
    expect(formatSignedUsd("0")).toBe("$0.00");
    expect(formatSignedUsd("-0.000")).toBe("$0.00");
    expect(formatUsd("-12.5")).toBe("−$12.50");
  });

  it("signs quantity deltas and keeps all 18 decimals", async () => {
    await i18next.changeLanguage("en");
    expect(formatSignedQuantity("2.500000000000000001")).toBe(
      "+2.500000000000000001",
    );
    expect(formatSignedQuantity("-0.000000000000000001")).toBe(
      "−0.000000000000000001",
    );
    expect(formatSignedQuantity("-1234.5")).toBe("−1,234.5");
    expect(formatSignedQuantity("0")).toBe("0");
    expect(formatSignedQuantity("-0.000")).toBe("0");
    await i18next.changeLanguage("id");
    expect(formatSignedQuantity("-1234.5")).toBe("−1.234,5");
  });

  it("follows the active language", async () => {
    await i18next.changeLanguage("id");
    expect(formatSignedUsd("-1234.5")).toBe("−US$1.234,50");
    expect(formatQuantity("1.500000000000000000")).toBe("1,5");
    expect(formatDateTime("2026-03-15T12:00:00Z")).toContain("15 Mar 2026");
    await i18next.changeLanguage("en");
    expect(formatDateTime("2026-03-15T12:00:00Z")).toContain("Mar 15, 2026");
  });
});

describe("helpers", () => {
  it("shortens hashes", () => {
    expect(shortHash("0123456789abcdef0123")).toBe("012345…0123");
    expect(shortHash("abc")).toBe("abc");
  });

  it("reads the sign from the decimal string", () => {
    expect(signOf("-1")).toBe("negative");
    expect(signOf("0.000000000000000001")).toBe("positive");
    expect(signOf("-0.000")).toBe("zero");
    expect(signOf("0")).toBe("zero");
  });

  it("translates the backend's snake_case error kinds only", () => {
    expect(errorMessageKey({ kind: "db_unavailable", message: "" })).toBe(
      "errors.kind.dbUnavailable",
    );
    expect(errorMessageKey({ kind: "invalid_query", message: "" })).toBe(
      "errors.kind.invalidQuery",
    );
    expect(errorMessageKey({ kind: "DbUnavailable", message: "" })).toBe(
      "errors.kind.unknown",
    );
    expect(errorMessageKey({ kind: "toString" })).toBe("errors.kind.unknown");
    expect(errorMessageKey({ kind: "Mystery" })).toBe("errors.kind.unknown");
    expect(errorMessageKey(new Error("boom"))).toBe("errors.kind.unknown");
    expect(isNotConfigured({ kind: "not_configured" })).toBe(true);
  });

  it("names the missing password when the connection target changes", () => {
    expect(
      errorMessageKey({
        kind: "invalid_settings",
        message: "password required when connection target changes",
      }),
    ).toBe("errors.passwordRequired");
    expect(
      errorMessageKey({ kind: "invalid_settings", message: "host too long" }),
    ).toBe("errors.kind.invalidSettings");
  });
});
