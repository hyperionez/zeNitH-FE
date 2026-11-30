import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { KpiSkeleton, TableSkeleton } from "@/components/Skeleton";
import { QueryState, SetupCard } from "@/components/StateCards";
import { HoldingsTable } from "@/components/HoldingsTable";
import { IntegrityCard } from "./IntegrityCard";
import { OverviewKpis } from "./OverviewKpis";
import type {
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
          <div className="flex flex-col gap-8">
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
                  <div className="flex flex-col gap-2">
                    <HoldingsTable
                      valuation={market}
                      positions={data.positions}
                      limit={topHoldingsCount}
                    />
                    <Link
                      to="/assets"
                      className="w-fit text-sm text-link underline underline-offset-4"
                    >
                      {t("summary.holdings.seeAll")}
                    </Link>
                  </div>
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
