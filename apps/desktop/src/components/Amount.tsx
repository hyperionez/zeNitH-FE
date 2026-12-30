import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { useAmountsHidden } from "@/app/privacy";
import {
  formatQuantity,
  formatSignedQuantity,
  formatSignedUsd,
  formatUsd,
  signOf,
} from "@/lib/format";

const formatters = {
  usd: formatUsd,
  signedUsd: formatSignedUsd,
  quantity: formatQuantity,
  signedQuantity: formatSignedQuantity,
};

const signColors = {
  positive: "text-gain",
  negative: "text-loss",
  zero: undefined,
};

export function Amount({
  value,
  kind,
  className,
  transform,
}: {
  value: string | null;
  kind: keyof typeof formatters;
  className?: string;
  transform?: (text: string) => string;
}) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();

  if (value === null) {
    return <span className={className}>—</span>;
  }
  if (hidden) {
    return (
      <span className={className}>
        <span aria-hidden="true" className="amount-mask">
          ••••
        </span>
        <span className="sr-only">{t("privacy.hidden")}</span>
      </span>
    );
  }
  const text = formatters[kind](value);
  const sign =
    kind === "signedUsd" && /[+−]/.test(text) ? signOf(value) : "zero";
  return (
    <span className={cn("tabular-nums", signColors[sign], className)}>
      {transform === undefined ? text : transform(text)}
    </span>
  );
}
