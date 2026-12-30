import { useId, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import { formatCount, formatPercent, signOf } from "@/lib/format";
import { cashAsset } from "./allocation";
import { marketSettingsQueryOptions, rebalancePlanQueryOptions } from "./api";
import { InsightCard } from "./InsightCard";
import type { RebalanceLegDto, RebalancePlanDto } from "./types";

function isTrade(leg: RebalanceLegDto) {
  return (
    leg.asset !== cashAsset &&
    leg.skipped === null &&
    leg.value_delta !== null &&
    signOf(leg.value_delta) !== "zero"
  );
}

function weightText(weight: string | null) {
  return weight === null ? "—" : formatPercent(weight);
}

function LegsDialog({ plan }: { plan: RebalancePlanDto }) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const legs = plan.legs.filter((leg) => leg.asset !== cashAsset);
  return (
    <footer>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => dialogRef.current?.showModal()}
      >
        {t("summary.rebalance.view")}
      </Button>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onClose={(event) => {
          if (isOwnEvent(event)) {
            event.currentTarget.returnValue = "";
          }
        }}
        className={`${dialogClass} w-[min(48rem,calc(100%-2rem))]`}
      >
        <div className="flex flex-col gap-4">
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t("summary.rebalance.dialogTitle")}
          </h2>
          <p id={`${id}-body`}>{t("summary.rebalance.dialogBody")}</p>
          <TableRegion
            caption={t("summary.rebalance.caption")}
            className="max-h-96 [&_table]:tabular-nums"
          >
            <thead>
              <tr>
                <th scope="col">{t("summary.rebalance.asset")}</th>
                <th scope="col">{t("summary.rebalance.action")}</th>
                <th scope="col" className="text-end">
                  {t("summary.rebalance.value")}
                </th>
                <th scope="col" className="text-end">
                  {t("summary.rebalance.quantity")}
                </th>
                <th scope="col" className="text-end">
                  {t("summary.rebalance.weight")}
                </th>
              </tr>
            </thead>
            <tbody>
              {legs.map((leg) => (
                <tr key={leg.asset}>
                  <th scope="row" className="font-medium">
                    {leg.asset}
                  </th>
                  <td>
                    {leg.skipped === null
                      ? signOf(leg.value_delta ?? "0") === "negative"
                        ? t("summary.rebalance.sell")
                        : t("summary.rebalance.buy")
                      : `${t("summary.rebalance.skipped")}: ${t(`summary.rebalance.${leg.skipped}`)}`}
                  </td>
                  <td className="text-end">
                    <Amount value={leg.value_delta} kind="signedUsd" />
                  </td>
                  <td className="text-end">
                    <Amount value={leg.quantity_delta} kind="signedQuantity" />
                  </td>
                  <td className="text-end">
                    {weightText(leg.current_weight)} →{" "}
                    {formatPercent(leg.target_weight)}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableRegion>
          <div className="flex justify-end">
            <Button
              ref={markAutofocus}
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              {t("summary.rebalance.close")}
            </Button>
          </div>
        </div>
      </dialog>
    </footer>
  );
}

const driftLegs = 4;

function driftOf(leg: RebalanceLegDto) {
  return Math.abs(
    Number(leg.target_weight) - Number(leg.current_weight ?? "0"),
  );
}

function barWidth(weight: string | null) {
  return `${String(Math.min(1, Math.max(0, Number(weight ?? "0"))) * 100)}%`;
}

function DriftBars({ legs }: { legs: RebalanceLegDto[] }) {
  const { t } = useTranslation();
  const largest = [...legs]
    .sort((left, right) => driftOf(right) - driftOf(left))
    .slice(0, driftLegs);
  if (largest.length === 0) {
    return null;
  }
  return (
    <ul className="flex flex-col gap-3">
      {largest.map((leg) => (
        <li key={leg.asset} className="flex flex-col gap-1">
          <span className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
            <span className="font-medium">{leg.asset}</span>
            <span className="text-muted-foreground">
              {weightText(leg.current_weight)} →{" "}
              {formatPercent(leg.target_weight)}
            </span>
            <span className="inline-flex items-baseline gap-1">
              {signOf(leg.value_delta ?? "0") === "negative"
                ? t("summary.rebalance.sell")
                : t("summary.rebalance.buy")}
              <Amount value={leg.value_delta} kind="signedUsd" />
            </span>
          </span>
          <span aria-hidden="true" className="drift-track">
            <span
              className="drift-fill"
              style={{ inlineSize: barWidth(leg.current_weight) }}
            />
            <span
              className="drift-pin"
              style={{ insetInlineStart: barWidth(leg.target_weight) }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

function PlanSummary({
  plan,
  previewing,
  onPreview,
}: {
  plan: RebalancePlanDto;
  previewing: boolean;
  onPreview?: (next: boolean) => void;
}) {
  const { t } = useTranslation();
  const trades = plan.legs.filter(isTrade);
  const sells = trades.filter(
    (leg) => signOf(leg.value_delta ?? "0") === "negative",
  ).length;
  const rows = [
    { label: t("summary.rebalance.trades"), value: formatCount(trades.length) },
    {
      label: t("summary.rebalance.buys"),
      value: formatCount(trades.length - sells),
    },
    { label: t("summary.rebalance.sells"), value: formatCount(sells) },
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 tabular-nums">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="text-end">{row.value}</dd>
          </div>
        ))}
        <dt className="text-muted-foreground">
          {t("summary.rebalance.cashAfter")}
        </dt>
        <dd className="text-end">
          <Amount value={plan.cash_after} kind="usd" />
        </dd>
      </dl>
      {plan.cash_short ? (
        <p className="flex items-center gap-1.5">
          <CircleAlert className="size-4 shrink-0 text-loss" />
          {t("summary.rebalance.cashShort")}
        </p>
      ) : null}
      <DriftBars legs={trades} />
      {onPreview === undefined ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={previewing}
          className="w-fit aria-pressed:bg-accent"
          onClick={() => {
            onPreview(!previewing);
          }}
        >
          {t("summary.rebalance.preview")}
        </Button>
      )}
      <LegsDialog plan={plan} />
    </>
  );
}

export function RebalanceCard({
  previewing = false,
  onPreview,
}: {
  previewing?: boolean;
  onPreview?: (next: boolean) => void;
}) {
  const { t } = useTranslation();
  const settings = useQuery(marketSettingsQueryOptions);
  const hasTarget =
    settings.data !== undefined &&
    Object.keys(settings.data.target_allocation).length > 0;
  const plan = useQuery({ ...rebalancePlanQueryOptions, enabled: hasTarget });
  const data =
    settings.data === undefined ? undefined : hasTarget ? plan.data : null;
  return (
    <InsightCard
      title={t("summary.rebalance.title")}
      data={data}
      error={settings.error ?? plan.error}
    >
      {(loaded) =>
        loaded === null ? (
          <p className="text-muted-foreground">
            {t("summary.rebalance.noTarget")}
          </p>
        ) : (
          <PlanSummary
            plan={loaded}
            previewing={previewing}
            onPreview={onPreview}
          />
        )
      }
    </InsightCard>
  );
}
