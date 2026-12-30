import { useId, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { CopyButton } from "@/components/CopyButton";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { aiSettingsQueryOptions, type ReconciliationFindingDto } from "./api";
import { eventLabel, fillLabel } from "./FindingCells";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Side({
  title,
  missing,
  children,
}: {
  title: string;
  missing: string | null;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-2">
      <h3 id={titleId} className="font-medium">
        {title}
      </h3>
      {missing === null ? (
        <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5">
          {children}
        </dl>
      ) : (
        <p className="text-muted-foreground">{missing}</p>
      )}
    </section>
  );
}

function Estimated() {
  const { t } = useTranslation();
  return (
    <span className="ms-2 inline-flex items-center gap-1 text-foreground">
      <Info aria-hidden="true" className="size-4 shrink-0 text-caution" />
      {t("reconcile.findings.estimated")}
    </span>
  );
}

function ExchangeSide({ finding }: { finding: ReconciliationFindingDto }) {
  const { t } = useTranslation();
  const values = finding.exchange_values;
  return (
    <Side
      title={t("reconcile.detail.onExchange")}
      missing={values === null ? t("reconcile.findings.notOnExchange") : null}
    >
      {values === null ? null : (
        <>
          <Row label={t("reconcile.detail.kind")}>{fillLabel(t, values)}</Row>
          <Row label={t("reconcile.detail.quantity")}>
            <Amount value={values.quantity} kind="quantity" />{" "}
            {finding.asset ?? ""}
          </Row>
          {values.to_asset === null ? null : (
            <Row label={t("reconcile.detail.received")}>
              <Amount value={values.to_quantity} kind="quantity" />{" "}
              {values.to_asset}
              {finding.fair_value_is_estimated ? <Estimated /> : null}
            </Row>
          )}
          <Row label={t("reconcile.detail.price")}>
            <Amount value={values.price_usd} kind="usd" />
          </Row>
          <Row label={t("reconcile.detail.amount")}>
            <Amount value={values.amount_usd} kind="usd" />
          </Row>
          <Row label={t("reconcile.detail.fee")}>
            <Amount value={values.fee} kind="quantity" />{" "}
            {values.fee_asset ?? ""}
            {values.fee_usd === null ? null : (
              <>
                {" ("}
                <Amount value={values.fee_usd} kind="usd" />
                {")"}
              </>
            )}
          </Row>
          <Row label={t("reconcile.detail.time")}>
            {formatDateTime(values.occurred_at)}
          </Row>
          {finding.exchange_ref === null ? null : (
            <Row label={t("reconcile.detail.reference")}>
              <span className="flex flex-col items-start gap-1">
                <code className="font-sans text-xs [overflow-wrap:anywhere] tabular-nums">
                  {finding.exchange_ref}
                </code>
                <CopyButton
                  text={finding.exchange_ref}
                  label={t("reconcile.detail.copyReference")}
                />
              </span>
            </Row>
          )}
        </>
      )}
    </Side>
  );
}

function LedgerSide({ finding }: { finding: ReconciliationFindingDto }) {
  const { t } = useTranslation();
  const values = finding.ledger_values;
  return (
    <Side
      title={t("reconcile.detail.inLedger")}
      missing={values === null ? t("reconcile.findings.notInLedger") : null}
    >
      {values === null ? null : (
        <>
          <Row label={t("reconcile.detail.kind")}>
            {eventLabel(t, values.event_type)}
          </Row>
          <Row label={t("reconcile.detail.quantity")}>
            <Amount value={values.quantity} kind="quantity" />{" "}
            {finding.asset ?? ""}
          </Row>
          {values.to_asset === null ? null : (
            <Row label={t("reconcile.detail.received")}>
              <Amount value={values.to_quantity} kind="quantity" />{" "}
              {values.to_asset}
            </Row>
          )}
          <Row label={t("reconcile.detail.price")}>
            <Amount value={values.price_usd} kind="usd" />
          </Row>
          <Row label={t("reconcile.detail.amount")}>
            <Amount value={values.amount_usd} kind="usd" />
          </Row>
          <Row label={t("reconcile.detail.feeUsd")}>
            <Amount value={values.fee_usd} kind="usd" />
          </Row>
          <Row label={t("reconcile.detail.time")}>
            {values.occurred_at === null
              ? "—"
              : formatDateTime(values.occurred_at)}
          </Row>
          {finding.ledger_seq === null ? null : (
            <Row label={t("reconcile.detail.seq")}>
              <Link
                to="/events/$seq"
                params={{ seq: finding.ledger_seq }}
                className="text-link underline underline-offset-4"
              >
                #{finding.ledger_seq}
              </Link>
            </Row>
          )}
        </>
      )}
    </Side>
  );
}

function ResolutionNote({ finding }: { finding: ReconciliationFindingDto }) {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  const resolution = finding.resolution;
  if (resolution === null) {
    return null;
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <p>
        {t(
          resolution.status === "ignored"
            ? "reconcile.detail.ignoredAt"
            : "reconcile.detail.resolvedAt",
          { time: formatDateTime(resolution.updated_at) },
        )}
      </p>
      {hidden ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setAmountsHidden(false);
          }}
        >
          {t("reconcile.detail.showAmounts")}
        </Button>
      ) : (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
          {resolution.note}
        </p>
      )}
    </div>
  );
}

function AskAssistant() {
  const { t } = useTranslation();
  const settings = useQuery(aiSettingsQueryOptions).data;
  if (settings !== undefined && !settings.allowed_on_active_db) {
    return (
      <p className="text-muted-foreground">
        {t("reconcile.detail.assistantBlocked")}{" "}
        <Link
          to="/settings"
          search={{ section: "mcp" }}
          className="text-link underline underline-offset-4"
        >
          {t("reconcile.detail.mcpLink")}
        </Link>
      </p>
    );
  }
  return (
    <Link
      to="/assistant"
      search={{ ask: "reconciliation" }}
      className="text-link underline underline-offset-4"
    >
      {t("reconcile.findings.askAssistant")}
    </Link>
  );
}

export function FindingDetail({
  finding,
  busy,
  onPropose,
  onResolve,
  onReopen,
}: {
  finding: ReconciliationFindingDto;
  busy: boolean;
  onPropose: () => void;
  onResolve: () => void;
  onReopen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="finding-compare">
        <ExchangeSide finding={finding} />
        <LedgerSide finding={finding} />
      </div>
      <p>{t(`reconcile.kinds.${finding.kind}.explanation`)}</p>
      <ResolutionNote finding={finding} />
      <footer className="flex flex-wrap items-center gap-2">
        {finding.proposable ? (
          <Button type="button" disabled={busy} onClick={onPropose}>
            {t("reconcile.findings.propose")}
          </Button>
        ) : null}
        {finding.resolution === null ? (
          <Button type="button" variant="outline" onClick={onResolve}>
            {t("reconcile.findings.resolve")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onReopen}
          >
            {t("reconcile.findings.reopen")}
          </Button>
        )}
        <AskAssistant />
      </footer>
    </div>
  );
}
