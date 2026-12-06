import { useTranslation } from "react-i18next";
import { formatDateTime } from "@/lib/format";
import type { ProposalBatchDto } from "./api";
import { resultingSeqs } from "./labels";

export function DecisionLine({ batch }: { batch: ProposalBatchDto }) {
  const { t } = useTranslation();
  if (batch.decided_at === null) {
    return null;
  }
  const date = formatDateTime(batch.decided_at);
  if (batch.status === "rejected") {
    return <p>{t("proposals.rejectedOn", { date })}</p>;
  }
  const seqs = resultingSeqs(batch);
  if (seqs.length === 0) {
    return null;
  }
  const first = Math.min(...seqs);
  const last = Math.max(...seqs);
  return (
    <p>
      {first === last
        ? t("proposals.approvedOnSingle", { date, first })
        : t("proposals.approvedOn", { date, first, last })}
    </p>
  );
}
