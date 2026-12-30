import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatPercent, formatPrice } from "@/lib/format";
import { priceCoverageQueryOptions } from "./api";
import { CoinIdDialog } from "./CoinIdDialog";
import { InsightCard } from "./InsightCard";
import type { AssetCoverageDto, MarketRefreshDto } from "./types";

export interface FixRequest {
  asset: string;
  sequence: number;
}

function StatusText({ coverage }: { coverage: AssetCoverageDto }) {
  const { t } = useTranslation();
  if (coverage.status === "gaps") {
    return <>{t("summary.quality.gaps", { count: coverage.missing_days })}</>;
  }
  if (coverage.status === "ok") {
    return null;
  }
  return <>{t(`summary.quality.${coverage.status}`)}</>;
}

function ProblemRow({
  coverage,
  report,
  onFixed,
}: {
  coverage: AssetCoverageDto;
  report?: MarketRefreshDto;
  onFixed: () => void;
}) {
  const { t } = useTranslation();
  const outcome = report?.prices.find(
    (entry) => entry.asset === coverage.asset,
  )?.outcome;
  const candidates =
    outcome?.status === "needs_coin_id" ? outcome.candidates : [];
  return (
    <li
      data-asset={coverage.asset}
      className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3"
    >
      <div className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
        <span className="font-medium">
          {coverage.asset}
          {coverage.status === "ok" ? null : (
            <span className="font-normal text-loss">
              {" · "}
              <StatusText coverage={coverage} />
            </span>
          )}
        </span>
        {coverage.status === "ok" ? (
          <span className="text-muted-foreground">
            {t("summary.performance.storedComplete")}
          </span>
        ) : null}
        <span className="text-muted-foreground">
          {t("summary.quality.source")}:{" "}
          {t(`summary.quality.${coverage.source}`)}
          {" · "}
          {t("summary.quality.token")}:{" "}
          {coverage.coin_id === null ? (
            t("summary.quality.noCoinId")
          ) : (
            <span>{coverage.coin_id}</span>
          )}
        </span>
        {coverage.stored_close !== null &&
        coverage.stored_close_hour !== null ? (
          <span className="text-muted-foreground">
            {t("summary.quality.lastClose", {
              price: formatPrice(coverage.stored_close),
              time: formatDateTime(coverage.stored_close_hour),
            })}
          </span>
        ) : null}
      </div>
      <CoinIdDialog
        asset={coverage.asset}
        candidates={candidates}
        onSaved={onFixed}
        label={t("summary.quality.fix")}
      />
    </li>
  );
}

function UntrackedRow({
  asset,
  onFixed,
}: {
  asset: string;
  onFixed: () => void;
}) {
  const { t } = useTranslation();
  return (
    <li
      data-asset={asset}
      className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3"
    >
      <div className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
        <span className="font-medium">{asset}</span>
        <span className="text-muted-foreground">
          {t("summary.performance.untracked")}
        </span>
      </div>
      <CoinIdDialog
        asset={asset}
        candidates={[]}
        onSaved={onFixed}
        label={t("summary.quality.fix")}
      />
    </li>
  );
}

function replayCheckmark(node: HTMLElement) {
  node.classList.remove("dq-animated");
  node.getBoundingClientRect();
  node.classList.add("dq-animated");
}

function CompleteMark() {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (node === null) {
      return undefined;
    }
    if (typeof IntersectionObserver !== "function") {
      replayCheckmark(node);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            node.classList.remove("dq-animated");
          } else if (
            entry.intersectionRatio >= 0.35 &&
            !node.classList.contains("dq-animated")
          ) {
            replayCheckmark(node);
          }
        }
      },
      { threshold: [0, 0.35] },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className="dq-complete">
      <button
        type="button"
        aria-label={t("summary.quality.replay")}
        className="dq-button"
        onClick={() => {
          if (ref.current !== null) {
            replayCheckmark(ref.current);
          }
        }}
      >
        <span aria-hidden="true" className="dq-pulse-ring" />
        <svg aria-hidden="true" viewBox="0 0 48 48" className="dq-svg">
          <path className="dq-arc" d="M 24 44 A 20 20 0 0 1 24 4" />
          <path className="dq-arc" d="M 24 44 A 20 20 0 0 0 24 4" />
          <path className="dq-check" d="M 16.5 24.5 L 21.8 29.8 L 32.5 18.8" />
        </svg>
      </button>
      <p className="text-muted-foreground">{t("summary.quality.allGood")}</p>
    </div>
  );
}

export function DataQualityCard({
  report,
  onFixed,
  fixRequest,
}: {
  report?: MarketRefreshDto;
  onFixed: () => void;
  fixRequest?: FixRequest;
}) {
  const { t } = useTranslation();
  const coverage = useQuery(priceCoverageQueryOptions);
  const cardRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const openedSequence = useRef(0);
  const loaded = coverage.data !== undefined;
  const failed = Boolean(coverage.error);
  useEffect(() => {
    if (
      fixRequest === undefined ||
      openedSequence.current === fixRequest.sequence
    ) {
      return;
    }
    if (failed) {
      openedSequence.current = fixRequest.sequence;
      const card = cardRef.current;
      if (card !== null && typeof card.scrollIntoView === "function") {
        card.scrollIntoView({ block: "center" });
      }
      return;
    }
    if (!loaded) {
      return;
    }
    const row = Array.from(listRef.current?.querySelectorAll("li") ?? []).find(
      (item) => item.dataset.asset === fixRequest.asset,
    );
    const button = row?.querySelector("button");
    if (row === undefined || !button) {
      return;
    }
    openedSequence.current = fixRequest.sequence;
    if (typeof row.scrollIntoView === "function") {
      row.scrollIntoView({ block: "center" });
    }
    button.focus({ preventScroll: true });
    button.click();
  }, [fixRequest, loaded, failed]);
  return (
    <InsightCard
      ref={cardRef}
      title={t("summary.quality.title")}
      data={coverage.data}
      error={coverage.error}
    >
      {(data) => {
        const relevant = data.filter((entry) => entry.held || entry.targeted);
        const problems = relevant.filter((entry) => entry.status !== "ok");
        const requested = data.find(
          (entry) => entry.asset === fixRequest?.asset,
        );
        const rows =
          requested === undefined || problems.includes(requested)
            ? problems
            : [...problems, requested];
        const untracked =
          requested === undefined ? fixRequest?.asset : undefined;
        if (rows.length === 0 && untracked === undefined) {
          return <CompleteMark />;
        }
        const complete = relevant.length - problems.length;
        return (
          <>
            {relevant.length === 0 ? null : (
              <div className="flex items-center gap-3">
                <progress
                  value={complete}
                  max={relevant.length}
                  aria-label={t("summary.quality.progress")}
                  className="dq-progress"
                />
                <span className="tabular-nums">
                  {formatPercent(String(complete / relevant.length))}
                </span>
              </div>
            )}
            <ul ref={listRef} className="flex flex-col divide-y">
              {rows.map((entry) => (
                <ProblemRow
                  key={entry.asset}
                  coverage={entry}
                  report={report}
                  onFixed={onFixed}
                />
              ))}
              {untracked === undefined ? null : (
                <UntrackedRow
                  key={untracked}
                  asset={untracked}
                  onFixed={onFixed}
                />
              )}
            </ul>
          </>
        );
      }}
    </InsightCard>
  );
}
