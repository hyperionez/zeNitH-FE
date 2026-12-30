import { useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import {
  CircleCheck,
  Clock3,
  Copy,
  Info,
  Radar,
  Receipt,
  Scale,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { EventTypeBadge } from "@/components/events/EventTypeBadge";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatList } from "@/lib/format";
import { type TransactionAnomalyDto } from "./api";
import {
  defaultFilter,
  ecodGroupStatus,
  filterCounts,
  filterTransactionAnomalies,
  gapParts,
  rowKey,
  rowStatus,
  tailPercentile,
  type AnomalyFilter,
  type AnomalyRowStatus,
  type EcodGroup,
} from "./anomalies";
import { percent, ratio } from "./figures";
import { ActionCell, statusKeys } from "./TransactionAnomalyActions";

const codeIcons: Record<TransactionAnomalyDto["code"], LucideIcon> = {
  price_deviation: Scale,
  excessive_fee: Receipt,
  near_duplicate: Copy,
  ecod_outlier: Radar,
};

const statusIcons: Record<AnomalyRowStatus, LucideIcon> = {
  unconfirmed: Clock3,
  confirmed_valid: CircleCheck,
  needs_correction: TriangleAlert,
};

const codeKeys = {
  price_deviation: "risk.anomalies.tx.codes.price_deviation",
  excessive_fee: "risk.anomalies.tx.codes.excessive_fee",
  near_duplicate: "risk.anomalies.tx.codes.near_duplicate",
  ecod_outlier: "risk.anomalies.tx.codes.ecod_outlier",
} as const;

const featureKeys = {
  notional_usd: "risk.anomalies.tx.features.notional_usd",
  fee_ratio: "risk.anomalies.tx.features.fee_ratio",
  price_deviation: "risk.anomalies.tx.features.price_deviation",
  time_gap_seconds: "risk.anomalies.tx.features.time_gap_seconds",
} as const;

const groupKeys = {
  trade_buy: "risk.anomalies.tx.groups.trade_buy",
  trade_sell: "risk.anomalies.tx.groups.trade_sell",
  swap: "risk.anomalies.tx.groups.swap",
  cash_flow: "risk.anomalies.tx.groups.cash_flow",
} as const satisfies Record<EcodGroup, string>;

const filters: AnomalyFilter[] = ["unconfirmed", "confirmed", "all"];

const filterKeys = {
  unconfirmed: "risk.anomalies.tx.filters.unconfirmed",
  confirmed: "risk.anomalies.tx.filters.confirmed",
  all: "risk.anomalies.tx.filters.all",
} as const;

function gapText(t: TFunction, raw: string | null) {
  const parts = gapParts(raw);
  if (parts === null) {
    return "—";
  }
  if (parts.kind === "seconds") {
    return t("risk.anomalies.tx.gapSeconds", { count: parts.count });
  }
  if (parts.kind === "minutes") {
    return t("risk.anomalies.tx.gapMinutes", { count: parts.count });
  }
  return t("risk.anomalies.tx.gapMinutesSeconds", {
    minutes: parts.minutes,
    seconds: parts.seconds,
  });
}

function observedText(t: TFunction, item: TransactionAnomalyDto) {
  if (item.code === "near_duplicate") {
    return {
      value: gapText(t, item.observed_value),
      limit: gapText(t, item.threshold_value),
    };
  }
  if (item.code === "ecod_outlier") {
    return {
      value: ratio(item.observed_value),
      limit: ratio(item.threshold_value),
    };
  }
  return {
    value: percent(item.observed_value),
    limit: percent(item.threshold_value),
  };
}

function tailText(t: TFunction, raw: string | null) {
  const tail = tailPercentile(raw);
  if (tail === null) {
    return null;
  }
  return tail.kind === "sub_tenth"
    ? t("risk.anomalies.tx.ecodTailSubTenth")
    : t("risk.anomalies.tx.ecodTail", { value: percent(tail.value) });
}

function Finding({ item }: { item: TransactionAnomalyDto }) {
  const { t } = useTranslation();
  const Icon = codeIcons[item.code];
  const tail = tailText(t, item.top_feature_percentile);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1.5 font-medium">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {t(codeKeys[item.code])}
      </span>
      <span className="text-xs text-muted-foreground">
        {t(
          item.layer === "rule"
            ? "risk.anomalies.tx.layer.rule"
            : "risk.anomalies.tx.layer.ecod",
        )}
      </span>
      {item.peer_seq === null ? null : (
        <Link
          to="/events/$seq"
          params={{ seq: item.peer_seq }}
          aria-label={t("risk.anomalies.tx.peerLinkLabel", {
            seq: item.peer_seq,
          })}
          className="text-xs text-link underline underline-offset-2"
        >
          {t("risk.anomalies.tx.peerLink", { seq: item.peer_seq })}
        </Link>
      )}
      {item.top_feature === null ? null : (
        <span className="text-xs text-muted-foreground">
          {t("risk.anomalies.tx.topFeatureHint", {
            feature: t(featureKeys[item.top_feature]),
          })}
          {tail === null ? null : ` · ${tail}`}
        </span>
      )}
    </div>
  );
}

function StatusCell({ item }: { item: TransactionAnomalyDto }) {
  const { t } = useTranslation();
  const status = rowStatus(item);
  const Icon = statusIcons[status];
  return (
    <div className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1.5">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {t(statusKeys[status])}
      </span>
      {status === "confirmed_valid" ? (
        <span className="text-xs text-muted-foreground">
          {t("risk.anomalies.tx.status.confirmed_valid_hint")}
        </span>
      ) : null}
      {status === "needs_correction" ? (
        <Link
          to="/events/$seq"
          params={{ seq: item.seq }}
          className="text-xs text-link underline underline-offset-2"
        >
          {t("risk.anomalies.tx.openToCorrect")}
        </Link>
      ) : null}
      {item.confirmation?.note ? (
        <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {item.confirmation.note}
        </span>
      ) : null}
    </div>
  );
}

function EcodNotice({ active }: { active: string[] }) {
  const { t } = useTranslation();
  const groups = ecodGroupStatus(active);
  const activeGroups = groups.filter((group) => group.active);
  if (activeGroups.length === groups.length) {
    return null;
  }
  if (activeGroups.length === 0) {
    return (
      <p className="anomaly-info-strip text-sm">
        <Info aria-hidden="true" className="size-4 shrink-0" />
        {t("risk.anomalies.tx.ecodInactiveAll")}
      </p>
    );
  }
  return (
    <p className="text-xs text-muted-foreground">
      {t("risk.anomalies.tx.ecodPartial", {
        groups: formatList(
          activeGroups.map((group) => t(groupKeys[group.group])),
        ),
      })}
    </p>
  );
}

function EmptyFilter({
  filter,
  confirmedCount,
  onShowConfirmed,
}: {
  filter: AnomalyFilter;
  confirmedCount: number;
  onShowConfirmed: () => void;
}) {
  const { t } = useTranslation();
  if (filter === "confirmed") {
    return (
      <p className="text-sm text-muted-foreground">
        {t("risk.anomalies.tx.emptyConfirmed")}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <CircleCheck aria-hidden="true" className="size-4 text-gain" />
      <span>{t("risk.anomalies.tx.emptyUnconfirmed")}</span>
      <Button
        variant="outline"
        size="sm"
        data-anomaly-empty-action="true"
        onClick={onShowConfirmed}
      >
        {t("risk.anomalies.tx.viewConfirmed", { count: confirmedCount })}
      </Button>
    </div>
  );
}

function cardTone(items: readonly TransactionAnomalyDto[]) {
  const statuses = items.map(rowStatus);
  if (statuses.includes("needs_correction")) {
    return "loss";
  }
  return statuses.includes("unconfirmed") ? "caution" : "clear";
}

export function TransactionAnomalyCard({
  items,
  ecodActiveGroups,
}: {
  items: TransactionAnomalyDto[];
  ecodActiveGroups: string[];
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const body = useRef<HTMLTableSectionElement>(null);
  const [chosen, setChosen] = useState<AnomalyFilter | null>(null);
  const filter = chosen ?? defaultFilter(items);
  const counts = filterCounts(items);
  const visible = filterTransactionAnomalies(items, filter);

  function focusNext(key: string) {
    const keys = visible.map(rowKey);
    const index = keys.indexOf(key);
    const candidates = [...keys.slice(index + 1), ...keys.slice(0, index)];
    requestAnimationFrame(() => {
      const root = body.current?.closest(".risk-card");
      for (const candidate of candidates) {
        const target = root?.querySelector<HTMLElement>(
          `[data-anomaly-action="${candidate}"] button, button[data-anomaly-action="${candidate}"]`,
        );
        if (target) {
          target.focus();
          return;
        }
      }
      root
        ?.querySelector<HTMLElement>('[data-anomaly-empty-action="true"]')
        ?.focus();
    });
  }

  return (
    <article
      aria-labelledby={headingId}
      className="risk-card risk-card-tx-anomaly flex flex-col gap-4"
      data-tone={cardTone(items)}
    >
      <div className="anomaly-card-header">
        <div className="flex flex-col gap-1">
          <h3 id={headingId} className="font-medium">
            {t("risk.anomalies.tx.title")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("risk.anomalies.tx.subtitle")}
          </p>
        </div>
        {items.length === 0 ? null : (
          <div
            role="group"
            aria-label={t("risk.anomalies.tx.filterLabel")}
            className="anomaly-filter-group"
          >
            {filters.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={filter === option}
                onClick={() => {
                  setChosen(option);
                }}
              >
                {t(filterKeys[option], { count: counts[option] })}
              </button>
            ))}
          </div>
        )}
      </div>
      <EcodNotice active={ecodActiveGroups} />
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm">
          <ShieldCheck aria-hidden="true" className="size-4 text-gain" />
          {t("risk.anomalies.tx.emptyAll")}
        </p>
      ) : visible.length === 0 ? (
        <EmptyFilter
          filter={filter}
          confirmedCount={counts.confirmed}
          onShowConfirmed={() => {
            setChosen("confirmed");
          }}
        />
      ) : (
        <TableRegion
          caption={t("risk.anomalies.tx.tableCaption")}
          className="anomaly-table anomaly-tx-table"
        >
          <colgroup>
            <col className="w-[18%]" />
            <col className="w-[24%]" />
            <col className="w-[20%]" />
            <col className="w-[16%]" />
            <col className="w-[22%]" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{t("risk.anomalies.tx.columns.event")}</th>
              <th scope="col">{t("risk.anomalies.tx.columns.finding")}</th>
              <th scope="col">{t("risk.anomalies.tx.columns.observed")}</th>
              <th scope="col">{t("risk.anomalies.tx.columns.status")}</th>
              <th scope="col">{t("risk.anomalies.tx.columns.action")}</th>
            </tr>
          </thead>
          <tbody ref={body}>
            {visible.map((item) => {
              const observed = observedText(t, item);
              return (
                <tr key={rowKey(item)} data-status={rowStatus(item)}>
                  <th
                    scope="row"
                    data-label={t("risk.anomalies.tx.columns.event")}
                    className="text-start font-normal"
                  >
                    <div className="flex flex-col gap-1">
                      <Link
                        to="/events/$seq"
                        params={{ seq: item.seq }}
                        aria-label={t("risk.anomalies.tx.eventLinkLabel", {
                          seq: item.seq,
                        })}
                        className="font-medium text-link underline underline-offset-2"
                      >
                        {t("risk.anomalies.tx.eventLink", { seq: item.seq })}
                      </Link>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(item.occurred_at)}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <EventTypeBadge type={item.event_type} />
                        <span className="[overflow-wrap:anywhere]">
                          {item.asset ?? "—"}
                        </span>
                      </span>
                    </div>
                  </th>
                  <td data-label={t("risk.anomalies.tx.columns.finding")}>
                    <Finding item={item} />
                  </td>
                  <td
                    data-label={t("risk.anomalies.tx.columns.observed")}
                    className="tabular-nums"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span>{observed.value}</span>
                      <span className="text-xs text-muted-foreground">
                        {t("risk.anomalies.tx.limitValue", {
                          limit: observed.limit,
                        })}
                      </span>
                    </div>
                  </td>
                  <td data-label={t("risk.anomalies.tx.columns.status")}>
                    <StatusCell item={item} />
                  </td>
                  <td data-cell="actions">
                    <ActionCell
                      key={`${rowKey(item)}:${rowStatus(item)}`}
                      item={item}
                      onFocusNext={focusNext}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableRegion>
      )}
      <details className="risk-disclosure">
        <summary>{t("risk.anomalies.tx.disclosureSummary")}</summary>
        <div className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>{t("risk.anomalies.tx.explanation")}</p>
          <p className="font-medium text-foreground">
            {t("risk.anomalies.tx.ecodGroupsHeading")}
          </p>
          <dl className="anomaly-meta-grid">
            {ecodGroupStatus(ecodActiveGroups).map((group) => (
              <div key={group.group} className="flex flex-col gap-0.5">
                <dt>{t(groupKeys[group.group])}</dt>
                <dd className="text-foreground">
                  {t(
                    group.active
                      ? "risk.anomalies.tx.groupActive"
                      : "risk.anomalies.tx.groupInactive",
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </details>
    </article>
  );
}
