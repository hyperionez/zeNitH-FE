import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";

export function SwapPair({
  from,
  to,
}: {
  from: string | null;
  to: string | null;
}) {
  const { t } = useTranslation();
  return (
    <span className="[overflow-wrap:anywhere]">
      {from ?? "—"} <span aria-hidden="true">→</span>
      <span className="sr-only">{t("events.table.swapTo")}</span> {to ?? "—"}
    </span>
  );
}

function Leg({
  label,
  quantity,
  asset,
}: {
  label: string;
  quantity: string | null;
  asset: string | null;
}) {
  return (
    <span className="block">
      <span className="sr-only">{label}</span>{" "}
      <Amount value={quantity} kind="quantity" />{" "}
      <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {asset ?? "—"}
      </span>
    </span>
  );
}

export function SwapQuantities({
  from,
  quantity,
  to,
  toQuantity,
}: {
  from: string | null;
  quantity: string | null;
  to: string | null;
  toQuantity: string | null;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Leg
        label={t("events.table.swapOutLeg")}
        quantity={quantity}
        asset={from}
      />
      <Leg
        label={t("events.table.swapInLeg")}
        quantity={toQuantity}
        asset={to}
      />
    </>
  );
}

export function SwapNoPrice() {
  const { t } = useTranslation();
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("events.table.priceNotApplicable")}</span>
    </>
  );
}
