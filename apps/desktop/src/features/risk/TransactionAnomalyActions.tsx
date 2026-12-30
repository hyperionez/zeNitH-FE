import { useId, useRef, useState } from "react";
import { Check, CircleAlert, Flag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { announce } from "@/app/notifications";
import { Button } from "@/components/ui/button";
import {
  useConfirmTransactionAnomaly,
  useUnconfirmTransactionAnomaly,
  type TransactionAnomalyDto,
  type TransactionAnomalyStatusDto,
} from "./api";
import { rowKey, rowStatus } from "./anomalies";

export const statusKeys = {
  unconfirmed: "risk.anomalies.tx.status.unconfirmed",
  confirmed_valid: "risk.anomalies.tx.status.confirmed_valid",
  needs_correction: "risk.anomalies.tx.status.needs_correction",
} as const;

type RowChoice = TransactionAnomalyStatusDto | "reset";

function ChangePopover({
  item,
  disabled,
  onChoose,
}: {
  item: TransactionAnomalyDto;
  disabled: boolean;
  onChoose: (choice: RowChoice, note: string | null) => void;
}) {
  const { t } = useTranslation();
  const popoverId = `${useId()}-change`;
  const panel = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState(item.confirmation?.note ?? "");
  const status = item.confirmation?.status ?? "confirmed_valid";
  const opposite: TransactionAnomalyStatusDto =
    status === "confirmed_valid" ? "needs_reversal" : "confirmed_valid";

  function choose(choice: RowChoice, withNote: string | null) {
    panel.current?.hidePopover();
    onChoose(choice, withNote);
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="anomaly-action-btn"
        popoverTarget={popoverId}
        disabled={disabled}
        aria-label={t("risk.anomalies.tx.actions.changeLabel", {
          seq: item.seq,
        })}
      >
        {t("risk.anomalies.tx.actions.change")}
      </Button>
      <div
        id={popoverId}
        ref={panel}
        popover="auto"
        className="anomaly-action-popover"
      >
        <button
          type="button"
          className="anomaly-popover-option"
          onClick={() => {
            choose(opposite, note);
          }}
        >
          {t(
            opposite === "confirmed_valid"
              ? "risk.anomalies.tx.actions.switchToValid"
              : "risk.anomalies.tx.actions.switchToError",
          )}
        </button>
        <label className="flex flex-col gap-1 text-xs">
          {t("risk.anomalies.tx.noteLabel")}
          <textarea
            value={note}
            maxLength={500}
            rows={2}
            className="rounded-md border border-input bg-transparent px-2 py-1 text-sm"
            onChange={(event) => {
              setNote(event.currentTarget.value);
            }}
          />
        </label>
        <button
          type="button"
          className="anomaly-popover-option"
          onClick={() => {
            choose(status, note);
          }}
        >
          {t("risk.anomalies.tx.saveNote")}
        </button>
        <button
          type="button"
          className="anomaly-popover-option"
          onClick={() => {
            choose("reset", null);
          }}
        >
          {t("risk.anomalies.tx.actions.resetUnconfirmed")}
        </button>
      </div>
    </>
  );
}

export function ActionCell({
  item,
  onFocusNext,
}: {
  item: TransactionAnomalyDto;
  onFocusNext: (key: string) => void;
}) {
  const { t } = useTranslation();
  const confirm = useConfirmTransactionAnomaly();
  const unconfirm = useUnconfirmTransactionAnomaly();
  const [last, setLast] = useState<{
    choice: RowChoice;
    note: string | null;
  } | null>(null);
  const pending = confirm.isPending || unconfirm.isPending;
  const error = confirm.error ?? unconfirm.error;
  const status = rowStatus(item);

  function run(choice: RowChoice, note: string | null) {
    setLast({ choice, note });
    confirm.reset();
    unconfirm.reset();
    const onSuccess = () => {
      const label =
        choice === "reset"
          ? t(statusKeys.unconfirmed)
          : t(
              statusKeys[
                choice === "needs_reversal"
                  ? "needs_correction"
                  : "confirmed_valid"
              ],
            );
      announce(
        t("risk.anomalies.tx.confirmedAnnounce", {
          seq: item.seq,
          status: label,
        }),
      );
      onFocusNext(rowKey(item));
    };
    if (choice === "reset") {
      unconfirm.mutate({ seq: item.seq, code: item.code }, { onSuccess });
      return;
    }
    const trimmed = note?.trim() ?? "";
    confirm.mutate(
      {
        seq: item.seq,
        code: item.code,
        status: choice,
        note: trimmed === "" ? null : trimmed,
      },
      { onSuccess },
    );
  }

  return (
    <div aria-busy={pending} className="anomaly-actions">
      {pending ? (
        <span className="inline-flex items-center gap-2 text-xs">
          <progress
            className="spinner-bar spinner-inline"
            aria-label={t("risk.anomalies.tx.saving")}
          />
          {t("risk.anomalies.tx.saving")}
        </span>
      ) : status === "unconfirmed" ? (
        <>
          <Button
            variant="outline"
            size="sm"
            className="anomaly-action-btn"
            data-anomaly-action={rowKey(item)}
            aria-label={t("risk.anomalies.tx.actions.markValidLabel", {
              seq: item.seq,
            })}
            onClick={() => {
              run("confirmed_valid", null);
            }}
          >
            <Check aria-hidden="true" className="size-4 text-gain" />
            {t("risk.anomalies.tx.actions.markValid")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="anomaly-action-btn"
            aria-label={t("risk.anomalies.tx.actions.markErrorLabel", {
              seq: item.seq,
            })}
            onClick={() => {
              run("needs_reversal", null);
            }}
          >
            <Flag aria-hidden="true" className="size-4 text-loss" />
            {t("risk.anomalies.tx.actions.markError")}
          </Button>
        </>
      ) : (
        <span data-anomaly-action={rowKey(item)} className="contents">
          <ChangePopover item={item} disabled={pending} onChoose={run} />
        </span>
      )}
      {error === null || pending ? null : (
        <div role="alert" className="anomaly-row-error">
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          <span>{t(errorMessageKey(error))}</span>
          {last === null ? null : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                run(last.choice, last.note);
              }}
            >
              {t("risk.anomalies.tx.actions.retry")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
