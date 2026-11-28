import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/Skeleton";
import { signOf } from "@/lib/format";
import {
  marketSettingsQueryOptions,
  summaryQueryOptions,
  valuationQueryOptions,
  verificationQueryOptions,
} from "./api";
import { MarketAttention } from "./MarketAttention";
import { SummaryView } from "./SummaryView";
import { useMarketRefresh } from "./useMarketRefresh";

const AllocationSection = lazy(async () => ({
  default: (await import("./AllocationSection")).AllocationSection,
}));

export function SummaryPage() {
  const summary = useQuery(summaryQueryOptions);
  const verification = useQuery({
    ...verificationQueryOptions,
    enabled: summary.isSuccess,
  });
  const ready = summary.isSuccess && summary.data.event_count > 0;
  const valuation = useQuery({ ...valuationQueryOptions, enabled: ready });
  const settings = useQuery({ ...marketSettingsQueryOptions, enabled: ready });
  const { report, requestRefresh } = useMarketRefresh(ready);
  const relevant = new Set([
    ...(summary.data?.positions ?? [])
      .filter((position) => signOf(position.quantity) !== "zero")
      .map((position) => position.asset),
    ...Object.keys(settings.data?.target_allocation ?? {}),
    ...(settings.data === undefined ? [] : [settings.data.benchmark_asset]),
  ]);

  return (
    <SummaryView
      summary={summary.data}
      isPending={summary.isPending}
      error={summary.error}
      failureReason={summary.failureReason}
      failureCount={summary.failureCount}
      valuation={{
        data: valuation.data,
        isPending: valuation.isPending,
        error: valuation.error,
        failureReason: valuation.failureReason,
        failureCount: valuation.failureCount,
      }}
      verification={verification.data}
      verificationError={verification.error}
      verifying={verification.isFetching}
      onVerify={() => {
        void verification.refetch();
      }}
      attention={
        <MarketAttention
          report={report}
          relevant={relevant}
          onRefresh={requestRefresh}
        />
      }
      allocation={(market) => (
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <AllocationSection valuation={market} settings={settings.data} />
        </Suspense>
      )}
    />
  );
}
