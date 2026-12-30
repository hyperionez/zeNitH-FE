import { Info, TriangleAlert } from "lucide-react";
import { useId, useState, type CSSProperties } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { formatDay, formatList } from "@/lib/format";
import type {
  BtcFactorDto,
  EffectiveBetsDto,
  PortfolioForecastDto,
  PortfolioRiskAttributionDto,
} from "./api";
import {
  finiteNumber,
  proportion,
  smallTailLimit,
  tailCount,
} from "./attribution";
import { percent, ratio } from "./figures";
import { RiskAttributionTable } from "./RiskAttributionTable";

type CovarianceModelKey =
  | "risk.forecast.covariance.models.dcc_garch_lw_cc"
  | "risk.forecast.covariance.models.lw_cc"
  | "risk.forecast.covariance.models.sample_90d";

const covarianceModelKeys = new Map<string, CovarianceModelKey>([
  ["dcc_garch_lw_cc", "risk.forecast.covariance.models.dcc_garch_lw_cc"],
  ["lw_cc", "risk.forecast.covariance.models.lw_cc"],
  ["sample_90d", "risk.forecast.covariance.models.sample_90d"],
]);

const factorColors = [
  "var(--series-1)",
  "var(--series-7)",
  "var(--series-3)",
  "var(--series-2)",
  "var(--series-4)",
];
const maxFactors = 5;
function covarianceModelLabel(t: TFunction, model: string | null) {
  if (model === null) {
    return "—";
  }
  const key = covarianceModelKeys.get(model);
  return key === undefined ? model : t(key);
}

function fhsModeLabel(
  t: TFunction,
  mode: PortfolioRiskAttributionDto["fhs_mode"],
) {
  return mode === "cholesky_recolored"
    ? t("risk.forecast.covariance.fhsModes.cholesky_recolored")
    : t("risk.forecast.covariance.fhsModes.direct");
}

function segmentStyle(width: number, color: string): CSSProperties {
  return {
    inlineSize: `${String(width * 100)}%`,
    "--risk-segment": color,
  } as CSSProperties;
}

function CovarianceMetaStrip({
  attribution,
}: {
  attribution: PortfolioRiskAttributionDto;
}) {
  const { t } = useTranslation();
  const fhsMode = fhsModeLabel(t, attribution.fhs_mode);
  if (attribution.correlation_source === "sample_fallback_90d") {
    return (
      <p className="caution-callout flex items-start gap-2 text-sm">
        <Info aria-hidden="true" className="mt-0.5 size-4 flex-none" />
        <span>{t("risk.forecast.covariance.fallbackNotice", { fhsMode })}</span>
      </p>
    );
  }
  const date =
    attribution.correlation_as_of_date === null
      ? "—"
      : formatDay(attribution.correlation_as_of_date);
  return (
    <p className="risk-meta-strip">
      <span aria-hidden="true" className="risk-dot" />
      <span>
        {t("risk.forecast.covariance.summary", {
          model: covarianceModelLabel(t, attribution.correlation_model),
          fhsMode,
          date,
        })}
      </span>
      {attribution.correlation_fallback_reason === null ? null : (
        <span>
          {t("risk.forecast.covariance.autoFallback", {
            model: covarianceModelLabel(t, attribution.correlation_model),
          })}
        </span>
      )}
    </p>
  );
}

function CoverageStrip({
  segments,
}: {
  segments: { width: number; color: string }[];
}) {
  return (
    <div aria-hidden="true" className="risk-bar">
      {segments
        .filter((segment) => segment.width > 0)
        .map((segment, index) => (
          <span
            key={index}
            className="risk-bar-segment"
            style={segmentStyle(segment.width, segment.color)}
          />
        ))}
    </div>
  );
}

function ScopeHeader({
  id,
  title,
  badge,
  dot,
}: {
  id: string;
  title: string;
  badge: string;
  dot: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id={id} className="text-base font-medium">
        {title}
      </h3>
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        <span
          aria-hidden="true"
          className="risk-dot"
          style={{ "--risk-dot": dot } as CSSProperties}
        />
        {badge}
      </span>
    </div>
  );
}

function VolatilityCard({
  forecast,
  attribution,
}: {
  forecast: PortfolioForecastDto;
  attribution: PortfolioRiskAttributionDto;
}) {
  const { t } = useTranslation();
  const id = useId();
  const covered = proportion(attribution.volatility_covered_weight);
  const core = Math.min(
    proportion(attribution.volatility_core_weight),
    covered,
  );
  return (
    <article aria-labelledby={id} className="risk-card risk-card-volatility">
      <ScopeHeader
        id={id}
        title={t("risk.forecast.scopes.volTitle")}
        badge={t("risk.forecast.scopes.volBadge", {
          weight: percent(attribution.volatility_covered_weight),
        })}
        dot="var(--link)"
      />
      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">
          {t("risk.forecast.volatilityToday")}
        </span>
        <span className="text-3xl font-semibold tracking-tight tabular-nums">
          {percent(forecast.volatility_1d)}
        </span>
      </div>
      <CoverageStrip
        segments={[
          { width: core, color: "var(--link)" },
          {
            width: covered - core,
            color: "color-mix(in oklab, var(--link) 55%, var(--series-7))",
          },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        {t("risk.forecast.scopes.volNote")}
      </p>
    </article>
  );
}

function TailCard({
  forecast,
  attribution,
}: {
  forecast: PortfolioForecastDto;
  attribution: PortfolioRiskAttributionDto;
}) {
  const { t } = useTranslation();
  const id = useId();
  const levels = [95, 99].map((target) => ({
    target,
    entry: forecast.levels.find((level) => level.level === target),
  }));
  const available = levels.some(
    ({ entry }) => entry !== undefined && entry.value_at_risk !== null,
  );
  const extreme = tailCount(attribution.tail_counts, 99);
  return (
    <article aria-labelledby={id} className="risk-card risk-card-tail">
      <ScopeHeader
        id={id}
        title={t("risk.forecast.scopes.tailTitle")}
        badge={t("risk.forecast.scopes.tailBadge", {
          weight: percent(attribution.tail_covered_weight),
        })}
        dot="var(--series-2)"
      />
      {available ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
          {levels.flatMap(({ target, entry }) =>
            [
              {
                key: `var-${String(target)}`,
                label: t("risk.forecast.valueAtRisk", { level: target }),
                value: percent(entry?.value_at_risk),
              },
              {
                key: `es-${String(target)}`,
                label: t("risk.forecast.expectedShortfall", { level: target }),
                value: percent(entry?.expected_shortfall),
              },
            ].map((item) => (
              <div key={item.key} className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                <dd
                  className={
                    target === 95
                      ? "text-2xl font-semibold tabular-nums"
                      : "text-lg font-medium tabular-nums text-foreground/90"
                  }
                >
                  {item.value}
                </dd>
              </div>
            )),
          )}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("risk.forecast.scopes.tailUnavailable")}
        </p>
      )}
      {available &&
      extreme !== undefined &&
      extreme.tail_count < smallTailLimit ? (
        <p className="flex items-start gap-1.5 text-xs">
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-3.5 flex-none"
            style={{ color: "var(--caution)" }}
          />
          <span>
            {t("risk.forecast.scopes.smallTailWarning", {
              level: 99,
              tail: extreme.tail_count,
              sample: extreme.sample_count,
            })}
          </span>
        </p>
      ) : null}
      <CoverageStrip
        segments={[
          {
            width: proportion(attribution.tail_covered_weight),
            color: "var(--series-2)",
          },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        {t("risk.forecast.scopes.tailNote")}
      </p>
    </article>
  );
}

function enbInterpretation(t: TFunction, efficiency: number) {
  if (efficiency < 0.35) {
    return t("risk.forecast.enb.concentrated");
  }
  return efficiency <= 0.65
    ? t("risk.forecast.enb.moderate")
    : t("risk.forecast.enb.diversified");
}

function EnbCard({ bets }: { bets: EffectiveBetsDto | null }) {
  const { t } = useTranslation();
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const shares = (bets?.factor_shares ?? []).map((share) => proportion(share));
  const factors = shares.slice(0, maxFactors).map((share, index) => ({
    label: t("risk.forecast.enb.factorLabel", { index: index + 1 }),
    share,
    color: factorColors[index] ?? "var(--series-other)",
  }));
  const rest = shares.slice(maxFactors).reduce((sum, share) => sum + share, 0);
  if (rest > 0) {
    factors.push({
      label: t("risk.forecast.enb.otherFactors"),
      share: rest,
      color: "var(--series-other)",
    });
  }
  const efficiency = finiteNumber(bets?.efficiency_ratio);
  return (
    <article aria-labelledby={id} className="risk-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={id} className="text-base font-medium">
          {t("risk.forecast.enb.title")}
        </h3>
        <span className="text-xs text-muted-foreground">
          {t("risk.forecast.enb.scopeLabel")}
        </span>
      </div>
      {bets === null ? (
        <p className="text-sm text-muted-foreground">
          {t("risk.forecast.enb.empty")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-2xl font-semibold tabular-nums">
                {ratio(bets.effective_bets)}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  {t("risk.forecast.enb.unit")}
                </span>
              </span>
              <span className="text-xs text-muted-foreground">
                {t("risk.forecast.enb.ofAssets", {
                  count: bets.risky_asset_count,
                })}
              </span>
            </div>
            <div className="flex flex-col items-end gap-0.5">
              <span className="text-lg font-medium tabular-nums">
                {percent(bets.efficiency_ratio)}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("risk.forecast.enb.efficiency")}
              </span>
            </div>
          </div>
          {factors.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div
                aria-hidden="true"
                className="risk-bar"
                style={{ "--risk-bar-height": "10px" } as CSSProperties}
              >
                {factors.map((factor, index) => (
                  <span
                    key={factor.label}
                    className="risk-bar-segment"
                    data-active={active === index ? "true" : undefined}
                    data-dimmed={
                      active !== null && active !== index ? "true" : undefined
                    }
                    style={segmentStyle(factor.share, factor.color)}
                  />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {factors.map((factor, index) => (
                  <li key={factor.label}>
                    <button
                      type="button"
                      className="risk-legend-item tabular-nums"
                      onMouseEnter={() => {
                        setActive(index);
                      }}
                      onMouseLeave={() => {
                        setActive(null);
                      }}
                      onFocus={() => {
                        setActive(index);
                      }}
                      onBlur={() => {
                        setActive(null);
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="risk-swatch"
                        style={
                          { "--risk-segment": factor.color } as CSSProperties
                        }
                      />
                      {factor.label} · {percent(String(factor.share))}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {bets.risky_asset_count === 1
              ? t("risk.forecast.enb.singleAsset")
              : efficiency !== null
                ? enbInterpretation(t, efficiency)
                : null}
          </p>
        </>
      )}
    </article>
  );
}

function BtcFactorCard({ factor }: { factor: BtcFactorDto | null }) {
  const { t } = useTranslation();
  const id = useId();
  const explained = proportion(factor?.r_squared);
  return (
    <article aria-labelledby={id} className="risk-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={id} className="text-base font-medium">
          {t("risk.forecast.btcFactor.title")}
        </h3>
        <span className="text-xs text-muted-foreground">
          {t("risk.forecast.btcFactor.scopeLabel")}
        </span>
      </div>
      {factor === null ? (
        <p className="text-sm text-muted-foreground">
          {t("risk.forecast.btcFactor.empty")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-muted-foreground">
                {t("risk.forecast.btcFactor.beta")}
              </span>
              <span className="text-2xl font-semibold tabular-nums">
                {ratio(factor.portfolio_beta)}
              </span>
            </div>
            <div className="flex flex-col items-end gap-0.5">
              <span className="text-lg font-medium tabular-nums">
                {percent(factor.r_squared)}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("risk.forecast.btcFactor.rSquared")}
              </span>
            </div>
          </div>
          <div
            aria-hidden="true"
            className="risk-bar"
            style={{ "--risk-bar-height": "10px" } as CSSProperties}
          >
            <span
              className="risk-bar-segment"
              style={segmentStyle(explained, "var(--series-1)")}
            />
            <span
              className="risk-bar-segment"
              style={segmentStyle(1 - explained, "var(--series-3)")}
            />
          </div>
          <dl className="grid grid-cols-2 gap-4 text-xs">
            <div className="flex flex-col gap-0.5">
              <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="risk-swatch"
                  style={
                    { "--risk-segment": "var(--series-1)" } as CSSProperties
                  }
                />
                {t("risk.forecast.btcFactor.systematic")}
              </dt>
              <dd className="text-sm font-medium tabular-nums">
                {percent(factor.systematic_volatility)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="risk-swatch"
                  style={
                    { "--risk-segment": "var(--series-3)" } as CSSProperties
                  }
                />
                {t("risk.forecast.btcFactor.idiosyncratic")}
              </dt>
              <dd className="text-sm font-medium tabular-nums">
                {percent(factor.idiosyncratic_volatility)}
              </dd>
            </div>
          </dl>
        </>
      )}
    </article>
  );
}

function UncoveredScopeDisclosure({
  attribution,
}: {
  attribution: PortfolioRiskAttributionDto;
}) {
  const { t } = useTranslation();
  const volOnly = attribution.vol_only_short_history_assets;
  const none = attribution.uncovered_volatility_assets;
  if (volOnly.length === 0 && none.length === 0) {
    return null;
  }
  return (
    <details className="risk-disclosure">
      <summary>
        {t("risk.forecast.uncoveredDisclosure.summary", {
          count: volOnly.length + none.length,
        })}
      </summary>
      <div className="flex flex-col gap-3 pt-3 text-sm">
        {volOnly.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="text-muted-foreground">
              {t("risk.forecast.uncoveredDisclosure.volOnlyHeading")}
            </p>
            <p className="[overflow-wrap:anywhere]">{formatList(volOnly)}</p>
          </div>
        ) : null}
        {none.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="text-muted-foreground">
              {t("risk.forecast.uncoveredDisclosure.noneHeading")}
            </p>
            <p className="[overflow-wrap:anywhere]">{formatList(none)}</p>
          </div>
        ) : null}
      </div>
    </details>
  );
}

export function RiskAttributionPanel({
  forecast,
  attribution,
}: {
  forecast: PortfolioForecastDto;
  attribution: PortfolioRiskAttributionDto;
}) {
  return (
    <div className="flex flex-col gap-4">
      <CovarianceMetaStrip attribution={attribution} />
      <div className="risk-pair-grid risk-stagger">
        <VolatilityCard forecast={forecast} attribution={attribution} />
        <TailCard forecast={forecast} attribution={attribution} />
      </div>
      <div className="risk-structure-grid risk-stagger">
        <EnbCard bets={attribution.effective_bets} />
        <BtcFactorCard factor={attribution.btc_factor} />
      </div>
      <RiskAttributionTable forecast={forecast} attribution={attribution} />
      <UncoveredScopeDisclosure attribution={attribution} />
    </div>
  );
}
