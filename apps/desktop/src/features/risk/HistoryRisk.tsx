import { lazy, Suspense, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";
import { TableRegion } from "@/components/TableRegion";
import { signOf } from "@/lib/format";
import {
  attributionQueryOptions,
  performanceHistoryQueryOptions,
  riskReportQueryOptions,
  type PerformanceHistoryDto,
  type ReturnAttributionDto,
  type RiskReportDto,
  type RiskWindowInput,
} from "./api";
import { Figures, percent, ratio, Section, signedPercent } from "./figures";
import { DaySeriesChart, ReturnHistogram } from "./HistoryCharts";

const AllocationHistory = lazy(async () => ({
  default: (await import("./AllocationHistory")).AllocationHistory,
}));

const signColors = {
  positive: "text-gain",
  negative: "text-loss",
  zero: undefined,
};

function SignedCell({ value }: { value: string | null }) {
  return (
    <td
      className={`text-end tabular-nums ${value === null ? "" : (signColors[signOf(value)] ?? "")}`}
    >
      {signedPercent(value)}
    </td>
  );
}

function QueryNotice({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return (
    <p className="text-sm text-muted-foreground">{t(errorMessageKey(error))}</p>
  );
}

function HistoricalFigures({ report }: { report: RiskReportDto }) {
  const { t } = useTranslation();
  const metrics = report.historical;
  if (metrics === null) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("risk.history.noData")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Figures
        items={[
          {
            label: t("risk.metrics.totalReturn"),
            value: signedPercent(metrics.total_return),
          },
          {
            label: t("risk.metrics.annualizedReturn"),
            value: signedPercent(metrics.annualized_return),
          },
          {
            label: t("risk.metrics.volatility"),
            value: percent(metrics.annualized_volatility),
          },
          {
            label: t("risk.metrics.sharpe"),
            value: ratio(metrics.sharpe_ratio),
          },
          {
            label: t("risk.metrics.sortino"),
            value: ratio(metrics.sortino_ratio),
          },
          {
            label: t("risk.metrics.maxDrawdown"),
            value: signedPercent(metrics.max_drawdown),
          },
          {
            label: t("risk.metrics.bestDay"),
            value: signedPercent(metrics.best_day),
          },
          {
            label: t("risk.metrics.worstDay"),
            value: signedPercent(metrics.worst_day),
          },
          {
            label: t("risk.metrics.positiveDays"),
            value: percent(metrics.positive_day_ratio),
          },
          {
            label: t("risk.metrics.beta", { asset: report.benchmark_asset }),
            value: ratio(report.historical_benchmark?.beta),
          },
          {
            label: t("risk.metrics.alpha", { asset: report.benchmark_asset }),
            value: signedPercent(report.historical_benchmark?.jensen_alpha),
          },
          {
            label: t("risk.metrics.trackingError"),
            value: percent(report.historical_benchmark?.tracking_error),
          },
        ]}
      />
      {report.historical_partial_days > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("risk.history.partialDays", {
            count: report.historical_partial_days,
          })}
        </p>
      ) : null}
    </div>
  );
}

function HistoryCharts({ history }: { history: PerformanceHistoryDto }) {
  const { t } = useTranslation();
  const volatility = t("risk.metrics.volatility");
  const drawdown = t("risk.history.drawdown");
  return (
    <div className="flex flex-col gap-4">
      <div className="masonry-grid split-even">
        <div className="zenith-card min-w-0 p-4">
          <DaySeriesChart
            title={t("risk.history.rollingTitle")}
            summary={t("risk.history.rollingSummary")}
            valueLabel={volatility}
            signed={false}
            points={history.rolling.map((point) => ({
              day: point.day,
              value:
                point.annualized_volatility === null
                  ? null
                  : Number(point.annualized_volatility),
              text: percent(point.annualized_volatility),
            }))}
          />
        </div>
        <div className="zenith-card min-w-0 p-4">
          <DaySeriesChart
            title={t("risk.history.drawdownTitle")}
            summary={t("risk.history.drawdownSummary")}
            valueLabel={drawdown}
            signed
            points={history.drawdown.map((point) => ({
              day: point.day,
              value: point.drawdown === null ? null : Number(point.drawdown),
              text: signedPercent(point.drawdown),
            }))}
          />
        </div>
      </div>
      <div className="masonry-grid split-even">
        <div className="zenith-card min-w-0 p-4">
          <MonthlyTable history={history} />
        </div>
        <div className="zenith-card min-w-0 p-4">
          <ReturnHistogram history={history} />
        </div>
      </div>
    </div>
  );
}

function MonthlyTable({ history }: { history: PerformanceHistoryDto }) {
  const { t, i18n } = useTranslation();
  const month = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <TableRegion
      caption={t("risk.history.monthlyTitle", {
        asset: history.benchmark_asset,
      })}
      className="max-h-96"
    >
      <thead>
        <tr>
          <th scope="col" className="text-start">
            {t("risk.history.month")}
          </th>
          <th scope="col" className="text-end">
            {t("risk.history.portfolio")}
          </th>
          <th scope="col" className="text-end">
            {history.benchmark_asset}
          </th>
        </tr>
      </thead>
      <tbody>
        {[...history.monthly].reverse().map((row) => (
          <tr key={`${String(row.year)}-${String(row.month)}`}>
            <th scope="row" className="text-start font-normal">
              {month.format(Date.UTC(row.year, row.month - 1, 1))}
            </th>
            <SignedCell value={row.portfolio} />
            <SignedCell value={row.benchmark} />
          </tr>
        ))}
      </tbody>
    </TableRegion>
  );
}

function AttributionTable({
  attribution,
}: {
  attribution: ReturnAttributionDto;
}) {
  const { t } = useTranslation();
  const rows = [
    ...attribution.assets.map((asset) => ({
      key: asset.asset,
      label: asset.asset,
      value: asset.contribution,
    })),
    {
      key: "trading",
      label: t("risk.attribution.trading"),
      value: attribution.residual_trading_and_events,
    },
    {
      key: "compounding",
      label: t("risk.attribution.compounding"),
      value: attribution.residual_compounding,
    },
  ];
  return (
    <TableRegion caption={t("risk.attribution.title")}>
      <thead>
        <tr>
          <th scope="col" className="text-start">
            {t("risk.attribution.source")}
          </th>
          <th scope="col" className="text-end">
            {t("risk.attribution.contribution")}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th scope="row" className="text-start font-normal">
              {row.label}
            </th>
            <SignedCell value={row.value} />
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t font-medium">
          <th scope="row" className="text-start">
            {t("risk.attribution.total")}
          </th>
          <SignedCell value={attribution.time_weighted_return} />
        </tr>
      </tfoot>
    </TableRegion>
  );
}

export function HistoryRisk({ window }: { window: RiskWindowInput }) {
  const { t } = useTranslation();
  const id = useId();
  const report = useQuery(riskReportQueryOptions(window));
  const history = useQuery(performanceHistoryQueryOptions(window));
  const attribution = useQuery(attributionQueryOptions(window));
  return (
    <div className="flex flex-col gap-12">
      <Section
        id={`${id}-metrics`}
        title={t("risk.history.title")}
        description={t("risk.history.description")}
      >
        {report.error ? (
          <QueryNotice error={report.error} />
        ) : report.data === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <HistoricalFigures report={report.data} />
        )}
      </Section>
      <Section id={`${id}-charts`} title={t("risk.history.chartsTitle")}>
        {history.error ? (
          <QueryNotice error={history.error} />
        ) : history.data === undefined ? (
          <Skeleton className="h-72 w-full" />
        ) : (
          <HistoryCharts history={history.data} />
        )}
      </Section>
      <Section
        card
        id={`${id}-attribution`}
        title={t("risk.attribution.sectionTitle")}
        description={t("risk.attribution.description")}
      >
        {attribution.error ? (
          <QueryNotice error={attribution.error} />
        ) : attribution.data === undefined ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <AttributionTable attribution={attribution.data} />
        )}
      </Section>
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <AllocationHistory />
      </Suspense>
    </div>
  );
}
