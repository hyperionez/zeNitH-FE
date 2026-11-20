import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { TableRegion } from "@/components/TableRegion";
import type { PositionDto } from "./types";

export function PositionsTable({ positions }: { positions: PositionDto[] }) {
  const { t } = useTranslation();
  return (
    <TableRegion caption={t("summary.positions.caption")}>
      <thead>
        <tr>
          <th scope="col">{t("summary.positions.asset")}</th>
          <th scope="col" className="text-end">
            {t("summary.positions.quantity")}
          </th>
          <th scope="col" className="text-end">
            {t("summary.positions.averageCost")}
          </th>
          <th scope="col" className="text-end">
            {t("summary.positions.cost")}
          </th>
        </tr>
      </thead>
      <tbody>
        {positions.length === 0 ? (
          <tr>
            <td colSpan={4} className="text-muted-foreground">
              {t("summary.positions.empty")}
            </td>
          </tr>
        ) : (
          positions.map((position) => (
            <tr key={position.asset}>
              <th scope="row" className="text-start font-medium">
                {position.asset}
              </th>
              <td className="text-end">
                <Amount value={position.quantity} kind="quantity" />
              </td>
              <td className="text-end">
                <Amount value={position.average_cost} kind="usd" />
              </td>
              <td className="text-end">
                <Amount value={position.cost} kind="usd" />
              </td>
            </tr>
          ))
        )}
      </tbody>
    </TableRegion>
  );
}
