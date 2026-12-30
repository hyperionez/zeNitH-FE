import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";
import { TableRegion } from "@/components/TableRegion";
import { formatDateTime, formatDay, formatList } from "@/lib/format";
import {
  forecastRiskAttributionQueryOptions,
  forecastRiskQueryOptions,
  marketRegimeQueryOptions,
  type AssetForecastDto,
  type AssetTrackRecordDto,
  type ForecastAnchorDto,
  type ForecastRiskDto,
  type LevelForecastDto,
} from "./api";
import { finiteText, Figures, magnitude, ratio, share } from "./figures";
import { MarketRegimePanel } from "./MarketRegimePanel";
import { RiskAttributionPanel } from "./RiskAttributionPanel";

type ModelKey =
  | "risk.forecast.models.chronos3_tiny_zs"
  | "risk.forecast.models.ewma"
  | "risk.forecast.models.ewma_short_history"
  | "risk.forecast.models.garch11_t"
  | "risk.forecast.models.har_rv"
  | "risk.forecast.models.lightgbm_har";

const modelKeys = new Map<string, ModelKey>([
  ["chronos3_tiny_zs", "risk.forecast.models.chronos3_tiny_zs"],
  ["ewma", "risk.forecast.models.ewma"],
  ["ewma_short_history", "risk.forecast.models.ewma_short_history"],
  ["garch11_t", "risk.forecast.models.garch11_t"],
  ["har_rv", "risk.forecast.models.har_rv"],
  ["lightgbm_har", "risk.forecast.models.lightgbm_har"],
]);
const varLevels = [95, 99] as const;

function modelLabel(t: TFunction, model: string) {
  return t(modelKeys.get(model) ?? "risk.forecast.models.other");
}

function level(levels: LevelForecastDto[], target: number) {
  return levels.find((entry) => entry.level === target);
}

function AnchorState({ anchor }: { anchor: ForecastAnchorDto }) {
  const { t } = useTranslation();
  const anchored =
    (anchor.state === "before_end" || anchor.state === "after_end") &&
    typeof anchor.block_time === "string" &&
    !Number.isNaN(new Date(anchor.block_time).getTime());
  if (!anchored) {
    return (
      <span className="text-muted-foreground">
        {t("risk.forecast.anchor.pending")}
      </span>
    );
  }
  const time = formatDateTime(anchor.block_time);
  return anchor.state === "before_end" ? (
    <span>{t("risk.forecast.anchor.beforeEnd", { time })}</span>
  ) : (
    <span className="text-muted-foreground">
      {t("risk.forecast.anchor.afterEnd", { time })}
    </span>
  );
}

function PortfolioFigures({ report }: { report: ForecastRiskDto }) {
  const { t } = useTranslation();
  const portfolio = report.portfolio;
  if (portfolio === null) {
    return (
      <p className="text-sm text-muted-foreground">
        {report.portfolio_unavailable === "empty_portfolio"
          ? t("risk.forecast.portfolioEmpty")
          : t("risk.forecast.portfolioUnavailable")}
      </p>
    );
  }
  const items = [
    {
      label: t("risk.forecast.volatilityToday"),
      value: magnitude(portfolio.volatility_1d),
    },
    ...varLevels.flatMap((target) => {
      const entry = level(portfolio.levels, target);
      return [
        {
          label: t("risk.forecast.valueAtRisk", { level: target }),
          value: magnitude(entry?.value_at_risk),
        },
        {
          label: t("risk.forecast.expectedShortfall", { level: target }),
          value: magnitude(entry?.expected_shortfall),
        },
      ];
    }),
    {
      label: t("risk.forecast.coveredWeight"),
      value: share(portfolio.covered_weight),
    },
  ];
  return (
    <div className="flex flex-col gap-3">
      <Figures items={items} />
      {portfolio.uncovered_assets.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("risk.forecast.uncovered", {
            assets: formatList(portfolio.uncovered_assets),
          })}
        </p>
      ) : null}
    </div>
  );
}

function AssetTable({ assets }: { assets: AssetForecastDto[] }) {
  const { t } = useTranslation();
  return (
    <TableRegion caption={t("risk.forecast.assetsTitle")}>
      <thead>
        <tr>
          <th scope="col" className="text-start">
            {t("risk.forecast.asset")}
          </th>
          <th scope="col" className="text-start">
            {t("risk.forecast.model")}
          </th>
          <th scope="col" className="text-end">
            {t("risk.forecast.volatility1d")}
          </th>
          <th scope="col" className="text-end">
            {t("risk.forecast.volatility7d")}
          </th>
          {varLevels.map((target) => (
            <th key={target} scope="col" className="text-end">
              {t("risk.forecast.valueAtRisk", { level: target })}
            </th>
          ))}
          <th scope="col" className="text-end">
            {t("risk.forecast.expectedShortfall", { level: 99 })}
          </th>
          <th scope="col" className="text-start">
            {t("risk.forecast.anchorColumn")}
          </th>
        </tr>
      </thead>
      <tbody>
        {assets.map((forecast) => (
          <tr key={forecast.asset}>
            <th scope="row" className="text-start font-medium">
              {forecast.asset}
            </th>
            <td className="whitespace-nowrap">
              {modelLabel(t, forecast.model)}
            </td>
            <td className="text-end tabular-nums">
              {magnitude(forecast.volatility_1d)}
            </td>
            <td className="text-end tabular-nums">
              {magnitude(forecast.volatility_7d)}
            </td>
            {varLevels.map((target) => (
              <td key={target} className="text-end tabular-nums">
                {magnitude(level(forecast.levels, target)?.value_at_risk)}
              </td>
            ))}
            <td className="text-end tabular-nums">
              {magnitude(level(forecast.levels, 99)?.expected_shortfall)}
            </td>
            <td className="whitespace-nowrap">
              <AnchorState anchor={forecast.anchor} />
            </td>
          </tr>
        ))}
      </tbody>
    </TableRegion>
  );
}

function coverageText(
  t: TFunction,
  record: AssetTrackRecordDto,
  target: number,
) {
  const coverage = record.coverage.find((entry) => entry.level === target);
  return coverage === undefined
    ? "—"
    : t("risk.forecast.breaches", {
        violations: coverage.violations,
        observations: coverage.observations,
      });
}

function pValue(
  record: AssetTrackRecordDto,
  target: number,
  christoffersen: boolean,
) {
  const coverage = record.coverage.find((entry) => entry.level === target);
  return ratio(
    christoffersen
      ? coverage?.christoffersen_p_value
      : coverage?.kupiec_p_value,
  );
}

function fz0Text(t: TFunction, record: AssetTrackRecordDto, target: number) {
  const coverage = record.coverage.find((entry) => entry.level === target);
  if (
    coverage === undefined ||
    finiteText(coverage.mean_fz0) === null ||
    coverage.fz0_observations === 0
  ) {
    return "—";
  }
  return t("risk.forecast.fz0Value", {
    score: ratio(coverage.mean_fz0),
    count: coverage.fz0_observations,
  });
}

function TrackRecord({ records }: { records: AssetTrackRecordDto[] }) {
  const { t } = useTranslation();
  if (records.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("risk.forecast.trackEmpty")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <TableRegion caption={t("risk.forecast.trackTitle")}>
        <thead>
          <tr>
            <th scope="col" className="text-start">
              {t("risk.forecast.asset")}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.verifiedDays")}
            </th>
            {varLevels.map((target) => (
              <th key={target} scope="col" className="text-end">
                {t("risk.forecast.breachColumn", { level: target })}
              </th>
            ))}
            <th scope="col" className="text-end">
              {t("risk.forecast.kupiec", { level: 95 })}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.christoffersen", { level: 95 })}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.fz0", { level: 95 })}
            </th>
            <th scope="col" className="text-start">
              {t("risk.forecast.lastDay")}
            </th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => {
            const last = record.days.at(-1);
            return (
              <tr key={record.asset}>
                <th scope="row" className="text-start font-medium">
                  {record.asset}
                </th>
                <td className="text-end tabular-nums">
                  {t("risk.forecast.verifiedOf", {
                    verified: record.verified_days,
                    total: record.days.length,
                  })}
                </td>
                {varLevels.map((target) => (
                  <td key={target} className="text-end tabular-nums">
                    {coverageText(t, record, target)}
                  </td>
                ))}
                <td className="text-end tabular-nums">
                  {pValue(record, 95, false)}
                </td>
                <td className="text-end tabular-nums">
                  {pValue(record, 95, true)}
                </td>
                <td className="text-end tabular-nums whitespace-nowrap">
                  {fz0Text(t, record, 95)}
                </td>
                <td className="whitespace-nowrap">
                  {last === undefined
                    ? "—"
                    : t("risk.forecast.lastDayValue", {
                        day: formatDay(last.day),
                        forecast: magnitude(last.forecast_volatility),
                        realized: magnitude(last.realized_volatility),
                      })}
                </td>
              </tr>
            );
          })}
        </tbody>
      </TableRegion>
      <p className="text-xs text-muted-foreground">
        {t("risk.forecast.trackNote")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("risk.forecast.fz0Note")}
      </p>
    </div>
  );
}

function ForecastSkeleton() {
  const { t } = useTranslation();
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">{t("risk.forecast.loading")}</span>
      <Skeleton className="h-44 w-full" />
      <Skeleton className="h-5 w-80 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function PortfolioOverview({ report }: { report: ForecastRiskDto }) {
  const attribution = useQuery(forecastRiskAttributionQueryOptions);
  const portfolio = report.portfolio;
  const detail = attribution.data?.portfolio ?? null;
  if (portfolio === null || detail === null) {
    return <PortfolioFigures report={report} />;
  }
  return <RiskAttributionPanel forecast={portfolio} attribution={detail} />;
}

export function ForecastRisk() {
  const { t } = useTranslation();
  const query = useQuery(forecastRiskQueryOptions);
  const regime = useQuery(marketRegimeQueryOptions);
  if (query.error) {
    return (
      <p className="text-sm text-muted-foreground">
        {t(errorMessageKey(query.error))}
      </p>
    );
  }
  if (query.data === undefined) {
    return <ForecastSkeleton />;
  }
  const report = query.data;
  const regimeData = regime.isSuccess ? regime.data : undefined;
  if (report.forecast_count === 0) {
    const noForecasts = (
      <p className="text-sm text-muted-foreground">
        {t("risk.forecast.noForecasts")}
      </p>
    );
    if (regimeData === undefined || regimeData === null) {
      return noForecasts;
    }
    return (
      <div className="forecast-risk-scope flex flex-col gap-6">
        <MarketRegimePanel regime={regimeData} />
        {noForecasts}
      </div>
    );
  }
  return (
    <div className="forecast-risk-scope flex flex-col gap-8">
      {regimeData === undefined ? null : (
        <MarketRegimePanel regime={regimeData} />
      )}
      <PortfolioOverview report={report} />
      {report.assets.length > 0 ? (
        <AssetTable assets={report.assets} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("risk.forecast.noneToday")}
        </p>
      )}
      {report.missing_assets.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("risk.forecast.missing", {
            assets: formatList(report.missing_assets),
          })}
        </p>
      ) : null}
      <TrackRecord records={report.track_record} />
    </div>
  );
}
