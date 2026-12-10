import { Fragment, useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Amount } from "@/components/Amount";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import type { ReconciliationFindingDto } from "./api";
import { FindingDetail } from "./FindingDetail";
import {
  AssetCell,
  ExchangeSummary,
  FindingStatusLabel,
  KindLabel,
  LedgerSummary,
  findingAsset,
  findingTime,
} from "./FindingCells";

export const findingColumnCount = 9;

export function findingRowId(prefix: string, fingerprint: string) {
  return `${prefix}-row-${fingerprint}`;
}

function SelectAll({
  findings,
  selected,
  full,
  onToggleAll,
}: {
  findings: ReconciliationFindingDto[];
  selected: ReadonlySet<string>;
  full: boolean;
  onToggleAll: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  const proposable = findings.filter((finding) => finding.proposable);
  const chosen = proposable.filter((finding) =>
    selected.has(finding.fingerprint),
  ).length;
  const all = proposable.length > 0 && chosen === proposable.length;
  const some = chosen > 0 && !all;

  useEffect(() => {
    if (ref.current !== null) {
      ref.current.indeterminate = some;
    }
  }, [some]);

  return (
    <label className="finding-check">
      <input
        ref={ref}
        type="checkbox"
        checked={all}
        disabled={proposable.length === 0 || (full && chosen === 0)}
        onChange={(event) => {
          onToggleAll(event.currentTarget.checked);
        }}
        className="size-4 accent-primary"
      />
      <span className="sr-only">{t("reconcile.findings.selectAll")}</span>
    </label>
  );
}

export function FindingsTable({
  findings,
  rowPrefix,
  selected,
  full,
  busy,
  onToggle,
  onToggleAll,
  onPropose,
  onResolve,
  onReopen,
}: {
  findings: ReconciliationFindingDto[];
  rowPrefix: string;
  selected: ReadonlySet<string>;
  full: boolean;
  busy: boolean;
  onToggle: (finding: ReconciliationFindingDto, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  onPropose: (finding: ReconciliationFindingDto) => void;
  onResolve: (finding: ReconciliationFindingDto) => void;
  onReopen: (finding: ReconciliationFindingDto) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  function toggleOpen(fingerprint: string) {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(fingerprint)) {
        next.add(fingerprint);
      }
      return next;
    });
  }

  return (
    <TableRegion
      caption={t("reconcile.findings.caption")}
      className="findings-region"
    >
      <colgroup>
        <col className="w-12" />
        <col className="w-52" />
        <col className="w-28" />
        <col className="w-36" />
        <col className="w-48" />
        <col className="w-48" />
        <col className="w-32" />
        <col className="w-36" />
        <col className="w-28" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className="text-start">
            <SelectAll
              findings={findings}
              selected={selected}
              full={full}
              onToggleAll={onToggleAll}
            />
          </th>
          <th scope="col" className="text-start">
            {t("reconcile.findings.columns.kind")}
          </th>
          <th scope="col" className="text-start">
            {t("reconcile.findings.columns.asset")}
          </th>
          <th scope="col" className="text-start">
            {t("reconcile.findings.columns.time")}
          </th>
          <th scope="col" className="text-start">
            {t("reconcile.findings.columns.exchange")}
          </th>
          <th scope="col" className="text-start">
            {t("reconcile.findings.columns.ledger")}
          </th>
          <th scope="col" className="text-end">
            {t("reconcile.findings.columns.impact")}
          </th>
          <th scope="col" className="text-start">
            {t("reconcile.findings.columns.status")}
          </th>
          <th scope="col" className="text-start">
            <span className="sr-only">
              {t("reconcile.findings.columns.actions")}
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        {findings.map((finding) => {
          const expanded = open.has(finding.fingerprint);
          const detailId = `${id}-detail-${finding.fingerprint}`;
          const checked = selected.has(finding.fingerprint);
          const kind = t(`reconcile.kinds.${finding.kind}.label`);
          return (
            <Fragment key={finding.fingerprint}>
              <tr
                id={findingRowId(rowPrefix, finding.fingerprint)}
                tabIndex={-1}
                data-fingerprint={finding.fingerprint}
                className="align-top focus-visible:outline-2 focus-visible:-outline-offset-2"
              >
                <td>
                  {finding.proposable ? (
                    <label className="finding-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={full && !checked}
                        onChange={(event) => {
                          onToggle(finding, event.currentTarget.checked);
                        }}
                        className="size-4 accent-primary"
                      />
                      <span className="sr-only">
                        {t("reconcile.findings.select", {
                          kind,
                          asset: findingAsset(
                            finding,
                            ` ${t("events.table.swapTo")} `,
                          ),
                          time: findingTime(finding),
                        })}
                      </span>
                    </label>
                  ) : null}
                </td>
                <td>
                  <KindLabel finding={finding} />
                </td>
                <td>
                  <AssetCell finding={finding} />
                </td>
                <td>{findingTime(finding)}</td>
                <td>
                  <ExchangeSummary finding={finding} />
                </td>
                <td>
                  <LedgerSummary finding={finding} />
                </td>
                <td className="text-end">
                  <Amount value={finding.estimated_impact_usd} kind="usd" />
                </td>
                <td>
                  <FindingStatusLabel finding={finding} />
                </td>
                <td>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={expanded}
                    aria-controls={expanded ? detailId : undefined}
                    onClick={() => {
                      toggleOpen(finding.fingerprint);
                    }}
                  >
                    {t("reconcile.findings.details")}
                    <ChevronDown
                      aria-hidden="true"
                      className={expanded ? "rotate-180" : undefined}
                    />
                  </Button>
                </td>
              </tr>
              {expanded ? (
                <tr id={detailId} className="finding-detail-row">
                  <td colSpan={findingColumnCount}>
                    <FindingDetail
                      finding={finding}
                      busy={busy}
                      onPropose={() => {
                        onPropose(finding);
                      }}
                      onResolve={() => {
                        onResolve(finding);
                      }}
                      onReopen={() => {
                        onReopen(finding);
                      }}
                    />
                  </td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </TableRegion>
  );
}
