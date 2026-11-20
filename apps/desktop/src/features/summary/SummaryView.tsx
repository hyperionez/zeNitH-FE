import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { QueryState, SetupCard } from "@/components/StateCards";
import { IntegrityCard } from "./IntegrityCard";
import { PositionsTable } from "./PositionsTable";
import type { SummaryDto, VerificationDto } from "./types";

export interface SummaryViewProps {
  summary?: SummaryDto;
  isPending: boolean;
  error: unknown;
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
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      {items.map((item) => (
        <div
          key={item.label}
          className="flex flex-col gap-1 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10"
        >
          <dt className="text-sm text-muted-foreground">{item.label}</dt>
          <dd className="text-2xl font-medium">
            <Amount value={item.value} kind={item.kind} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function SummaryView({
  summary,
  isPending,
  error,
  verification,
  verificationError,
  verifying,
  onVerify,
}: SummaryViewProps) {
  return (
    <QueryState data={summary} isPending={isPending} error={error}>
      {(data) =>
        data.event_count === 0 ? (
          <SetupCard variant="empty" />
        ) : (
          <div className="flex flex-col gap-4">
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
