import { Fragment, useId, type ReactNode } from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { ChangeCue } from "@/components/ChangeCue";
import { KpiSkeleton, Skeleton, TableSkeleton } from "@/components/Skeleton";
import { QueryState, SetupCard } from "@/components/StateCards";
import { HoldingsTable } from "./HoldingsTable";
import { IntegrityCard } from "./IntegrityCard";
import type { SummaryDto, ValuationDto, VerificationDto } from "./types";

export interface QueryView<T> {
  data?: T;
  isPending: boolean;
  error: unknown;
  failureReason?: unknown;
  failureCount?: number;
}

export interface SummaryViewProps {
  summary?: SummaryDto;
  isPending: boolean;
  error: unknown;
  failureReason?: unknown;
  failureCount?: number;
  valuation: QueryView<ValuationDto>;
  verification?: VerificationDto;
  verificationError?: unknown;
  verifying: boolean;
  onVerify: () => void;
  attention?: ReactNode;
  allocation?: (valuation: ValuationDto) => ReactNode;
}

function Kpis({ summary }: { summary: SummaryDto }) {
  const { t } = useTranslation();
  const items = [
    { label: t("summary.kpi.cash"), value: summary.cash, kind: "usd" },
    { label: t("summary.kpi.capital"), value: summary.capital, kind: "usd" },
    {
      label: t("summary.kpi.realizedPnl"),
      value: summary.realized_pnl,
      kind: "signedUsd",
    },
  ] as const;
  const hidden = useAmountsHidden();
  return (
    <button
      type="button"
      aria-pressed={hidden}
      onClick={() => {
        setAmountsHidden(!hidden);
      }}
      className="grid w-full divide-y border-y text-start transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-accent/40 sm:grid-cols-3 sm:divide-x sm:divide-y-0"
    >
      <span className="sr-only">{t("privacy.toggle")}</span>
      {items.map((item) => (
        <Fragment key={item.label}>
          {" "}
          <span className="flex flex-col gap-1 px-4 py-4">
            <span className="text-sm text-muted-foreground">{item.label}</span>{" "}
            <span className="text-2xl font-medium">
              <Amount value={item.value} kind={item.kind} />
            </span>
          </span>
        </Fragment>
      ))}
    </button>
  );
}

function Headline({ valuation }: { valuation: ValuationDto }) {
  const { t } = useTranslation();
  const id = useId();
  const hidden = useAmountsHidden();
  const value = valuation.total_value ?? valuation.priced_value;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h2 id={id} className="text-sm text-muted-foreground">
        {t("summary.headline.marketValue")}
      </h2>
      <p className="text-4xl font-medium tracking-tight">
        <ChangeCue value={value} quiet={hidden}>
          <Amount value={value} kind="usd" />
        </ChangeCue>
      </p>
      {valuation.is_partial ? (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Info className="size-4" />
          {t("summary.headline.partial", {
            count: valuation.unpriced_assets.length,
          })}
        </p>
      ) : null}
    </section>
  );
}

function ValuationSkeleton() {
  return (
    <div className="flex flex-col gap-8">
      <div aria-hidden="true" className="flex flex-col gap-2">
        <Skeleton className="w-28" />
        <Skeleton className="h-10 w-56" />
      </div>
      <TableSkeleton columns={7} rows={4} />
    </div>
  );
}

export function SummaryView({
  summary,
  isPending,
  error,
  failureReason,
  failureCount,
  valuation,
  verification,
  verificationError,
  verifying,
  onVerify,
  attention,
  allocation,
}: SummaryViewProps) {
  return (
    <QueryState
      data={summary}
      isPending={isPending}
      error={error}
      failureReason={failureReason}
      failureCount={failureCount}
      skeleton={
        <div className="flex flex-col gap-8">
          <KpiSkeleton />
          <ValuationSkeleton />
        </div>
      }
    >
      {(data) =>
        data.event_count === 0 ? (
          <SetupCard variant="empty" />
        ) : (
          <div className="flex flex-col gap-8">
            <Kpis summary={data} />
            <QueryState
              data={valuation.data}
              isPending={valuation.isPending}
              error={valuation.error}
              failureReason={valuation.failureReason}
              failureCount={valuation.failureCount}
              skeleton={<ValuationSkeleton />}
            >
              {(market) => (
                <div className="flex flex-col gap-8">
                  <Headline valuation={market} />
                  {attention}
                  <HoldingsTable
                    valuation={market}
                    positions={data.positions}
                  />
                  {allocation?.(market)}
                </div>
              )}
            </QueryState>
            <IntegrityCard
              summary={data}
              verification={verification}
              verificationError={verificationError}
              verifying={verifying}
              onVerify={onVerify}
            />
          </div>
        )
      }
    </QueryState>
  );
}
