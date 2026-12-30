import i18next from "i18next";

export type Sign = "positive" | "negative" | "zero";

function locale() {
  return i18next.resolvedLanguage === "id" ? "id-ID" : "en-US";
}

function formatDecimal(value: string, options: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(locale(), options)
    .format(value.trim() as Intl.StringNumericLiteral)
    .replace("-", "−");
}

export function formatUsd(value: string) {
  return formatDecimal(value, { style: "currency", currency: "USD" });
}

export function formatSignedUsd(value: string) {
  return formatDecimal(value, {
    style: "currency",
    currency: "USD",
    signDisplay: "exceptZero",
  });
}

export function formatPrice(value: string) {
  return /^\s*-?0*(\.|$)/.test(value)
    ? formatDecimal(value, {
        style: "currency",
        currency: "USD",
        maximumSignificantDigits: 4,
      })
    : formatUsd(value);
}

export function formatPercent(fraction: string) {
  return formatDecimal(fraction, {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function formatSignedPercent(fraction: string) {
  return formatDecimal(fraction, {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  });
}

export function formatIndex(value: string) {
  return formatDecimal(value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatDay(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat(locale(), {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}

export function formatQuantity(value: string) {
  return formatDecimal(value, { maximumFractionDigits: 8 });
}

export function formatSignedQuantity(value: string) {
  return formatDecimal(value, {
    maximumFractionDigits: 18,
    signDisplay: "exceptZero",
  });
}

export function formatCount(value: number) {
  return new Intl.NumberFormat(locale()).format(value);
}

export function formatDateTime(rfc3339: string) {
  const date = new Date(rfc3339);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat(locale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatDate(rfc3339: string) {
  return new Intl.DateTimeFormat(locale(), { dateStyle: "medium" }).format(
    new Date(rfc3339),
  );
}

export function formatList(items: string[]) {
  return new Intl.ListFormat(locale(), { type: "conjunction" }).format(items);
}

export function shortHash(hex: string) {
  return hex.length <= 10 ? hex : `${hex.slice(0, 6)}…${hex.slice(-4)}`;
}

export function signOf(value: string): Sign {
  if (!/[1-9]/.test(value)) {
    return "zero";
  }
  return value.trim().startsWith("-") ? "negative" : "positive";
}

const relativeUnits = [
  { unit: "day", seconds: 86_400 },
  { unit: "hour", seconds: 3_600 },
  { unit: "minute", seconds: 60 },
] as const;

export function formatRelativeTime(timestamp: number, now: number) {
  const elapsed = Math.round((timestamp - now) / 1000);
  const match = relativeUnits.find(
    ({ seconds }) => Math.abs(elapsed) >= seconds,
  );
  return new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(
    match ? Math.round(elapsed / match.seconds) : elapsed,
    match ? match.unit : "second",
  );
}
