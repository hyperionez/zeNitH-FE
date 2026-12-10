import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { TableRegion } from "@/components/TableRegion";
import { formatDateTime } from "@/lib/format";
import type { WalletDeltaDto } from "./api";

const quantityColumns = [
  { key: "ledger", field: "ledger_qty" },
  { key: "unified", field: "unified_qty" },
  { key: "fund", field: "fund_qty" },
  { key: "exchange", field: "exchange_qty" },
] as const;

export function WalletDeltaTable({
  deltas,
  snapshotAt,
  demo,
}: {
  deltas: WalletDeltaDto[];
  snapshotAt: string | null;
  demo: boolean;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <article
      aria-labelledby={titleId}
      className="wallet-card flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10"
    >
      <h2 id={titleId} className="text-base font-medium text-balance">
        {t("reconcile.wallet.title")}
      </h2>
      {snapshotAt === null ? (
        <p className="text-muted-foreground">
          {t(
            demo
              ? "reconcile.wallet.noSnapshotDemo"
              : "reconcile.wallet.noSnapshot",
          )}
        </p>
      ) : deltas.length === 0 ? (
        <p>{t("reconcile.wallet.allEqual")}</p>
      ) : (
        <TableRegion
          caption={t("reconcile.wallet.caption", {
            time: formatDateTime(snapshotAt),
          })}
        >
          <thead>
            <tr>
              <th scope="col" className="text-start">
                {t("reconcile.wallet.asset")}
              </th>
              {quantityColumns.map(({ key }) => (
                <th key={key} scope="col" className="text-end">
                  {t(`reconcile.wallet.${key}`)}
                </th>
              ))}
              <th scope="col" className="text-end">
                {t("reconcile.wallet.delta")}
              </th>
            </tr>
          </thead>
          <tbody>
            {deltas.map((delta) => (
              <tr key={delta.asset}>
                <th
                  scope="row"
                  className="text-start font-medium [overflow-wrap:anywhere]"
                >
                  {delta.asset}
                </th>
                {quantityColumns.map(({ key, field }) => (
                  <td key={key} className="text-end">
                    <Amount value={delta[field]} kind="quantity" />
                  </td>
                ))}
                <td className="text-end">
                  <Amount value={delta.delta_qty} kind="signedQuantity" />
                </td>
              </tr>
            ))}
          </tbody>
        </TableRegion>
      )}
    </article>
  );
}
