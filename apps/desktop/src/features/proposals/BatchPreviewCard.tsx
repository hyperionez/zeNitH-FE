import { useId } from "react";
import { CircleCheck, CircleX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PreviewPanel } from "@/components/events/PreviewPanel";
import { rejectionMessage } from "@/components/events/draft";
import { TableSkeleton } from "@/components/Skeleton";
import { ErrorCard } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import type { ProposalBatchPreviewDto } from "./api";

export function BatchPreviewCard({
  preview,
  loading,
  error,
  count,
  approving,
  rejecting,
  locked,
  onRetry,
  onApprove,
  onReject,
  onShowRow,
}: {
  preview: ProposalBatchPreviewDto | undefined;
  loading: boolean;
  error: unknown;
  count: number;
  approving: boolean;
  rejecting: boolean;
  locked: boolean;
  onRetry: () => void;
  onApprove: () => void;
  onReject: () => void;
  onShowRow: (ord: number) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const valid = preview?.valid === true && !error;
  const reason = approving
    ? t("proposals.preview.busy")
    : locked
      ? t("proposals.preview.locked")
      : loading || preview === undefined
        ? t("proposals.preview.loading")
        : valid
          ? null
          : t("proposals.preview.invalid");
  const busy = approving || rejecting;

  function body() {
    if (error) {
      return (
        <div className="flex flex-col items-start gap-2">
          <ErrorCard error={error} />
          <Button type="button" variant="outline" onClick={onRetry}>
            {t("proposals.preview.retry")}
          </Button>
        </div>
      );
    }
    if (preview === undefined) {
      return <TableSkeleton columns={4} rows={5} />;
    }
    if (valid && preview.after !== null && preview.delta !== null) {
      return (
        <>
          <PreviewPanel
            preview={{
              before: preview.before,
              after: preview.after,
              delta: preview.delta,
            }}
            className=""
          />
          <p className="flex items-center gap-1 font-medium">
            <CircleCheck aria-hidden="true" className="size-4 text-gain" />
            {t("proposals.preview.ready")}
          </p>
        </>
      );
    }
    return (
      <div className="flex flex-col gap-2">
        <p className="flex items-center gap-1 font-medium">
          <CircleX aria-hidden="true" className="size-4 text-loss" />
          {t("proposals.preview.invalidTitle")}
        </p>
        <ul className="flex flex-col gap-1">
          {preview.item_errors.map((itemError) => {
            const number = itemError.batch_ord + 1;
            return (
              <li
                key={itemError.proposal_id}
                className="flex flex-wrap items-center gap-2"
              >
                <span>
                  {t("proposals.preview.itemError", {
                    n: number,
                    message:
                      itemError.reason === null
                        ? t("proposals.preview.unknownError")
                        : rejectionMessage(t, itemError.reason),
                  })}
                </span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  aria-label={t("proposals.preview.showRowLabel", {
                    n: number,
                  })}
                  onClick={() => {
                    onShowRow(itemError.batch_ord);
                  }}
                >
                  {t("proposals.preview.showRow")}
                </Button>
              </li>
            );
          })}
        </ul>
        <p className="text-muted-foreground">
          {t("proposals.preview.allOrNothing")}
        </p>
      </div>
    );
  }

  return (
    <article
      aria-labelledby={`${id}-title`}
      aria-busy={loading}
      className="flex flex-col gap-3 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10 lg:sticky lg:top-0"
    >
      <h2 id={`${id}-title`} className="text-base font-medium">
        {t("proposals.preview.title")}
      </h2>
      {body()}
      <footer className="flex flex-col gap-2 border-t pt-3">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={reason !== null || busy}
            aria-describedby={reason === null ? undefined : `${id}-reason`}
            onClick={onApprove}
          >
            {approving
              ? t("proposals.approving")
              : t("proposals.approve", { count })}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onReject}
          >
            {rejecting ? t("proposals.rejecting") : t("proposals.reject")}
          </Button>
        </div>
        {reason === null ? null : (
          <p id={`${id}-reason`} className="text-muted-foreground">
            {reason}
          </p>
        )}
        <p className="text-muted-foreground">{t("proposals.appendOnly")}</p>
      </footer>
    </article>
  );
}
