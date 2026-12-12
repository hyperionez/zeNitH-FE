import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import {
  useCreateReconciliationProposals,
  useReopenFinding,
  type ReconciliationFindingDto,
} from "./api";
import { FindingFilters } from "./FindingFilters";
import { FindingsTable, findingRowId } from "./FindingsTable";
import { ResolveDialog, type ResolveDialogOpener } from "./ResolveDialog";
import { hasActiveFilters, type ReconcileSearch } from "./search";
import { SelectionBar } from "./SelectionBar";

export const maxProposalFindings = 50;

export interface FindingPages {
  findings: ReconciliationFindingDto[];
  filteredCount: number;
  resolvedCount: number;
  hasNextPage: boolean;
  loadingMore: boolean;
  loadMoreFailed: boolean;
  loadMore: () => Promise<{ hasNextPage: boolean }>;
}

export function FindingsSection({
  search,
  pages,
  onSearch,
}: {
  search: ReconcileSearch;
  pages: FindingPages;
  onSearch: (next: ReconcileSearch) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const titleId = `${id}-title`;
  const resolveRef = useRef<ResolveDialogOpener>(null);
  const pendingFocus = useRef<string | null>(null);
  const pendingLoadFocus = useRef<{
    lastKnown: string | undefined;
    firstNew: number;
  } | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const create = useCreateReconciliationProposals();
  const reopen = useReopenFinding();
  const { findings } = pages;
  const proposable = findings.filter((finding) => finding.proposable);
  const selected = new Set(
    proposable
      .map((finding) => finding.fingerprint)
      .filter((fingerprint) => chosen.has(fingerprint)),
  );
  const full = selected.size >= maxProposalFindings;
  const filtered = hasActiveFilters(search);

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) {
      return;
    }
    pendingFocus.current = null;
    const row =
      target === "" ? null : document.getElementById(findingRowId(id, target));
    (row ?? document.getElementById(titleId))?.focus();
  }, [findings, id, titleId]);

  useEffect(() => {
    const pending = pendingLoadFocus.current;
    if (pending === null) {
      return;
    }
    const samePrefix =
      pending.firstNew === 0 ||
      findings.at(pending.firstNew - 1)?.fingerprint === pending.lastKnown;
    if (samePrefix && findings.length <= pending.firstNew) {
      return;
    }
    pendingLoadFocus.current = null;
    if (!samePrefix || pages.hasNextPage) {
      return;
    }
    Array.from(document.querySelectorAll<HTMLElement>("tr[data-fingerprint]"))
      .at(pending.firstNew)
      ?.focus();
  }, [findings, pages.hasNextPage]);

  function toggle(finding: ReconciliationFindingDto, checked: boolean) {
    const next = new Set(selected);
    if (!checked) {
      next.delete(finding.fingerprint);
    } else if (finding.proposable && next.size < maxProposalFindings) {
      next.add(finding.fingerprint);
    }
    setChosen(next);
  }

  function toggleAll(checked: boolean) {
    if (!checked) {
      setChosen(new Set());
      return;
    }
    const next = new Set(selected);
    for (const finding of proposable) {
      if (next.size >= maxProposalFindings) {
        break;
      }
      next.add(finding.fingerprint);
    }
    setChosen(next);
  }

  function propose(fingerprints: string[]) {
    const allowed = new Set(proposable.map((finding) => finding.fingerprint));
    const sent = fingerprints
      .filter((fingerprint) => allowed.has(fingerprint))
      .slice(0, maxProposalFindings);
    if (sent.length === 0 || create.isPending) {
      return;
    }
    create.mutate(sent, {
      onSuccess: (batch) => {
        setChosen(new Set());
        notify({
          tone: "success",
          title: t("reconcile.selection.created", { count: sent.length }),
        });
        void navigate({
          to: "/proposals/$batchId",
          params: { batchId: batch.batch_id },
        });
      },
      onError: (error) => {
        notify(
          errorKind(error) === "proposal_conflict"
            ? { tone: "error", title: t("reconcile.findings.conflict") }
            : {
                tone: "error",
                title: t("reconcile.selection.failed"),
                description: t(errorMessageKey(error)),
              },
        );
      },
    });
  }

  function reopenFinding(finding: ReconciliationFindingDto) {
    reopen.mutate(finding.fingerprint, {
      onSuccess: () => {
        notify({ tone: "success", title: t("reconcile.findings.reopened") });
      },
      onError: (error) => {
        notify({
          tone: "error",
          title: t("reconcile.findings.reopenFailed"),
          description: t(errorMessageKey(error)),
        });
      },
    });
  }

  function resolved(finding: ReconciliationFindingDto) {
    if (search.resolved === true) {
      return;
    }
    const index = findings.findIndex(
      (known) => known.fingerprint === finding.fingerprint,
    );
    const next =
      findings.at(index + 1) ??
      (index > 0 ? findings.at(index - 1) : undefined);
    pendingFocus.current = next?.fingerprint ?? "";
  }

  function loadMore() {
    if (pages.loadingMore) {
      return;
    }
    pendingLoadFocus.current = {
      lastKnown: findings.at(-1)?.fingerprint,
      firstNew: findings.length,
    };
    void pages.loadMore();
  }

  return (
    <article
      aria-labelledby={titleId}
      className="findings-card flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10"
    >
      <h2
        id={titleId}
        tabIndex={-1}
        className="text-base font-medium text-balance"
      >
        {t("reconcile.findings.title")}
      </h2>
      <FindingFilters
        search={search}
        onChange={(next) => {
          setChosen(new Set());
          onSearch(next);
        }}
      />
      {findings.length === 0 ? (
        filtered ? (
          <div className="flex flex-col items-start gap-2">
            <p>{t("reconcile.findings.noMatch")}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onSearch({});
              }}
            >
              {t("reconcile.filters.reset")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p className="flex items-center gap-1.5">
              <CircleCheck
                aria-hidden="true"
                className="size-5 shrink-0 text-gain"
              />
              {t("reconcile.allMatched")}
            </p>
            {pages.resolvedCount > 0 ? (
              <Link
                to="/reconcile"
                search={{ resolved: true }}
                className="text-link underline underline-offset-4"
              >
                {t("reconcile.findings.showResolved", {
                  count: pages.resolvedCount,
                })}
              </Link>
            ) : null}
          </div>
        )
      ) : (
        <>
          <FindingsTable
            findings={findings}
            rowPrefix={id}
            selected={selected}
            full={full}
            busy={create.isPending || reopen.isPending}
            onToggle={toggle}
            onToggleAll={toggleAll}
            onPropose={(finding) => {
              propose([finding.fingerprint]);
            }}
            onResolve={(finding) => resolveRef.current?.open(finding)}
            onReopen={reopenFinding}
          />
          {pages.loadingMore ? (
            <div aria-hidden="true" className="flex flex-col gap-2">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-8" />
              ))}
            </div>
          ) : null}
          {pages.loadMoreFailed ? (
            <p
              role="alert"
              className="flex items-center gap-1 text-destructive"
            >
              <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
              {t("reconcile.findings.loadMoreFailed")}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-muted-foreground tabular-nums">
              {t("reconcile.findings.showing", {
                shown: findings.length,
                total: pages.filteredCount,
              })}
            </p>
            {pages.hasNextPage ? (
              <Button
                type="button"
                variant="outline"
                aria-disabled={pages.loadingMore}
                onClick={loadMore}
              >
                {pages.loadingMore
                  ? t("reconcile.findings.loadingMore")
                  : pages.loadMoreFailed
                    ? t("reconcile.findings.retryLoadMore")
                    : t("reconcile.findings.loadMore")}
              </Button>
            ) : null}
          </div>
        </>
      )}
      <SelectionBar
        count={selected.size}
        full={full}
        creating={create.isPending}
        onCreate={() => {
          propose([...selected]);
        }}
        onClear={() => {
          setChosen(new Set());
        }}
      />
      <ResolveDialog ref={resolveRef} onResolved={resolved} />
    </article>
  );
}
