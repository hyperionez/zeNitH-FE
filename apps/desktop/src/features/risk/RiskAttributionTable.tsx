import { Link } from "@tanstack/react-router";
import { useId, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { TableRegion } from "@/components/TableRegion";
import type {
  AssetRiskAttributionDto,
  PortfolioForecastDto,
  PortfolioRiskAttributionDto,
} from "./api";
import { percent, ratio, signedPercent } from "./figures";
import { fraction, smallTailLimit, tailCount } from "./attribution";

type EsLevel = 95 | 99;

const smallPositionLimit = 0.0005;

function value(text: string | null | undefined) {
  const number = Number(text);
  return text === null || text === undefined || !Number.isFinite(number)
    ? null
    : number;
}

function componentEs(row: AssetRiskAttributionDto, level: EsLevel) {
  return level === 95
    ? { amount: row.component_es_95, share: row.es_95_share }
    : { amount: row.component_es_99, share: row.es_99_share };
}

function isSmall(row: AssetRiskAttributionDto) {
  return (
    (value(row.weight) ?? 0) < smallPositionLimit &&
    Math.abs(value(row.vol_share) ?? 0) < smallPositionLimit
  );
}

function scale(width: number): CSSProperties {
  return { inlineSize: `${String(Math.min(width, 1) * 100)}%` };
}

function EsCell({
  row,
  level,
  maxShare,
}: {
  row: AssetRiskAttributionDto;
  level: EsLevel;
  maxShare: number;
}) {
  const { t } = useTranslation();
  const { amount, share } = componentEs(row, level);
  const numeric = value(amount);
  if (numeric === null) {
    return (
      <td className="text-end">
        <span>—</span>
        <span className="block text-[11px] text-muted-foreground">
          {t("risk.forecast.attribution.outsideTailScope")}
        </span>
      </td>
    );
  }
  const width = maxShare > 0 ? fraction(share) / maxShare : 0;
  const hedge = numeric < 0;
  return (
    <td className="text-end tabular-nums">
      <span className={hedge ? "text-gain" : undefined}>
        {hedge ? signedPercent(amount) : percent(amount)}
      </span>{" "}
      <span className="text-xs text-muted-foreground">({percent(share)})</span>
      {hedge ? (
        <span className="ms-1 text-xs text-gain">
          {t("risk.forecast.attribution.hedge")}
        </span>
      ) : null}
      <span aria-hidden="true" className="risk-bipolar">
        <span>
          {hedge ? (
            <span className="risk-bipolar-hedge block" style={scale(width)} />
          ) : null}
        </span>
        <span>
          {hedge ? null : (
            <span className="risk-bipolar-loss block" style={scale(width)} />
          )}
        </span>
      </span>
    </td>
  );
}

export function RiskAttributionTable({
  forecast,
  attribution,
}: {
  forecast: PortfolioForecastDto;
  attribution: PortfolioRiskAttributionDto;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const [level, setLevel] = useState<EsLevel>(95);
  const rows = [...attribution.asset_attributions].sort(
    (left, right) =>
      (value(right.vol_share) ?? 0) - (value(left.vol_share) ?? 0) ||
      (value(right.weight) ?? 0) - (value(left.weight) ?? 0),
  );
  const shown = rows.filter((row) => !isSmall(row));
  const hidden = rows.length - shown.length;
  const maxVolShare = Math.max(
    0,
    ...shown.map((row) => fraction(row.vol_share)),
  );
  const maxEsShare = Math.max(
    0,
    ...shown.map((row) => fraction(componentEs(row, level).share)),
  );
  const extreme = tailCount(attribution.tail_counts, 99);
  const smallExtreme =
    extreme !== undefined && extreme.tail_count < smallTailLimit;
  const no99 = rows.every((row) => row.component_es_99 === null);
  const portfolioEs = forecast.levels.find(
    (entry) => entry.level === level,
  )?.expected_shortfall;
  return (
    <div className="flex flex-col gap-3">
      <div className="risk-table-header">
        <div className="flex flex-col gap-0.5">
          <h3 id={headingId} className="text-base font-medium">
            {t("risk.forecast.attribution.title")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("risk.forecast.attribution.description")}
          </p>
        </div>
        <div
          role="group"
          aria-label={t("risk.forecast.attribution.esToggleLabel")}
          className="risk-toggle"
          style={
            { "--risk-toggle-index": level === 95 ? 0 : 1 } as CSSProperties
          }
        >
          {([95, 99] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={level === option}
              disabled={option === 99 && no99}
              title={
                option === 99 && no99
                  ? t("risk.forecast.attribution.noEs99")
                  : undefined
              }
              onClick={() => {
                setLevel(option);
              }}
            >
              {t("risk.forecast.attribution.esOption", { level: option })}
              {option === 99 && smallExtreme ? (
                <>
                  <span
                    aria-hidden="true"
                    className="risk-dot ms-1.5 align-middle"
                    style={{ "--risk-dot": "var(--caution)" } as CSSProperties}
                  />
                  <span className="sr-only">
                    {t("risk.forecast.attribution.smallSample")}
                  </span>
                </>
              ) : null}
            </button>
          ))}
        </div>
      </div>
      {level === 99 && smallExtreme ? (
        <p className="caution-callout text-sm">
          {t("risk.forecast.scopes.smallTailWarning", {
            level: 99,
            tail: extreme.tail_count,
            sample: extreme.sample_count,
          })}
        </p>
      ) : null}
      <TableRegion
        caption={t("risk.forecast.attribution.title")}
        className="risk-attribution-table [&_caption]:sr-only"
      >
        <colgroup>
          <col className="w-[18%]" />
          <col className="w-[11%]" />
          <col className="w-[12%]" />
          <col className="w-[23%]" />
          <col className="w-[25%]" />
          <col className="w-[11%]" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="text-start">
              {t("risk.forecast.asset")}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.attribution.weight")}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.attribution.mctr")}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.attribution.volContribution")}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.attribution.componentEs", { level })}
            </th>
            <th scope="col" className="text-end">
              {t("risk.forecast.attribution.btcBeta")}
            </th>
          </tr>
        </thead>
        <tbody className="risk-stagger">
          {shown.map((row) => (
            <tr key={row.asset}>
              <th scope="row" className="text-start font-medium">
                <Link
                  to="/assets/$symbol"
                  params={{ symbol: row.asset }}
                  className="[overflow-wrap:anywhere] underline-offset-4 hover:underline focus-visible:underline"
                >
                  {row.asset}
                </Link>
                {row.tier === "short_history" ? (
                  <span className="block text-[11px] font-normal text-muted-foreground">
                    {t("risk.forecast.attribution.tierShort")}
                  </span>
                ) : null}
              </th>
              <td className="text-end tabular-nums">{percent(row.weight)}</td>
              <td className="text-end tabular-nums">{percent(row.mctr)}</td>
              <td className="text-end tabular-nums">
                {percent(row.vol_share)}
                <span aria-hidden="true" className="risk-inline-bar">
                  <span
                    className="risk-inline-fill"
                    style={scale(
                      maxVolShare > 0
                        ? fraction(row.vol_share) / maxVolShare
                        : 0,
                    )}
                  />
                </span>
              </td>
              <EsCell
                key={`${row.asset}-${String(level)}`}
                row={row}
                level={level}
                maxShare={maxEsShare}
              />
              <td className="text-end tabular-nums">{ratio(row.btc_beta)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-border font-medium">
          <tr>
            <th scope="row" className="text-start">
              {t("risk.forecast.attribution.totalRow")}
            </th>
            <td className="text-end tabular-nums">
              {percent(attribution.volatility_covered_weight)}
            </td>
            <td className="text-end">—</td>
            <td className="text-end tabular-nums">
              {percent("1")}{" "}
              <span className="text-xs font-normal text-muted-foreground">
                ({percent(forecast.volatility_1d)})
              </span>
            </td>
            <td className="text-end tabular-nums">{percent(portfolioEs)}</td>
            <td className="text-end tabular-nums">
              {ratio(attribution.btc_factor?.portfolio_beta)}
            </td>
          </tr>
          {hidden > 0 ? (
            <tr>
              <td
                colSpan={6}
                className="text-xs font-normal text-muted-foreground"
              >
                {t("risk.forecast.attribution.smallPositions", {
                  count: hidden,
                })}
              </td>
            </tr>
          ) : null}
        </tfoot>
      </TableRegion>
    </div>
  );
}
