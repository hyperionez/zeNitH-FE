const decimalPattern = /^(-?)(\d*)(?:\.(\d*))?$/;

interface Parts {
  negative: boolean;
  whole: string;
  fraction: string;
}

function withoutTrailingZeros(digits: string) {
  let end = digits.length;
  while (end > 0 && digits[end - 1] === "0") {
    end -= 1;
  }
  return digits.slice(0, end);
}

function parts(value: string): Parts {
  const [, sign = "", rawWhole = "", rawFraction = ""] =
    decimalPattern.exec(value.trim()) ?? [];
  const whole = rawWhole.replace(/^0+/, "");
  const fraction = withoutTrailingZeros(rawFraction);
  return {
    negative: sign === "-" && `${whole}${fraction}` !== "",
    whole,
    fraction,
  };
}

function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareMagnitude(left: Parts, right: Parts) {
  return (
    Math.sign(left.whole.length - right.whole.length) ||
    compareText(left.whole, right.whole) ||
    compareText(left.fraction, right.fraction)
  );
}

export function compareDecimal(left: string, right: string) {
  const first = parts(left);
  const second = parts(right);
  if (first.negative !== second.negative) {
    return first.negative ? -1 : 1;
  }
  const magnitude = compareMagnitude(first, second);
  return first.negative ? -magnitude || 0 : magnitude;
}
