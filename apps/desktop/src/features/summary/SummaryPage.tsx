import { useQuery } from "@tanstack/react-query";
import { summaryQueryOptions, verificationQueryOptions } from "./api";
import { SummaryView } from "./SummaryView";

export function SummaryPage() {
  const summary = useQuery(summaryQueryOptions);
  const verification = useQuery({
    ...verificationQueryOptions,
    enabled: summary.isSuccess,
  });

  return (
    <SummaryView
      summary={summary.data}
      isPending={summary.isPending}
      error={summary.error}
      failureReason={summary.failureReason}
      failureCount={summary.failureCount}
      verification={verification.data}
      verificationError={verification.error}
      verifying={verification.isFetching}
      onVerify={() => {
        void verification.refetch();
      }}
    />
  );
}
