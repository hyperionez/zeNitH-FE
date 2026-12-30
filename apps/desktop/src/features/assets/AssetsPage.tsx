import { useQuery } from "@tanstack/react-query";
import { HoldingsTable } from "@/components/HoldingsTable";
import { TableSkeleton } from "@/components/Skeleton";
import { QueryState, SetupCard } from "@/components/StateCards";
import { summaryQueryOptions, valuationQueryOptions } from "./api";

export function AssetsPage() {
  const summary = useQuery(summaryQueryOptions);
  const ready = summary.isSuccess && summary.data.event_count > 0;
  const valuation = useQuery({ ...valuationQueryOptions, enabled: ready });
  const skeleton = (
    <div className="zenith-card p-5">
      <TableSkeleton columns={7} rows={6} />
    </div>
  );
  return (
    <QueryState
      data={summary.data}
      isPending={summary.isPending}
      error={summary.error}
      failureReason={summary.failureReason}
      failureCount={summary.failureCount}
      skeleton={skeleton}
    >
      {(data) =>
        data.event_count === 0 ? (
          <SetupCard variant="empty" />
        ) : (
          <QueryState
            data={valuation.data}
            isPending={valuation.isPending}
            error={valuation.error}
            failureReason={valuation.failureReason}
            failureCount={valuation.failureCount}
            skeleton={skeleton}
          >
            {(market) => (
              <div className="zenith-card p-5">
                <HoldingsTable valuation={market} positions={data.positions} />
              </div>
            )}
          </QueryState>
        )
      }
    </QueryState>
  );
}
