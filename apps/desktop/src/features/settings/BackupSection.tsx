import { useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ParseKeysWithoutVariables } from "i18next";
import { backupStatusQueryOptions } from "@/app/api";
import { errorMessageKey, wrongPassphraseMessage } from "@/app/errors";
import { notify } from "@/app/notifications";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";
import { FormSkeleton } from "@/components/Skeleton";
import { PendingState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import { formatCount, formatDateTime } from "@/lib/format";
import {
  useChooseBackupFile,
  useChooseBackupFolder,
  useRunBackupNow,
  useVerifyBackupFile,
} from "./api";
import { PassphraseDialog } from "./PassphraseDialog";

function useFailureToast() {
  const { t } = useTranslation();
  return (title: ParseKeysWithoutVariables) => (error: unknown) => {
    notify({
      tone: "error",
      title: t(title),
      description: t(errorMessageKey(error)),
    });
  };
}

function isWrongPassphrase(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { message?: unknown }).message === wrongPassphraseMessage
  );
}

function BackupCheck() {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const choose = useChooseBackupFile();
  const verify = useVerifyBackupFile();
  const failed = useFailureToast();
  const result = verify.data;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={choose.isPending}
        onClick={() => {
          choose.mutate(undefined, {
            onSuccess: (name) => {
              if (name === null) {
                return;
              }
              setFileName(name);
              verify.reset();
              dialogRef.current?.showModal();
              verify.submit(null);
            },
            onError: failed("settings.backup.checkFailed"),
          });
        }}
      >
        {t("settings.backup.check")}
      </Button>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-title`}
        onClose={(event) => {
          if (isOwnEvent(event)) {
            event.currentTarget.returnValue = "";
            verify.reset();
          }
        }}
        className={`${dialogClass} w-[min(36rem,calc(100%-2rem))]`}
      >
        <div className="flex flex-col gap-4">
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t("settings.backup.checkTitle")}
          </h2>
          <p className="break-all text-muted-foreground">{fileName}</p>
          <div role="status" aria-busy={verify.isPending}>
            {verify.isPending ? t("settings.backup.checking") : null}
            {result === undefined ? null : (
              <div className="flex flex-col gap-3">
                <p className="flex items-center gap-1.5 font-medium">
                  <CircleCheck className="size-4 shrink-0 text-primary" />
                  {t("settings.backup.checkPassed")}
                </p>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
                  <dt className="text-muted-foreground">
                    {t("settings.backup.createdAt")}
                  </dt>
                  <dd>{formatDateTime(result.created_at)}</dd>
                  <dt className="text-muted-foreground">
                    {t("settings.backup.eventCount")}
                  </dt>
                  <dd className="tabular-nums">
                    {formatCount(result.event_count)}
                  </dd>
                  <dt className="text-muted-foreground">
                    {t("settings.backup.head")}
                  </dt>
                  <dd className="text-xs break-all tabular-nums">
                    {result.head_seq === null || result.head_hash === null
                      ? "-"
                      : `#${String(result.head_seq)} ${result.head_hash}`}
                  </dd>
                </dl>
              </div>
            )}
          </div>
          {verify.isError ? (
            <p
              role="alert"
              className="flex items-start gap-1.5 text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {t(errorMessageKey(verify.error))}
            </p>
          ) : null}
          {verify.isError && isWrongPassphrase(verify.error) ? (
            <form
              className="flex flex-col gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                const input =
                  event.currentTarget.elements.namedItem("passphrase");
                if (!(input instanceof HTMLInputElement)) {
                  return;
                }
                const value = input.value;
                input.value = "";
                verify.submit(value);
              }}
            >
              <label htmlFor={`${id}-passphrase`} className="font-medium">
                {t("settings.backup.otherPassphrase")}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id={`${id}-passphrase`}
                  name="passphrase"
                  type="password"
                  autoComplete="current-password"
                  spellCheck={false}
                  required
                  className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-2.5"
                />
                <Button type="submit" variant="outline">
                  {t("settings.backup.tryPassphrase")}
                </Button>
              </div>
            </form>
          ) : null}
          <div className="flex justify-end">
            <Button
              ref={markAutofocus}
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              {t("settings.backup.close")}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}

export function BackupSection() {
  const { t } = useTranslation();
  const status = useQuery(backupStatusQueryOptions);
  const folder = useChooseBackupFolder();
  const runNow = useRunBackupNow();
  const failed = useFailureToast();

  if (status.data === undefined) {
    return status.isError ? (
      <p className="text-sm text-muted-foreground">
        {t(errorMessageKey(status.error))}
      </p>
    ) : (
      <PendingState skeleton={<FormSkeleton fields={3} />} />
    );
  }
  const { data } = status;
  return (
    <div className="flex flex-col gap-4 text-sm">
      {data.attention === null ? null : (
        <p className="flex items-start gap-1.5">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span>
            {t(`settings.backup.attention.${data.attention}`)}
            {data.problem === null
              ? null
              : ` ${t(errorMessageKey(data.problem.error))}`}
          </span>
        </p>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
        <dt className="text-muted-foreground">{t("settings.backup.folder")}</dt>
        <dd className="break-all">
          {data.folder ?? t("settings.backup.folderUnset")}
        </dd>
        <dt className="text-muted-foreground">
          {t("settings.backup.passphrase")}
        </dt>
        <dd>
          {t(
            data.has_passphrase
              ? "settings.backup.passphraseStored"
              : "settings.backup.passphraseUnset",
          )}
        </dd>
        <dt className="text-muted-foreground">{t("settings.backup.last")}</dt>
        <dd>
          {data.last_backup_at === null
            ? t("settings.backup.never")
            : formatDateTime(data.last_backup_at)}
        </dd>
      </dl>
      <p className="text-muted-foreground">{t("settings.backup.schedule")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={folder.isPending}
          onClick={() => {
            folder.mutate(undefined, {
              onError: failed("settings.backup.folderFailed"),
            });
          }}
        >
          {t(
            data.folder === null
              ? "settings.backup.chooseFolder"
              : "settings.backup.changeFolder",
          )}
        </Button>
        <PassphraseDialog
          hasPassphrase={data.has_passphrase}
          disabled={data.folder === null}
        />
        <Button
          type="button"
          variant="outline"
          disabled={
            data.folder === null || !data.has_passphrase || runNow.isPending
          }
          onClick={() => {
            runNow.mutate(undefined, {
              onSuccess: () => {
                notify({ tone: "success", title: t("settings.backup.done") });
              },
              onError: failed("settings.backup.runFailed"),
            });
          }}
        >
          {t(
            runNow.isPending
              ? "settings.backup.running"
              : "settings.backup.runNow",
          )}
        </Button>
        <BackupCheck />
      </div>
      {data.folder === null ? (
        <p className="text-muted-foreground">
          {t("settings.backup.folderFirst")}
        </p>
      ) : null}
    </div>
  );
}
