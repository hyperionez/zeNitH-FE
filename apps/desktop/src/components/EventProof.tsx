import { CircleCheck, CircleX, Download, ShieldCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { ParseKeysWithoutVariables } from "i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { Button } from "@/components/ui/button";
import { formatCount, formatDateTime, shortHash } from "@/lib/format";
import {
  anchorBatchesQueryOptions,
  useAnchorStatus,
  useExportEventProof,
  useOpenExplorer,
  useVerifyEventAnchor,
  type AnchorStatusDto,
  type EventProofDto,
} from "@/app/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const linkClass = "text-link underline underline-offset-4";

function CheckRow({
  passed,
  label,
}: {
  passed: boolean;
  label: ParseKeysWithoutVariables;
}) {
  const { t } = useTranslation();
  const Icon = passed ? CircleCheck : CircleX;
  return (
    <li className="flex items-center gap-2">
      <Icon
        aria-hidden="true"
        className={`size-4 shrink-0 ${passed ? "text-gain" : "text-destructive"}`}
      />
      <span>{t(label)}</span>
      <span className="font-medium">
        {t(passed ? "verify.proof.match" : "verify.proof.mismatch")}
      </span>
    </li>
  );
}

export function ExplorerLink({ url, txHash }: { url: string; txHash: string }) {
  const { t } = useTranslation();
  const open = useOpenExplorer((error) => {
    notify({
      tone: "error",
      title: t("verify.batches.openFailed"),
      description: t(errorMessageKey(error)),
    });
  });
  return (
    <a
      href={url}
      onClick={(event) => {
        event.preventDefault();
        open.mutate(url);
      }}
      className={`${linkClass} w-fit text-xs tabular-nums`}
    >
      {t("verify.batches.openTx", { tx: shortHash(txHash) })}
    </a>
  );
}

export function ProofResult({ proof }: { proof: EventProofDto }) {
  const { t } = useTranslation();
  const valid = proof.leaf_matches && proof.root_matches && proof.on_chain;
  return (
    <div role="status" className="flex flex-col gap-2 text-sm">
      <p className="font-medium">
        {t(valid ? "verify.proof.valid" : "verify.proof.invalid", {
          seq: proof.seq,
          batch: proof.batch_id,
        })}
      </p>
      <ul className="flex flex-col gap-1">
        <CheckRow passed={proof.leaf_matches} label="verify.proof.leaf" />
        <CheckRow passed={proof.root_matches} label="verify.proof.root" />
        <CheckRow passed={proof.on_chain} label="verify.proof.contract" />
      </ul>
      <p className="text-muted-foreground">
        {proof.block_number === null
          ? t("verify.proof.batchOnly", { batch: proof.batch_id })
          : t("verify.proof.block", {
              batch: proof.batch_id,
              block: proof.block_number,
            })}
        {proof.block_time === null
          ? null
          : ` · ${formatDateTime(proof.block_time)}`}
      </p>
      {proof.tx_hash === null ? null : proof.explorer_url === null ? (
        <p className="text-xs break-all tabular-nums">{proof.tx_hash}</p>
      ) : (
        <ExplorerLink url={proof.explorer_url} txHash={proof.tx_hash} />
      )}
    </div>
  );
}

export function useProofExport() {
  const { t } = useTranslation();
  const exporter = useExportEventProof();
  return {
    pending: exporter.isPending,
    run: (seq: number) => {
      exporter.mutate(seq, {
        onSuccess: (name) => {
          if (name !== null) {
            notify({
              tone: "success",
              title: t("verify.proof.exported", { name }),
            });
          }
        },
        onError: (error) => {
          notify({
            tone: "error",
            title: t("verify.proof.exportFailed"),
            description: t(errorMessageKey(error)),
          });
        },
      });
    },
  };
}

export function EventProofActions({
  seq,
  anchored,
}: {
  seq: number;
  anchored: boolean;
}) {
  const { t } = useTranslation();
  const verify = useVerifyEventAnchor();
  const exporter = useProofExport();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={!anchored || verify.isPending}
          onClick={() => {
            verify.mutate(seq);
          }}
        >
          <ShieldCheck aria-hidden="true" />
          {t("verify.proof.verify")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!anchored || exporter.pending}
          onClick={() => {
            exporter.run(seq);
          }}
        >
          <Download aria-hidden="true" />
          {t("verify.proof.export")}
        </Button>
      </div>
      {anchored ? (
        <p className="text-sm text-muted-foreground">
          {t("verify.proof.privacyHint")}
        </p>
      ) : null}
      {verify.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("verify.proof.checking")}
        </p>
      ) : null}
      {verify.data === undefined ? null : <ProofResult proof={verify.data} />}
      {verify.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorKind(verify.error) === "anchor_alarm"
            ? t("verify.alarm.title")
            : t(errorMessageKey(verify.error))}
        </p>
      ) : null}
    </div>
  );
}

export function EventAnchorState({
  seq,
  status,
}: {
  seq: number;
  status: AnchorStatusDto;
}) {
  const { t } = useTranslation();
  const batches = useQuery(anchorBatchesQueryOptions);
  const batch = batches.data?.find(
    (candidate) =>
      candidate.status === "confirmed" &&
      candidate.from_seq <= seq &&
      seq <= candidate.to_seq,
  );
  const anchored = batch !== undefined;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="font-medium">
        {status.settings === null
          ? t("verify.event.notConfigured")
          : batch === undefined
            ? t("verify.event.notAnchored", { seq })
            : batch.block_number === null
              ? t("verify.event.anchoredInBatch", {
                  seq,
                  batch: batch.batch_id,
                })
              : t("verify.event.anchored", {
                  seq,
                  batch: batch.batch_id,
                  block: formatCount(batch.block_number),
                })}
      </p>
      <EventProofActions seq={seq} anchored={anchored} />
    </div>
  );
}

export function EventAnchorCard({ seq }: { seq: number }) {
  const { t } = useTranslation();
  const status = useAnchorStatus();
  if (status.data === undefined) {
    return null;
  }
  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>{t("verify.event.cardTitle")}</CardTitle>
      </CardHeader>
      <CardContent>
        <EventAnchorState key={seq} seq={seq} status={status.data} />
      </CardContent>
    </Card>
  );
}
