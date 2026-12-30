import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import type { TFunction } from "i18next";
import {
  ArrowDownRight,
  ArrowUpRight,
  Clock3,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { TableRegion } from "@/components/TableRegion";
import { formatDay, formatList } from "@/lib/format";
import type { MarketAnomalyDto } from "./api";
import {
  buildMarketAnomalyStrip,
  distinctAssets,
  excessBarPercent,
  marketAnomalyWindowDays,
  type MarketAnomalySlot,
} from "./anomalies";
import { percent, ratio } from "./figures";

type SignalKind = "up" | "down" | "variance";

const signalIcons: Record<SignalKind, LucideIcon> = {
  up: ArrowUpRight,
  down: ArrowDownRight,
  variance: Zap,
};

const signalKeys = {
  up: "risk.anomalies.market.signals.abs_return_up",
  down: "risk.anomalies.market.signals.abs_return_down",
  variance: "risk.anomalies.market.signals.variance_surprise",
} as const satisfies Record<SignalKind, string>;

const methodKeys = {
  spot: "risk.anomalies.market.methods.spot",
  dspot: "risk.anomalies.market.methods.dspot",
} as const;

const lastIndex = marketAnomalyWindowDays - 1;

function signalKind(item: MarketAnomalyDto): SignalKind {
  if (item.signal === "variance_surprise") {
    return "variance";
  }
  return item.direction === "up" ? "up" : "down";
}

function valueText(t: TFunction, item: MarketAnomalyDto, raw: string) {
  if (item.signal === "variance_surprise") {
    return t("risk.anomalies.market.multiplier", { value: ratio(raw) });
  }
  return percent(raw);
}

function observedText(t: TFunction, item: MarketAnomalyDto) {
  const value = valueText(t, item, item.observed_value);
  if (item.signal === "variance_surprise") {
    return value;
  }
  return t(
    item.direction === "up"
      ? "risk.anomalies.market.signedPositive"
      : "risk.anomalies.market.signedNegative",
    { value },
  );
}

function itemSummary(t: TFunction, item: MarketAnomalyDto) {
  return `${item.asset}: ${t(signalKeys[signalKind(item)])} ${observedText(t, item)} (${t("risk.anomalies.market.multiplier", { value: ratio(item.excess_ratio) })})`;
}

function slotLabel(t: TFunction, slot: MarketAnomalySlot) {
  const date = formatDay(slot.day);
  if (slot.items.length === 0) {
    return t("risk.anomalies.market.slotQuietLabel", { date });
  }
  return t("risk.anomalies.market.slotHitLabel", {
    date,
    summary: formatList(slot.items.map((item) => itemSummary(t, item))),
  });
}

function Readout({ slot }: { slot: MarketAnomalySlot | null }) {
  const { t } = useTranslation();
  let text: string;
  if (slot === null) {
    text = t("risk.anomalies.market.stripIdle");
  } else if (slot.items.length === 0) {
    text = t("risk.anomalies.market.stripQuiet", { date: formatDay(slot.day) });
  } else {
    text = t("risk.anomalies.market.stripHit", {
      date: formatDay(slot.day),
      count: slot.items.length,
      summary: formatList(slot.items.map((item) => itemSummary(t, item))),
    });
  }
  return (
    <p className="min-h-5 text-xs text-muted-foreground tabular-nums">{text}</p>
  );
}

function Strip({
  slots,
  inspectedDay,
  onInspect,
}: {
  slots: MarketAnomalySlot[];
  inspectedDay: string | null;
  onInspect: (day: string | null) => void;
}) {
  const { t } = useTranslation();
  const [focusedIndex, setFocusedIndex] = useState(lastIndex);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const inspected = slots.find((slot) => slot.day === inspectedDay) ?? null;

  function moveTo(index: number) {
    setFocusedIndex(index);
    onInspect(slots[index].day);
    buttons.current[index]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const targets: Partial<Record<string, number>> = {
      ArrowLeft: Math.max(0, index - 1),
      ArrowRight: Math.min(lastIndex, index + 1),
      Home: 0,
      End: lastIndex,
    };
    if (event.key === "Escape") {
      onInspect(null);
      return;
    }
    const target = targets[event.key];
    if (target !== undefined) {
      event.preventDefault();
      moveTo(target);
    }
  }

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      onInspect(null);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Readout slot={inspected} />
      <div
        role="listbox"
        tabIndex={-1}
        aria-label={t("risk.anomalies.market.stripLabel")}
        aria-orientation="horizontal"
        className="anomaly-market-strip"
        onMouseLeave={() => {
          onInspect(null);
        }}
        onBlur={onBlur}
      >
        {slots.map((slot, index) => {
          const height = 10 + Math.min(1, (slot.maxExcessRatio - 1) / 2) * 14;
          return (
            <button
              key={slot.day}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="option"
              aria-selected={slot.day === inspectedDay}
              aria-label={slotLabel(t, slot)}
              tabIndex={index === focusedIndex ? 0 : -1}
              data-kind={slot.kind}
              data-dimmed={
                inspectedDay !== null && slot.day !== inspectedDay
                  ? "true"
                  : undefined
              }
              style={
                slot.items.length === 0
                  ? undefined
                  : ({
                      "--slot-height": `${String(height)}px`,
                    } as CSSProperties)
              }
              className="anomaly-market-slot"
              onMouseEnter={() => {
                onInspect(slot.day);
              }}
              onFocus={() => {
                setFocusedIndex(index);
                onInspect(slot.day);
              }}
              onKeyDown={(event) => {
                onKeyDown(event, index);
              }}
            />
          );
        })}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>{formatDay(slots[0].day)}</span>
        <span className="anomaly-axis-mid">
          {formatDay(slots[Math.floor(lastIndex / 2)].day)}
        </span>
        <span>{formatDay(slots[lastIndex].day)}</span>
      </div>
    </div>
  );
}

export function MarketAnomalyCard({
  anomalies,
  generatedAt,
}: {
  anomalies: MarketAnomalyDto[];
  generatedAt: string;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const slots = buildMarketAnomalyStrip(anomalies, generatedAt.slice(0, 10));
  const methods = [...new Set(anomalies.map((item) => item.method))];
  const targetQ = anomalies[0]?.target_q ?? "0.01";
  return (
    <article
      aria-labelledby={headingId}
      className="risk-card risk-card-market-anomaly flex flex-col gap-4"
      data-tone={anomalies.length > 0 ? "alert" : "clear"}
    >
      <div className="anomaly-card-header">
        <div className="flex flex-col gap-1">
          <h3 id={headingId} className="font-medium">
            {t("risk.anomalies.market.title")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("risk.anomalies.market.subtitle")}
          </p>
        </div>
        <span className="text-sm text-muted-foreground tabular-nums">
          {anomalies.length === 0
            ? t("risk.anomalies.market.countZero")
            : t("risk.anomalies.market.countSummary", {
                count: anomalies.length,
                assets: distinctAssets(anomalies),
              })}
        </span>
      </div>
      {anomalies.length === 0 ? (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Clock3 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("risk.anomalies.market.emptyUnknown")}
        </p>
      ) : (
        <>
          {slots.length === 0 ? null : (
            <Strip
              slots={slots}
              inspectedDay={inspectedDay}
              onInspect={setInspectedDay}
            />
          )}
          <TableRegion
            caption={t("risk.anomalies.market.tableCaption")}
            className="anomaly-table"
          >
            <thead>
              <tr>
                <th scope="col">{t("risk.anomalies.market.columns.day")}</th>
                <th scope="col">{t("risk.anomalies.market.columns.asset")}</th>
                <th scope="col">{t("risk.anomalies.market.columns.signal")}</th>
                <th scope="col" className="text-end">
                  {t("risk.anomalies.market.columns.observed")}
                </th>
                <th scope="col" className="text-end">
                  {t("risk.anomalies.market.columns.threshold")}
                </th>
                <th scope="col" className="text-end">
                  {t("risk.anomalies.market.columns.excess")}
                </th>
              </tr>
            </thead>
            <tbody>
              {anomalies.map((item) => {
                const kind = signalKind(item);
                const Icon = signalIcons[kind];
                return (
                  <tr
                    key={`${item.day}:${item.asset}:${item.signal}`}
                    data-highlighted={
                      inspectedDay === item.day ? "true" : undefined
                    }
                    onMouseEnter={() => {
                      setInspectedDay(item.day);
                    }}
                    onMouseLeave={() => {
                      setInspectedDay(null);
                    }}
                  >
                    <td className="tabular-nums">{formatDay(item.day)}</td>
                    <th
                      scope="row"
                      className="text-start font-medium [overflow-wrap:anywhere]"
                    >
                      {item.asset}
                    </th>
                    <td>
                      <span className="inline-flex items-center gap-1.5">
                        <Icon aria-hidden="true" className="size-4 shrink-0" />
                        {t(signalKeys[kind])}
                      </span>
                    </td>
                    <td className="text-end tabular-nums">
                      {observedText(t, item)}
                    </td>
                    <td className="text-end tabular-nums">
                      {valueText(t, item, item.threshold_zq)}
                    </td>
                    <td className="text-end tabular-nums">
                      {t("risk.anomalies.market.multiplier", {
                        value: ratio(item.excess_ratio),
                      })}
                      <span aria-hidden="true" className="anomaly-excess-bar">
                        <span
                          className="anomaly-excess-fill"
                          data-kind={kind}
                          style={{
                            inlineSize: `${String(excessBarPercent(item.excess_ratio))}%`,
                          }}
                        />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableRegion>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        {t("risk.anomalies.market.disclaimer")}
      </p>
      <details className="risk-disclosure">
        <summary>{t("risk.anomalies.market.disclosureSummary")}</summary>
        <div className="flex flex-col gap-3 text-sm text-muted-foreground">
          <p>{t("risk.anomalies.market.explanation")}</p>
          <dl className="anomaly-meta-grid">
            <div className="flex flex-col gap-0.5">
              <dt>{t("risk.anomalies.market.meta.window")}</dt>
              <dd className="text-foreground">
                {t("risk.anomalies.market.meta.windowValue")}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt>{t("risk.anomalies.market.meta.tailRate")}</dt>
              <dd className="text-foreground tabular-nums">
                {percent(targetQ)}
              </dd>
            </div>
            {methods.length === 0 ? null : (
              <div className="flex flex-col gap-0.5">
                <dt>{t("risk.anomalies.market.meta.methodsUsed")}</dt>
                <dd className="text-foreground">
                  {formatList(
                    methods.map((method) =>
                      method === "dspot"
                        ? t(methodKeys.dspot)
                        : t(methodKeys.spot),
                    ),
                  )}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </details>
    </article>
  );
}
