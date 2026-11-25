import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { KpiSkeleton, TableSkeleton } from "@/components/Skeleton";
import { QueryState, SetupCard } from "@/components/StateCards";
import { IntegrityCard } from "./IntegrityCard";
import { PositionsTable } from "./PositionsTable";
import type { SummaryDto, VerificationDto } from "./types";

export interface SummaryViewProps {
  summary?: SummaryDto;
  isPending: boolean;
  error: unknown;
  failureReason?: unknown;
  failureCount?: number;
  verification?: VerificationDto;
  verificationError?: unknown;
  verifying: boolean;
  onVerify: () => void;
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

export function SummaryView({
  summary,
  isPending,
  error,
  failureReason,
  failureCount,
  verification,
  verificationError,
  verifying,
  onVerify,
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
          <TableSkeleton columns={4} rows={3} />
        </div>
      }
    >
      {(data) =>
        data.event_count === 0 ? (
          <SetupCard variant="empty" />
        ) : (
          <div className="flex flex-col gap-8">
            <Kpis summary={data} />
            <PositionsTable positions={data.positions} />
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
