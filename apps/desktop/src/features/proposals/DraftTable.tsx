import { Fragment, useId } from "react";
import { Link } from "@tanstack/react-router";
import { CircleX, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { rejectionMessage } from "@/components/events/draft";
import { EventTypeBadge } from "@/components/events/EventTypeBadge";
import { Pagination } from "@/components/events/Pagination";
import {
  SwapNoPrice,
  SwapPair,
  SwapQuantities,
} from "@/components/events/SwapLegs";
import type { PageSize } from "@/components/events/page-sizes";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import type {
  ProposalItemDto,
  ProposalItemErrorDto,
  ProposalWarningDto,
} from "./api";

export const draftPageSize: PageSize = 50;

export function editButtonId(prefix: string, ord: number) {
  return `${prefix}-edit-${String(ord)}`;
}

export function hasIssue(
  item: ProposalItemDto,
  errors: Map<number, ProposalItemErrorDto>,
) {
  return item.warnings.length > 0 || errors.has(item.batch_ord);
}

function WarningText({ warning }: { warning: ProposalWarningDto }) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  if (warning.code === "amount_recomputed" && warning.amounts !== null) {
    return (
      <>
        {t("proposals.warnings.amountRecomputed")}{" "}
        <Amount value={warning.amounts.from} kind="usd" />{" "}
        {t("proposals.warnings.amountRecomputedTo")}{" "}
        <Amount value={warning.amounts.to} kind="usd" />
      </>
    );
  }
  if (warning.code === "fee_in_asset") {
    return t("proposals.warnings.feeInAsset", { asset: warning.asset ?? "—" });
  }
  if (warning.code === "fair_value_estimated") {
    return t("proposals.warnings.fair_value_estimated");
  }
  if (hidden) {
    return t("proposals.hiddenWarnings", { count: 1 });
  }
  return warning.code === "low_confidence"
    ? t("proposals.warnings.lowConfidence", { part: warning.text ?? "" })
    : t("proposals.warnings.ambiguity", { text: warning.text ?? "" });
}

export function DraftTable({
  items,
  errors,
  editable,
  page,
  issuesOnly,
  editPrefix,
  onPage,
  onIssuesOnly,
  onEdit,
}: {
  items: ProposalItemDto[];
  errors: Map<number, ProposalItemErrorDto>;
  editable: boolean;
  page: number;
  issuesOnly: boolean;
  editPrefix: string;
  onPage: (page: number) => void;
  onIssuesOnly: (issuesOnly: boolean) => void;
  onEdit: (item: ProposalItemDto) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const shown = issuesOnly
    ? items.filter((item) => hasIssue(item, errors))
    : items;
  const pages = Math.max(1, Math.ceil(shown.length / draftPageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * draftPageSize;
  const pageItems = shown.slice(start, start + draftPageSize);
  const withWarnings = items.filter((item) => item.warnings.length > 0).length;
  const columns = editable ? 9 : 8;
  const summary = [
    t("proposals.table.summaryDrafts", { count: items.length }),
    t("proposals.table.summaryWarnings", { count: withWarnings }),
    t("proposals.table.summaryFailed", { count: errors.size }),
  ].join(" · ");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p>{summary}</p>
        <label htmlFor={`${id}-issues`} className="flex items-center gap-2">
          <input
            id={`${id}-issues`}
            type="checkbox"
            checked={issuesOnly}
            onChange={(event) => {
              onIssuesOnly(event.currentTarget.checked);
            }}
            className="size-4 accent-primary"
          />
          {t("proposals.table.issuesOnly")}
        </label>
      </div>
      <TableRegion caption={t("proposals.table.caption")}>
        <colgroup>
          <col className="w-14" />
          <col className="w-32" />
          <col className="w-20" />
          <col />
          <col />
          <col />
          <col />
          <col className="w-36" />
          {editable ? <col className="w-20" /> : null}
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{t("events.table.seq")}</th>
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
            <th scope="col">{t("proposals.table.time")}</th>
            {editable ? (
              <th scope="col">
                <span className="sr-only">{t("proposals.table.action")}</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {pageItems.length === 0 ? (
            <tr>
              <td colSpan={columns} className="text-muted-foreground">
                {t("proposals.table.noIssues")}
              </td>
            </tr>
          ) : null}
          {pageItems.map((item) => {
            const number = item.batch_ord + 1;
            const error = errors.get(item.batch_ord);
            const swap = item.event_type === "SWAP";
            const detailed =
              item.note !== null ||
              item.reverses_seq !== null ||
              item.warnings.length > 0 ||
              error !== undefined ||
              item.resulting_seq !== null;
            return (
              <Fragment key={item.id}>
                <tr
                  data-failed={error === undefined ? undefined : ""}
                  className={error === undefined ? undefined : "bg-loss/5"}
                >
                  <th scope="row" className="text-start font-medium">
                    <span className="inline-flex items-center gap-1">
                      {number}
                      {item.warnings.length > 0 ? (
                        <TriangleAlert
                          role="img"
                          aria-label={t("proposals.table.warningIcon")}
                          className="size-4 text-caution"
                        />
                      ) : null}
                      {error === undefined ? null : (
                        <CircleX
                          role="img"
                          aria-label={t("proposals.table.errorIcon")}
                          className="size-4 text-loss"
                        />
                      )}
                    </span>
                  </th>
                  <td>
                    <EventTypeBadge type={item.event_type} />
                  </td>
                  <td className={swap ? "[overflow-wrap:anywhere]" : undefined}>
                    {swap ? (
                      <SwapPair from={item.asset} to={item.to_asset} />
                    ) : (
                      (item.asset ?? "—")
                    )}
                  </td>
                  <td className="text-end tabular-nums">
                    {swap ? (
                      <SwapQuantities
                        from={item.asset}
                        quantity={item.quantity}
                        to={item.to_asset}
                        toQuantity={item.to_quantity}
                      />
                    ) : (
                      <Amount value={item.quantity} kind="quantity" />
                    )}
                  </td>
                  <td className="text-end tabular-nums">
                    {swap ? (
                      <SwapNoPrice />
                    ) : (
                      <Amount value={item.price_usd} kind="usd" />
                    )}
                  </td>
                  <td className="text-end tabular-nums">
                    <Amount value={item.amount_usd} kind="usd" />
                  </td>
                  <td className="text-end tabular-nums">
                    <Amount value={item.fee_usd} kind="usd" />
                  </td>
                  <td>
                    <time dateTime={item.occurred_at}>
                      {formatDateTime(item.occurred_at)}
                    </time>
                  </td>
                  {editable ? (
                    <td>
                      <Button
                        id={editButtonId(editPrefix, item.batch_ord)}
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("proposals.table.editLabel", {
                          n: number,
                        })}
                        onClick={() => {
                          onEdit(item);
                        }}
                      >
                        {t("proposals.table.edit")}
                      </Button>
                    </td>
                  ) : null}
                </tr>
                {detailed ? (
                  <tr className="border-t-0!">
                    <td colSpan={columns} className="pt-0">
                      <ul className="flex flex-col gap-1 text-sm">
                        {item.note === null ? null : (
                          <li className="text-muted-foreground">{item.note}</li>
                        )}
                        {item.reverses_seq === null ? null : (
                          <li>
                            <Link
                              to="/events/$seq"
                              params={{ seq: item.reverses_seq }}
                              className="text-link underline underline-offset-4"
                            >
                              {t("proposals.table.reverses", {
                                seq: item.reverses_seq,
                              })}
                            </Link>
                          </li>
                        )}
                        {item.warnings.map((warning, index) => (
                          <li
                            key={`${warning.code}-${String(index)}`}
                            className="flex items-start gap-1"
                          >
                            <TriangleAlert
                              aria-hidden="true"
                              className="mt-0.5 size-4 shrink-0 text-caution"
                            />
                            <span>
                              <WarningText warning={warning} />
                            </span>
                          </li>
                        ))}
                        {error === undefined ? null : (
                          <li className="flex items-start gap-1 text-loss">
                            <CircleX
                              aria-hidden="true"
                              className="mt-0.5 size-4 shrink-0"
                            />
                            {error.reason === null
                              ? t("proposals.preview.unknownError")
                              : rejectionMessage(t, error.reason)}
                          </li>
                        )}
                        {item.resulting_seq === null ? null : (
                          <li>
                            <Link
                              to="/events/$seq"
                              params={{ seq: item.resulting_seq }}
                              className="text-link underline underline-offset-4"
                            >
                              {t("proposals.table.recordedAs", {
                                seq: item.resulting_seq,
                              })}
                            </Link>
                          </li>
                        )}
                      </ul>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </TableRegion>
      {shown.length > draftPageSize ? (
        <Pagination
          page={current}
          size={draftPageSize}
          total={shown.length}
          countLabel={t("proposals.table.summaryDrafts", {
            count: shown.length,
          })}
          sizeLocked
          onChange={(next) => {
            onPage(next.page);
          }}
        />
      ) : null}
    </div>
  );
}
