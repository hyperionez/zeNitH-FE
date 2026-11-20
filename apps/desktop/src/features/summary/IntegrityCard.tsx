import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, shortHash } from "@/lib/format";
import type { SummaryDto, VerificationDto } from "./types";

function VerificationStatus({
  verification,
  error,
  verifying,
}: {
  verification?: VerificationDto;
  error: unknown;
  verifying: boolean;
}) {
  const { t } = useTranslation();
  if (error && !verifying) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1 font-medium text-loss">
        <ShieldAlert className="size-4" />
        {t("summary.integrity.failed")}{" "}
        <span className="font-normal">{t(errorMessageKey(error))}</span>
      </span>
    );
  }
  if (verification === undefined) {
    return <>{t("summary.integrity.checking")}</>;
  }
  if (verification.status === "ok") {
    return (
      <span className="inline-flex items-center gap-1 text-gain">
        <ShieldCheck className="size-4" />
        {t("summary.integrity.ok")}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1 font-medium text-loss">
      <ShieldAlert className="size-4" />
      {verification.tampered_seq === null
        ? t("summary.integrity.tampered")
        : t("summary.integrity.tamperedAt", {
            seq: verification.tampered_seq,
          })}
      {verification.reason === null ? null : (
        <span className="font-normal">({verification.reason})</span>
      )}
    </span>
  );
}

export function IntegrityCard({
  summary,
  verification,
  verificationError,
  verifying,
  onVerify,
}: {
  summary: SummaryDto;
  verification?: VerificationDto;
  verificationError: unknown;
  verifying: boolean;
  onVerify: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("summary.integrity.title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">
            {t("summary.integrity.events")}
          </dt>
          <dd>{t("events.count", { count: summary.event_count })}</dd>
          <dt className="text-muted-foreground">
            {t("summary.integrity.head")}
          </dt>
          <dd>
            {summary.head_seq === null ? "—" : `#${String(summary.head_seq)}`}
          </dd>
          <dt className="text-muted-foreground">
            {t("summary.integrity.chainHash")}
          </dt>
          <dd className="font-mono">
            {summary.head_chain_hash === null
              ? "—"
              : shortHash(summary.head_chain_hash)}
          </dd>
          <dt className="text-muted-foreground">
            {t("summary.integrity.status")}
          </dt>
          <dd role="status">
            <VerificationStatus
              verification={verification}
              error={verificationError}
              verifying={verifying}
            />
          </dd>
          {verification === undefined ? null : (
            <>
              <dt className="text-muted-foreground">
                {t("summary.integrity.checkedAt")}
              </dt>
              <dd>{formatDateTime(verification.checked_at)}</dd>
            </>
          )}
        </dl>
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={verifying}
            onClick={onVerify}
          >
            {t(
              verifying
                ? "summary.integrity.verifying"
                : "summary.integrity.reverify",
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
