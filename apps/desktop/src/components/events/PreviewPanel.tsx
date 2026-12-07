import type { ComponentProps, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { TableRegion } from "@/components/TableRegion";
import { formatCount } from "@/lib/format";
import type { PreviewDto } from "./record-types";

type AmountKind = ComponentProps<typeof Amount>["kind"];

type Row = [label: string, was: ReactNode, now: ReactNode, change: ReactNode];

function held(summary: PreviewDto["before"], asset: string) {
  return summary.positions.find((position) => position.asset === asset);
}

export function PreviewPanel({
  preview,
  className = "rounded-xl bg-card px-4 pt-3 pb-1 text-card-foreground ring-1 ring-foreground/10",
  note,
}: {
  preview: PreviewDto;
  className?: string;
  note?: string;
}) {
  const { t } = useTranslation();
  const { before, after, delta } = preview;
  const amountRow = (
    label: string,
    kind: AmountKind,
    was: string | null,
    now: string | null,
    change: string,
  ): Row => [
    label,
    <Amount key="before" value={was} kind={kind} />,
    <Amount key="after" value={now} kind={kind} />,
    <Amount
      key="change"
      value={change}
      kind={kind === "quantity" ? "signedQuantity" : "signedUsd"}
    />,
  ];
  const rows: Row[] = [
    amountRow(
      t("summary.kpi.cash"),
      "usd",
      before.cash,
      after.cash,
      delta.cash,
    ),
    amountRow(
      t("summary.kpi.capital"),
      "usd",
      before.capital,
      after.capital,
      delta.capital,
    ),
    amountRow(
      t("summary.kpi.realizedPnl"),
      "signedUsd",
      before.realized_pnl,
      after.realized_pnl,
      delta.realized_pnl,
    ),
    [
      t("events.preview.eventCount"),
      formatCount(before.event_count),
      formatCount(after.event_count),
      null,
    ],
    ...delta.positions.flatMap(({ asset, quantity, cost }) => {
      const was = held(before, asset);
      const now = held(after, asset);
      return [
        amountRow(
          t("events.preview.positionQuantity", { asset }),
          "quantity",
          was?.quantity ?? null,
          now?.quantity ?? null,
          quantity,
        ),
        amountRow(
          t("events.preview.positionCost", { asset }),
          "usd",
          was?.cost ?? null,
          now?.cost ?? null,
          cost,
        ),
      ];
    }),
  ];

  const table = (
    <TableRegion caption={t("events.preview.caption")} className={className}>
      <thead>
        <tr>
          <th scope="col">{t("events.preview.item")}</th>
          <th scope="col" className="text-end">
            {t("events.preview.before")}
          </th>
          <th scope="col" className="text-end">
            {t("events.preview.after")}
          </th>
          <th scope="col" className="text-end">
            {t("events.preview.change")}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, was, now, change]) => (
          <tr key={label}>
            <th
              scope="row"
              className="text-start font-medium [overflow-wrap:anywhere]"
            >
              {label}
            </th>
            <td className="text-end tabular-nums">{was}</td>
            <td className="text-end tabular-nums">{now}</td>
            <td className="text-end tabular-nums">{change}</td>
          </tr>
        ))}
      </tbody>
    </TableRegion>
  );
  if (note === undefined) {
    return table;
  }
  return (
    <div className="flex flex-col gap-2">
      {table}
      <p className="pb-2 text-muted-foreground">{note}</p>
    </div>
  );
}
