import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { Amount } from "@/components/Amount";
import { TableRegion } from "@/components/TableRegion";
import { formatDateTime } from "@/lib/format";
import { EventTypeBadge } from "@/components/events/EventTypeBadge";
import {
  SwapNoPrice,
  SwapPair,
  SwapQuantities,
} from "@/components/events/SwapLegs";
import type { EventDto } from "./types";

function EventStatus({ event }: { event: EventDto }) {
  const { t } = useTranslation();
  if (event.reversed_by !== null) {
    return <>{t("events.table.reversedBy", { seq: event.reversed_by })}</>;
  }
  if (event.reverses_seq !== null) {
    return <>{t("events.table.reverses", { seq: event.reverses_seq })}</>;
  }
  return <span className="text-muted-foreground">—</span>;
}

export function EventsTable({
  events,
  highlightSeq = null,
}: {
  events: EventDto[];
  highlightSeq?: number | null;
}) {
  const { t } = useTranslation();
  return (
    <TableRegion caption={t("events.table.caption")}>
      <thead>
        <tr>
          <th scope="col">{t("events.table.seq")}</th>
          <th scope="col">{t("events.table.date")}</th>
          <th scope="col">{t("events.table.type")}</th>
          <th scope="col">{t("events.table.asset")}</th>
          <th scope="col" className="text-end">
            {t("events.table.quantity")}
          </th>
          <th scope="col" className="text-end">
            {t("events.table.price")}
          </th>
          <th scope="col" className="text-end">
            {t("events.table.amount")}
          </th>
          <th scope="col" className="text-end">
            {t("events.table.fee")}
          </th>
          <th scope="col">{t("events.table.status")}</th>
        </tr>
      </thead>
      <tbody>
        {events.length === 0 ? (
          <tr>
            <td colSpan={9} className="text-muted-foreground">
              {t("events.table.empty")}
            </td>
          </tr>
        ) : (
          events.map((event) => {
            const struck = cn(event.reversed_by !== null && "line-through");
            const swap = event.event_type === "SWAP";
            return (
              <tr
                key={event.seq}
                data-reversed={event.reversed_by !== null}
                data-highlight={event.seq === highlightSeq ? "" : undefined}
              >
                <th scope="row" className={cn("text-start", struck)}>
                  <Link
                    to="/events/$seq"
                    params={{ seq: event.seq }}
                    search={true}
                    className="font-medium text-link underline underline-offset-4"
                  >
                    #{event.seq}
                  </Link>
                </th>
                <td className={cn("whitespace-nowrap", struck)}>
                  {event.occurred_at === null
                    ? "—"
                    : formatDateTime(event.occurred_at)}
                </td>
                <td className={struck}>
                  <EventTypeBadge type={event.event_type} />
                </td>
                <td className={cn(swap && "[overflow-wrap:anywhere]", struck)}>
                  {swap ? (
                    <SwapPair from={event.asset} to={event.to_asset} />
                  ) : (
                    (event.asset ?? "—")
                  )}
                </td>
                <td className={cn("text-end", struck)}>
                  {swap ? (
                    <SwapQuantities
                      from={event.asset}
                      quantity={event.quantity}
                      to={event.to_asset}
                      toQuantity={event.to_quantity}
                    />
                  ) : (
                    <Amount value={event.quantity} kind="quantity" />
                  )}
                </td>
                <td className={cn("text-end", struck)}>
                  {swap ? (
                    <SwapNoPrice />
                  ) : (
                    <Amount value={event.price_usd} kind="usd" />
                  )}
                </td>
                <td className={cn("text-end", struck)}>
                  <Amount value={event.amount_usd} kind="usd" />
                </td>
                <td className={cn("text-end", struck)}>
                  <Amount value={event.fee_usd} kind="usd" />
                </td>
                <td className="whitespace-nowrap">
                  <EventStatus event={event} />
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </TableRegion>
  );
}
