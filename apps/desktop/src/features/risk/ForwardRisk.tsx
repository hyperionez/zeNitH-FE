import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Amount } from "@/components/Amount";
import { Skeleton } from "@/components/Skeleton";
import { TableRegion } from "@/components/TableRegion";
import { formatDay } from "@/lib/format";
import {
  correlationQueryOptions,
  riskReportQueryOptions,
  stressTestQueryOptions,
  type CorrelationReportDto,
  type ExclusionDto,
  type ForwardRiskDto,
  type RiskWindowInput,
  type StressResultDto,
} from "./api";
import { Figures, percent, ratio, Section, signedPercent } from "./figures";
import { AnomalyPanel } from "./AnomalyPanel";
import { ForecastRisk } from "./ForecastRisk";

function QueryNotice({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return (
    <p className="text-sm text-muted-foreground">{t(errorMessageKey(error))}</p>
  );
}

function exclusionText(t: TFunction, excluded: ExclusionDto) {
  return excluded.reason === "unpriced"
    ? t("risk.forward.excludedUnpriced", { asset: excluded.asset })
    : t("risk.forward.excludedShort", {
        asset: excluded.asset,
        count: excluded.days,
      });
}

function ForwardFigures({
  forward,
  benchmark,
}: {
  forward: ForwardRiskDto;
  benchmark: string;
}) {
  const { t } = useTranslation();
  const metrics = forward.metrics;
  return (
    <Figures
      items={[
        {
          label: t("risk.metrics.valueAtRisk"),
          value: percent(metrics.value_at_risk),
          hint: t("risk.metrics.valueAtRiskHint"),
        },
        {
          label: t("risk.metrics.expectedShortfall"),
          value: percent(metrics.conditional_value_at_risk),
        },
        {
          label: t("risk.metrics.volatility"),
          value: percent(metrics.annualized_volatility),
        },
        {
          label: t("risk.metrics.beta", { asset: benchmark }),
          value: ratio(forward.benchmark?.beta),
        },
        {
          label: t("risk.metrics.sharpe"),
          value: ratio(metrics.sharpe_ratio),
        },
        {
          label: t("risk.metrics.maxDrawdown"),
          value: signedPercent(metrics.max_drawdown),
        },
      ]}
    />
  );
}

const smallWeight = 0.0005;

function Contributions({ forward }: { forward: ForwardRiskDto }) {
  const { t } = useTranslation();
  const sorted = [...forward.assets].sort(
    (left, right) => Number(right.weight) - Number(left.weight),
  );
  const rows = sorted.filter((asset) => Number(asset.weight) >= smallWeight);
  const hidden = sorted.length - rows.length;
  return (
    <div className="masonry-grid split-contributions">
      <div className="zenith-card min-w-0 p-4">
        <TableRegion caption={t("risk.forward.contributionTitle")}>
          <thead>
            <tr>
              <th scope="col" className="text-start">
                {t("risk.forward.asset")}
              </th>
              <th scope="col" className="text-end">
                {t("risk.forward.weight")}
              </th>
              <th scope="col" className="text-end">
                {t("risk.forward.contribution")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((asset) => (
              <tr key={asset.asset}>
                <th scope="row" className="text-start font-medium">
                  {asset.asset}
                </th>
                <td className="text-end tabular-nums">
                  {percent(asset.weight)}
                </td>
                <td className="text-end tabular-nums">
                  {percent(asset.risk_contribution)}
                </td>
              </tr>
            ))}
          </tbody>
          {hidden > 0 ? (
            <tfoot>
              <tr>
                <td colSpan={3} className="text-muted-foreground">
                  {t("risk.forward.smallPositions", { count: hidden })}
                </td>
              </tr>
            </tfoot>
          ) : null}
        </TableRegion>
      </div>
      <dl className="zenith-card grid content-start gap-4 p-4 text-sm">
        {[
          {
            label: t("risk.forward.effectivePositions"),
            value: ratio(forward.effective_position_count),
          },
          {
            label: t("risk.forward.largestWeight"),
            value: percent(forward.largest_weight),
          },
          {
            label: t("risk.forward.herfindahl"),
            value: ratio(forward.herfindahl_index),
          },
          {
            label: t("risk.forward.diversification"),
            value: ratio(forward.diversification_ratio),
          },
        ].map((item) => (
          <div key={item.label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{item.label}</dt>
            <dd className="font-medium tabular-nums">{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function scenarioLabel(
  t: TFunction,
  result: StressResultDto,
  benchmark: string,
) {
  const scenario = result.scenario;
  if (scenario.kind === "benchmark_shock") {
    return t("risk.stress.benchmarkShock", {
      asset: benchmark,
      shock: signedPercent(scenario.benchmark_shock),
    });
  }
  if (scenario.kind === "benchmark_and_altcoin_shock") {
    return t("risk.stress.combinedShock", {
      asset: benchmark,
      shock: signedPercent(scenario.benchmark_shock),
      altcoin: signedPercent(scenario.altcoin_shock),
    });
  }
  return t("risk.stress.historicalReplay", {
    asset: benchmark,
    from: formatDay(scenario.first_day),
    to: formatDay(scenario.last_day),
    shock: signedPercent(scenario.benchmark_return),
  });
}

function StressTable() {
  const { t } = useTranslation();
  const stress = useQuery(stressTestQueryOptions);
  if (stress.error) {
    return <QueryNotice error={stress.error} />;
  }
  if (stress.data === undefined) {
    return <Skeleton className="h-40 w-full" />;
  }
  const report = stress.data;
  const results = [
    ...report.scenarios,
    ...(report.historical_replay === null ? [] : [report.historical_replay]),
  ];
  return (
    <div className="flex flex-col gap-2">
      <TableRegion caption={t("risk.stress.title")}>
        <thead>
          <tr>
            <th scope="col" className="text-start">
              {t("risk.stress.scenario")}
            </th>
            <th scope="col" className="text-end">
              {t("risk.stress.impact")}
            </th>
            <th scope="col" className="text-end">
              {t("risk.stress.impactRatio")}
            </th>
          </tr>
        </thead>
        <tbody>
          {results.map((result) => {
            const label = scenarioLabel(t, result, report.benchmark_asset);
            return (
              <tr key={label}>
                <th scope="row" className="text-start font-normal">
                  {label}
                </th>
                <td className="text-end tabular-nums">
                  <Amount value={result.impact_usd} kind="signedUsd" />
                </td>
                <td className="text-end tabular-nums">
                  {signedPercent(result.impact_ratio)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </TableRegion>
      {report.unpriced_assets.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("risk.stress.unpriced", {
            assets: report.unpriced_assets.join(", "),
          })}
        </p>
      ) : null}
    </div>
  );
}

function cellStyle(value: string | null) {
  if (value === null) {
    return undefined;
  }
  const strength = Math.round(Math.min(Math.abs(Number(value)), 1) * 60);
  const color = Number(value) >= 0 ? "var(--series-1)" : "var(--series-2)";
  return {
    backgroundColor: `color-mix(in oklab, ${color} ${String(strength)}%, transparent)`,
  };
}

function CorrelationHeatmap({ report }: { report: CorrelationReportDto }) {
  const { t } = useTranslation();
  if (report.assets.length < 2) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("risk.correlation.notEnough")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        {t("risk.correlation.summary", { count: report.effective_days })}
      </p>
      <TableRegion caption={t("risk.correlation.title")}>
        <thead>
          <tr>
            <td />
            {report.assets.map((asset) => (
              <th key={asset} scope="col" className="text-end">
                {asset}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.assets.map((asset, row) => (
            <tr key={asset}>
              <th scope="row" className="text-start font-medium">
                {asset}
              </th>
              {report.values[row]?.map((value, column) => (
                <td
                  key={report.assets[column]}
                  className="text-end tabular-nums"
                  style={cellStyle(value)}
                >
                  {ratio(value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </TableRegion>
    </div>
  );
}

function Correlations({ window }: { window: RiskWindowInput }) {
  const correlations = useQuery(correlationQueryOptions(window));
  if (correlations.error) {
    return <QueryNotice error={correlations.error} />;
  }
  if (correlations.data === undefined) {
    return <Skeleton className="h-64 w-full" />;
  }
  return <CorrelationHeatmap report={correlations.data} />;
}

export function ForwardRisk({ window }: { window: RiskWindowInput }) {
  const { t } = useTranslation();
  const id = useId();
  const report = useQuery(riskReportQueryOptions(window));
  const forward = report.data?.forward;
  return (
    <div className="flex flex-col gap-12">
      <Section
        id={`${id}-forecast`}
        title={t("risk.forecast.title")}
        description={t("risk.forecast.description")}
      >
        <ForecastRisk />
      </Section>
      <Section
        id={`${id}-anomalies`}
        title={t("risk.anomalies.title")}
        description={t("risk.anomalies.description")}
      >
        <AnomalyPanel />
      </Section>
      <Section
        id={`${id}-metrics`}
        title={t("risk.forward.title")}
        description={t("risk.forward.description")}
      >
        {report.error ? (
          <QueryNotice error={report.error} />
        ) : report.data === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : forward === null || forward === undefined ? (
          <p className="text-sm text-muted-foreground">
            {t("risk.forward.undefined")}
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            <ForwardFigures
              forward={forward}
              benchmark={report.data.benchmark_asset}
            />
            {forward.excluded_assets.length > 0 ? (
              <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                {forward.excluded_assets.map((excluded) => (
                  <li key={excluded.asset}>{exclusionText(t, excluded)}</li>
                ))}
              </ul>
            ) : null}
            <Contributions forward={forward} />
          </div>
        )}
      </Section>
      <Section
        card
        id={`${id}-stress`}
        title={t("risk.stress.sectionTitle")}
        description={t("risk.stress.description")}
      >
        <StressTable />
      </Section>
      <Section
        card
        id={`${id}-correlation`}
        title={t("risk.correlation.sectionTitle")}
        description={t("risk.correlation.description")}
      >
        <Correlations window={window} />
      </Section>
    </div>
  );
}
