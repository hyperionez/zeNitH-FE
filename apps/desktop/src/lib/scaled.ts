const decimalPattern = /^\s*(-?)(\d*)(?:\.(\d*))?\s*$/;

export function parseScaled(text: string, digits: number): number | null {
  const match = decimalPattern.exec(text);
  if (match === null) {
    return null;
  }
  const [, sign, whole, fraction = ""] = match;
  if (whole === "" && fraction === "") {
    return null;
  }
  const padded = fraction.padEnd(digits + 1, "0");
  const truncated = Number(
    `${whole === "" ? "0" : whole}${padded.slice(0, digits)}`,
  );
  const rounded = Number(padded[digits]) >= 5 ? truncated + 1 : truncated;
  if (!Number.isSafeInteger(rounded)) {
    return null;
  }
  return sign === "-" && rounded !== 0 ? -rounded : rounded;
}

export function formatScaled(value: number, digits: number) {
  const text = String(Math.abs(value)).padStart(digits + 1, "0");
  const whole = text.slice(0, text.length - digits);
  const fraction = text.slice(text.length - digits).replace(/0+$/, "");
  const sign = value < 0 ? "-" : "";
  return fraction === "" ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}
