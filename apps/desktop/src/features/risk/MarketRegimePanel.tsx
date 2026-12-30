import {
  Activity,
  Clock,
  TrendingUp,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { TableRegion } from "@/components/TableRegion";
import { formatCount, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MarketRegimeDto } from "./api";
import { proportion } from "./attribution";
import { percent, ratio } from "./figures";
import {
  buildRegimeEpisodes,
  buildRegimeWindow,
  isUsableRegimeSnapshot,
  regimeHistoryDays,
  utcTodayIso,
  type RegimeEpisode,
  type RegimeSlotState,
  type RegimeWindow,
} from "./regime";

const stateKeys = {
  calm: "risk.forecast.regime.states.calm",
  bull: "risk.forecast.regime.states.bull",
  stress: "risk.forecast.regime.states.stress",
  missing: "risk.forecast.regime.states.missing",
} as const satisfies Record<RegimeSlotState, string>;

const stateIcons: Record<Exclude<RegimeSlotState, "missing">, LucideIcon> = {
  calm: Activity,
  bull: TrendingUp,
  stress: Zap,
};

type RegimeModelKey =
  | "risk.forecast.regime.models.jump_model_k2"
  | "risk.forecast.regime.models.jump_model_k3"
  | "risk.forecast.regime.models.hmm_causal_k2"
  | "risk.forecast.regime.models.vol_threshold_k2";

const modelKeys = new Map<string, RegimeModelKey>([
  ["jump_model_k2", "risk.forecast.regime.models.jump_model_k2"],
  ["jump_model_k3", "risk.forecast.regime.models.jump_model_k3"],
  ["hmm_causal_k2", "risk.forecast.regime.models.hmm_causal_k2"],
  ["vol_threshold_k2", "risk.forecast.regime.models.vol_threshold_k2"],
]);

const lastIndex = regimeHistoryDays - 1;

function useStateLabel() {
  const { t } = useTranslation();
  return (state: RegimeSlotState) => t(stateKeys[state]);
}

function EmptyRegimeCard() {
  const { t } = useTranslation();
  const id = useId();
  return (
    <article aria-labelledby={id} className="risk-card">
      <h3 id={id} className="text-base font-medium">
        {t("risk.forecast.regime.title", { asset: "BTC" })}
      </h3>
      <p className="text-sm text-muted-foreground">
        {t("risk.forecast.regime.empty")}
      </p>
      <details className="risk-disclosure">
        <summary>{t("risk.forecast.regime.disclosureSummary")}</summary>
        <p className="pt-3 text-xs text-muted-foreground">
          {t("risk.forecast.regime.explanation")}
        </p>
      </details>
    </article>
  );
}

function EpisodeTable({ episodes }: { episodes: RegimeEpisode[] }) {
  const { t } = useTranslation();
  const stateLabel = useStateLabel();
  return (
    <TableRegion caption={t("risk.forecast.regime.episodesTitle")}>
      <colgroup>
        <col className="w-[38%]" />
        <col className="w-[22%]" />
        <col className="w-[18%]" />
        <col className="w-[22%]" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className="text-start">
            {t("risk.forecast.regime.episodePeriod")}
          </th>
          <th scope="col" className="text-start">
            {t("risk.forecast.regime.episodeState")}
          </th>
          <th scope="col" className="text-end">
            {t("risk.forecast.regime.episodeDuration")}
          </th>
          <th scope="col" className="text-end">
            {t("risk.forecast.regime.episodePeakStress")}
          </th>
        </tr>
      </thead>
      <tbody>
        {episodes.map((episode) => (
          <tr key={episode.startDay}>
            <td className="tabular-nums">
              {episode.days === 1
                ? formatDay(episode.startDay)
                : t("risk.forecast.regime.episodePeriodRange", {
                    start: formatDay(episode.startDay),
                    end: formatDay(episode.endDay),
                  })}
            </td>
            <td>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="regime-swatch"
                  data-state={episode.state}
                />
                {stateLabel(episode.state)}
              </span>
            </td>
            <td className="text-end tabular-nums">
              {t("risk.forecast.regime.episodeDays", { count: episode.days })}
            </td>
            <td className="text-end tabular-nums">
              {episode.state === "missing"
                ? "—"
                : percent(episode.peakStressProb)}
            </td>
          </tr>
        ))}
      </tbody>
    </TableRegion>
  );
}

function Readout({
  view,
  inspectedIndex,
}: {
  view: RegimeWindow;
  inspectedIndex: number | null;
}) {
  const { t } = useTranslation();
  const stateLabel = useStateLabel();
  const slot = inspectedIndex === null ? null : view.slots[inspectedIndex];
  const parts = (["calm", "bull", "stress", "missing"] as const)
    .filter((state) => view.counts[state] > 0)
    .map((state) =>
      t("risk.forecast.regime.summaryPart", {
        count: view.counts[state],
        state: stateLabel(state).toLowerCase(),
      }),
    );
  return (
    <div className="regime-readout">
      {slot === null ? (
        <span className="text-muted-foreground">
          {t("risk.forecast.regime.summaryPrefix")} {parts.join(" · ")}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <span
            aria-hidden="true"
            className="regime-swatch"
            data-state={slot.state}
          />
          {slot.snapshot === null
            ? t("risk.forecast.regime.inspectMissing", {
                date: formatDay(slot.day),
              })
            : t("risk.forecast.regime.inspectDay", {
                date: formatDay(slot.day),
                state: stateLabel(slot.state),
                prob: percent(slot.snapshot.stress_prob),
              })}
        </span>
      )}
      <span className="text-muted-foreground tabular-nums">
        {t("risk.forecast.regime.recordedOf", {
          recorded: view.counts.recorded,
          total: regimeHistoryDays,
        })}
      </span>
    </div>
  );
}

function RegimeStrip({ view }: { view: RegimeWindow }) {
  const { t } = useTranslation();
  const stateLabel = useStateLabel();
  const currentIndex = view.slots.findIndex((slot) => slot.isCurrent);
  const [focusedIndex, setFocusedIndex] = useState(
    currentIndex >= 0 ? currentIndex : lastIndex,
  );
  const [inspectedIndex, setInspectedIndex] = useState<number | null>(null);
  const [highlighted, setHighlighted] = useState<RegimeSlotState | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const legend = (["calm", "bull", "stress", "missing"] as const).filter(
    (state) =>
      state === "calm" ||
      state === "stress" ||
      (state === "bull" && view.showBull) ||
      (state === "missing" && view.counts.missing > 0),
  );

  function moveTo(index: number) {
    setFocusedIndex(index);
    setInspectedIndex(index);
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
      setInspectedIndex(null);
      return;
    }
    const target = targets[event.key];
    if (target !== undefined) {
      event.preventDefault();
      moveTo(target);
    }
  }

  function onStripBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setInspectedIndex(null);
    }
  }

  function dimmed(index: number, state: RegimeSlotState) {
    if (inspectedIndex !== null) {
      return index !== inspectedIndex;
    }
    return highlighted !== null && state !== highlighted;
  }

  const first = view.slots[0].day;
  const middle = view.slots[Math.floor(lastIndex / 2)].day;
  const last = view.slots[lastIndex].day;
  return (
    <div className="flex flex-col gap-1.5">
      <Readout view={view} inspectedIndex={inspectedIndex} />
      <div
        role="listbox"
        tabIndex={-1}
        aria-label={t("risk.forecast.regime.historyLabel")}
        aria-orientation="horizontal"
        className="regime-strip"
        onMouseLeave={() => {
          setInspectedIndex(null);
        }}
        onBlur={onStripBlur}
      >
        {view.slots.map((slot, index) => (
          <button
            key={slot.day}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="option"
            aria-selected={index === inspectedIndex}
            aria-label={
              slot.snapshot === null
                ? t("risk.forecast.regime.slotMissingLabel", {
                    date: formatDay(slot.day),
                  })
                : t("risk.forecast.regime.slotLabel", {
                    date: formatDay(slot.day),
                    state: stateLabel(slot.state),
                    prob: percent(slot.snapshot.stress_prob),
                  })
            }
            tabIndex={index === focusedIndex ? 0 : -1}
            data-state={slot.state}
            data-dimmed={dimmed(index, slot.state) ? "true" : undefined}
            className={cn(
              "regime-slot",
              slot.isCurrent && "regime-slot-current",
            )}
            onMouseEnter={() => {
              setInspectedIndex(index);
            }}
            onFocus={() => {
              setFocusedIndex(index);
              setInspectedIndex(index);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
          />
        ))}
      </div>
      <div aria-hidden="true" className="regime-axis tabular-nums">
        <span>{formatDay(first)}</span>
        <span className="regime-axis-mid">{formatDay(middle)}</span>
        <span>{formatDay(last)}</span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {legend.map((state) => (
          <li key={state}>
            <button
              type="button"
              aria-pressed={highlighted === state}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-1 hover:bg-[var(--hover-tint)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
              onMouseEnter={() => {
                setHighlighted(state);
              }}
              onMouseLeave={() => {
                setHighlighted(null);
              }}
              onFocus={() => {
                setHighlighted(state);
              }}
              onBlur={() => {
                setHighlighted(null);
              }}
              onClick={() => {
                setHighlighted((current) => (current === state ? null : state));
              }}
            >
              <span
                aria-hidden="true"
                className="regime-swatch"
                data-state={state}
              />
              {stateLabel(state)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MarketRegimePanel({
  regime,
}: {
  regime: MarketRegimeDto | null;
}) {
  const { t } = useTranslation();
  const id = useId();
  const stateLabel = useStateLabel();
  const view = useMemo(
    () => (regime === null ? null : buildRegimeWindow(regime, utcTodayIso())),
    [regime],
  );
  const episodes = useMemo(
    () => (view === null ? [] : buildRegimeEpisodes(view.slots)),
    [view],
  );
  if (
    regime === null ||
    view === null ||
    !isUsableRegimeSnapshot(regime.current)
  ) {
    return <EmptyRegimeCard />;
  }
  const current = regime.current;
  const Icon = stateIcons[current.state_label];
  const modelKey = modelKeys.get(current.method);
  return (
    <article
      aria-labelledby={id}
      className="risk-card risk-card-regime"
      data-regime={current.state_label}
    >
      <div className="regime-header">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h3 id={id} className="text-base font-medium">
              {t("risk.forecast.regime.title", { asset: current.asset })}
            </h3>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t("risk.forecast.regime.asOf", {
                date: formatDay(current.as_of_date),
              })}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="regime-badge">
              <Icon aria-hidden="true" className="size-4" />
              {stateLabel(current.state_label)}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t("risk.forecast.regime.streak", { count: view.currentStreak })}
            </span>
          </div>
        </div>
        <div className="regime-figure">
          <span className="text-xs text-muted-foreground">
            {t("risk.forecast.regime.stressProb")}
          </span>
          <span className="text-2xl font-semibold tracking-tight tabular-nums">
            {percent(current.stress_prob)}
          </span>
          <div aria-hidden="true" className="regime-gauge">
            <span
              className="regime-gauge-fill"
              style={{
                inlineSize: `${String(proportion(current.stress_prob) * 100)}%`,
              }}
            />
          </div>
        </div>
      </div>
      {view.isStale ? (
        <p className="caution-callout flex items-start gap-2 text-xs">
          <Clock
            aria-hidden="true"
            className="mt-0.5 size-3.5 flex-none"
            style={{ color: "var(--caution)" }}
          />
          <span>
            {t("risk.forecast.regime.staleNotice", {
              date: formatDay(current.as_of_date),
              count: view.ageDays,
            })}
          </span>
        </p>
      ) : null}
      <RegimeStrip view={view} />
      <p className="text-xs text-muted-foreground">
        {t("risk.forecast.regime.disclaimer")}
      </p>
      <details className="risk-disclosure">
        <summary>{t("risk.forecast.regime.disclosureSummary")}</summary>
        <div className="flex flex-col gap-4 pt-3 text-xs">
          <p className="text-muted-foreground">
            {t("risk.forecast.regime.explanation")}
          </p>
          <dl className="regime-meta-grid">
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">
                {t("risk.forecast.regime.meta.asset")}
              </dt>
              <dd>{current.asset}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">
                {t("risk.forecast.regime.meta.model")}
              </dt>
              <dd className="[overflow-wrap:anywhere]">
                {modelKey === undefined ? current.method : t(modelKey)}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">
                {t("risk.forecast.regime.meta.states")}
              </dt>
              <dd>
                {current.state_count === 3
                  ? t("risk.forecast.regime.meta.statesThree")
                  : t("risk.forecast.regime.meta.statesTwo")}
              </dd>
            </div>
            {current.jump_penalty === null ? null : (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">
                  {t("risk.forecast.regime.meta.jumpPenalty")}
                </dt>
                <dd className="tabular-nums">{ratio(current.jump_penalty)}</dd>
              </div>
            )}
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">
                {t("risk.forecast.regime.meta.transitions")}
              </dt>
              <dd className="tabular-nums">{formatCount(view.transitions)}</dd>
            </div>
          </dl>
          <EpisodeTable episodes={episodes} />
        </div>
      </details>
    </article>
  );
}
