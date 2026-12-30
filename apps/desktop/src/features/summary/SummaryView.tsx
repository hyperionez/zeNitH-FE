import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import "./summary.css";
import { useTranslation } from "react-i18next";
import { KpiSkeleton, Skeleton, TableSkeleton } from "@/components/Skeleton";
import { QueryState, SetupCard } from "@/components/StateCards";
import { HoldingsTable } from "@/components/HoldingsTable";
import { IntegrityCard } from "./IntegrityCard";
import { OverviewKpis, sectionIds } from "./OverviewKpis";
import type {
  EventDto,
  PerformanceOverviewDto,
  SummaryDto,
  ValuationDto,
  VerificationDto,
} from "./types";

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
  performance?: PerformanceOverviewDto;
  weekChanges?: Map<string, string | null>;
  recentEvents?: EventDto[];
  verification?: VerificationDto;
  verificationError?: unknown;
  verifying: boolean;
  onVerify: () => void;
  attention?: ReactNode;
  insights?: ReactNode;
  allocation?: (valuation: ValuationDto) => ReactNode;
}

const topHoldingsCount = 5;

function ValuationSkeleton() {
  return (
    <div className="flex flex-col gap-8">
      <KpiSkeleton />
      <Skeleton className="h-64 w-full" />
      <div aria-hidden="true" className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-40 w-full" />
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
  performance,
  weekChanges,
  recentEvents,
  verification,
  verificationError,
  verifying,
  onVerify,
  attention,
  insights,
  allocation,
}: SummaryViewProps) {
  const { t } = useTranslation();
  return (
    <QueryState
      data={summary}
      isPending={isPending}
      error={error}
      failureReason={failureReason}
      failureCount={failureCount}
      skeleton={<ValuationSkeleton />}
    >
      {(data) =>
        data.event_count === 0 ? (
          <SetupCard variant="empty" />
        ) : (
          <div className="overview-page flex flex-col gap-8">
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
                  <OverviewKpis valuation={market} performance={performance} />
                  {attention}
                  {insights}
                  <section
                    id={sectionIds.holdings}
                    tabIndex={-1}
                    aria-labelledby={`${sectionIds.holdings}-title`}
                    className="overview-holdings zenith-card flex flex-col gap-3 p-5"
                  >
                    <header className="flex flex-wrap items-center justify-between gap-2">
                      <h2
                        id={`${sectionIds.holdings}-title`}
                        className="text-lg font-medium"
                      >
                        {t("summary.holdings.topTitle")}
                      </h2>
                      <Link
                        to="/assets"
                        className="text-sm text-link underline underline-offset-4"
                      >
                        {t("summary.holdings.seeAll")}
                      </Link>
                    </header>
                    <HoldingsTable
                      valuation={market}
                      positions={data.positions}
                      limit={topHoldingsCount}
                      weekChanges={weekChanges}
                    />
                  </section>
                  {allocation?.(market)}
                </div>
              )}
            </QueryState>
            <IntegrityCard
              summary={data}
              verification={verification}
              recentEvents={recentEvents}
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
