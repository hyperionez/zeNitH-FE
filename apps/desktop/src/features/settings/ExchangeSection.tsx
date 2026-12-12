import { useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import type { ExchangeKeyInfoDto, ExchangeStatusDto } from "@/app/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FormSkeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/format";
import { exchangeStatusQueryOptions, useDeleteBybitCredentials } from "./api";
import { BybitKeyForm, BybitKeyGuide } from "./BybitKeyForm";

function ReconcileLink() {
  const { t } = useTranslation();
  return (
    <Link to="/reconcile" className="text-link underline underline-offset-4">
      {t("settings.exchange.openReconcile")}
    </Link>
  );
}

function DemoBlocked({ configured }: { configured: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-start gap-2 text-muted-foreground">
      <p>
        {t("settings.exchange.demoBlocked")}
        {configured ? ` ${t("settings.exchange.demoKeyKept")}` : null}
      </p>
      <ReconcileLink />
    </div>
  );
}

function KeyDetails({ info }: { info: ExchangeKeyInfoDto }) {
  const { t } = useTranslation();
  return (
    <dl className="grid w-fit grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
      <dt className="text-muted-foreground">
        {t("settings.exchange.verifiedAt")}
      </dt>
      <dd>{formatDateTime(info.verified_at)}</dd>
      <dt className="text-muted-foreground">
        {t("settings.exchange.expires")}
      </dt>
      <dd>
        {info.expires_at === null
          ? t("settings.exchange.noExpiry")
          : formatDateTime(info.expires_at)}
      </dd>
      <dt className="text-muted-foreground">
        {t("settings.exchange.ipRestriction")}
      </dt>
      <dd>
        {t(
          info.has_ip_restriction
            ? "settings.exchange.ipOn"
            : "settings.exchange.ipOff",
        )}
      </dd>
      <dt className="text-muted-foreground">
        {t("settings.exchange.account")}
      </dt>
      <dd>{t("settings.exchange.unifiedAccount")}</dd>
    </dl>
  );
}

function ConnectedKey({
  status,
  onReplace,
}: {
  status: ExchangeStatusDto;
  onReplace: () => void;
}) {
  const { t } = useTranslation();
  const deleteRef = useRef<HTMLDialogElement>(null);
  const remove = useDeleteBybitCredentials();
  const info = status.key_info;
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-1.5 font-medium">
        <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-gain" />
        {t("settings.exchange.connected")}
      </p>
      {info === null ? null : <KeyDetails info={info} />}
      {info?.expires_soon === true && info.expires_at !== null ? (
        <p className="caution-callout flex items-start gap-2">
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-caution"
          />
          {t("settings.exchange.expiresSoon", {
            date: formatDate(info.expires_at),
          })}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={onReplace}>
          {t("settings.exchange.replaceKey")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="text-destructive"
          onClick={() => deleteRef.current?.showModal()}
        >
          {t("settings.exchange.deleteKey")}
        </Button>
        <ReconcileLink />
      </div>
      {remove.isError ? (
        <p role="alert" className="text-destructive">
          {t(errorMessageKey(remove.error))}
        </p>
      ) : null}
      <ConfirmDialog
        ref={deleteRef}
        title={t("settings.exchange.deleteTitle")}
        body={t("settings.exchange.deleteBody")}
        confirmLabel={t("settings.exchange.deleteKey")}
        busy={remove.isPending}
        onConfirm={() => {
          remove.mutate(undefined, {
            onSuccess: () => {
              notify({
                tone: "success",
                title: t("settings.exchange.deleted"),
              });
            },
          });
        }}
      />
    </div>
  );
}

function ExchangeState({ status }: { status: ExchangeStatusDto }) {
  const { t } = useTranslation();
  const titleId = useId();
  const [replacing, setReplacing] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const configured = status.bybit_configured;

  if (status.demo_blocked) {
    return <DemoBlocked configured={configured} />;
  }
  return (
    <div className="flex flex-col gap-4">
      <h3 id={titleId} ref={headingRef} tabIndex={-1} className="font-medium">
        {t("settings.exchange.keyTitle")}
      </h3>
      {configured && !replacing ? (
        <ConnectedKey
          status={status}
          onReplace={() => {
            setReplacing(true);
          }}
        />
      ) : (
        <>
          {configured ? null : (
            <p className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-muted-foreground"
              />
              {t("settings.exchange.notConnected")}
            </p>
          )}
          <BybitKeyGuide />
          <BybitKeyForm
            labelledBy={titleId}
            replacing={configured && replacing}
            onCancel={() => {
              setReplacing(false);
            }}
            onSaved={() => {
              setReplacing(false);
              headingRef.current?.focus();
            }}
          />
        </>
      )}
    </div>
  );
}

export function ExchangeSection() {
  const status = useQuery(exchangeStatusQueryOptions);
  return (
    <div className="text-sm">
      <QueryState
        data={status.data}
        isPending={status.isPending}
        error={status.error}
        failureReason={status.failureReason}
        failureCount={status.failureCount}
        skeleton={<FormSkeleton fields={3} />}
      >
        {(data) => <ExchangeState status={data} />}
      </QueryState>
    </div>
  );
}
