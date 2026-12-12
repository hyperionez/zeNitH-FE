import { useRef } from "react";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import { Skeleton, TableSkeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { diffQueryOptions } from "./api";
import { CoverageCard } from "./CoverageCard";
import { FindingsSection } from "./FindingsSection";
import { hasActiveFilters, toFindingFilters } from "./search";
import { SourcesCard } from "./SourcesCard";
import {
  StatementImportDialog,
  type StatementImportOpener,
} from "./StatementImportDialog";
import { SummaryStrip } from "./SummaryStrip";
import { SyncDialog, type SyncDialogOpener } from "./SyncDialog";
import { useBybitSync } from "./useBybitSync";
import { WalletDeltaTable } from "./WalletDeltaTable";

const reconcileRoute = getRouteApi("/reconcile");

function PageSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 rounded-xl p-4 ring-1 ring-foreground/10">
        <Skeleton className="w-2/3" />
        <Skeleton className="w-1/3" />
      </div>
      <div className="summary-strip">
        {[0, 1, 2, 3, 4, 5].map((metric) => (
          <div key={metric} className="summary-metric flex flex-col gap-2">
            <Skeleton className="w-20" />
            <Skeleton className="h-8 w-16" />
          </div>
        ))}
      </div>
      <TableSkeleton rows={5} columns={9} />
    </div>
  );
}

function TamperedCard({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return (
    <Card role="alert">
      <CardHeader>
        <CardTitle>{t("state.error")}</CardTitle>
        <CardDescription className="flex flex-col items-start gap-2">
          <span>{t(errorMessageKey(error))}</span>
          <Link
            to="/summary"
            className="text-link underline underline-offset-4"
          >
            {t("reconcile.integrityLink")}
          </Link>
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

function EmptyCard({
  demo,
  onImport,
}: {
  demo: boolean;
  onImport: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("reconcile.empty")}</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-3">
          {demo ? null : (
            <Link
              to="/settings"
              search={{ section: "exchange" }}
              className="text-link underline underline-offset-4"
            >
              {t("reconcile.connectBybit")}
            </Link>
          )}
          <Button type="button" variant="outline" onClick={onImport}>
            {t("reconcile.sources.import")}
          </Button>
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export function ReconcilePage() {
  const search = reconcileRoute.useSearch();
  const navigate = reconcileRoute.useNavigate();
  const diff = useInfiniteQuery({
    ...diffQueryOptions(toFindingFilters(search)),
    placeholderData: keepPreviousData,
  });
  const sync = useBybitSync();
  const syncRef = useRef<SyncDialogOpener>(null);
  const importRef = useRef<StatementImportOpener>(null);
  const status = sync.status;
  const firstPage = diff.data?.pages[0];
  const lastPage = diff.data?.pages.at(-1);
  const ready =
    firstPage === undefined ||
    lastPage === undefined ||
    status.data === undefined
      ? undefined
      : { first: firstPage, last: lastPage, status: status.data };
  const error = diff.error ?? status.error;
  const openImport = () => importRef.current?.open();

  if (errorKind(error) === "tampered") {
    return <TamperedCard error={error} />;
  }

  return (
    <div className="reconcile-page">
      <QueryState
        data={ready}
        isPending={diff.isPending || status.isPending}
        error={error}
        failureReason={diff.failureReason ?? status.failureReason}
        failureCount={Math.max(diff.failureCount, status.failureCount)}
        skeleton={<PageSkeleton />}
      >
        {({ first, last, status: exchange }) => {
          const findings =
            diff.data?.pages.flatMap((page) => page.findings) ?? [];
          const empty =
            first.coverage.fill_count === 0 &&
            first.coverage.wallet_snapshot_at === null &&
            findings.length === 0 &&
            !hasActiveFilters(search);
          return (
            <div className="reconcile-layout">
              <SourcesCard
                status={exchange}
                walletAccounts={first.coverage.wallet_accounts_checked}
                running={sync.running}
                progress={sync.progress}
                retryAt={sync.retryAt}
                onSync={() => syncRef.current?.open()}
                onImport={openImport}
              />
              {empty ? (
                <EmptyCard demo={exchange.demo_blocked} onImport={openImport} />
              ) : (
                <>
                  <SummaryStrip
                    summary={first.summary}
                    coverage={first.coverage}
                  />
                  <div className="reconcile-split">
                    <WalletDeltaTable
                      deltas={first.summary.wallet_deltas}
                      snapshotAt={first.coverage.wallet_snapshot_at}
                      demo={exchange.demo_blocked}
                    />
                    <CoverageCard coverage={first.coverage} />
                  </div>
                  <FindingsSection
                    search={search}
                    pages={{
                      findings,
                      filteredCount: last.filtered_count,
                      resolvedCount: first.summary.resolved_count,
                      hasNextPage: diff.hasNextPage,
                      loadingMore: diff.isFetchingNextPage,
                      loadMoreFailed: diff.isFetchNextPageError,
                      loadMore: () =>
                        diff.fetchNextPage().then((result) => ({
                          hasNextPage: result.hasNextPage,
                        })),
                    }}
                    onSearch={(next) => {
                      void navigate({ search: next, replace: true });
                    }}
                  />
                </>
              )}
            </div>
          );
        }}
      </QueryState>
      {status.data?.demo_blocked === true ? null : (
        <SyncDialog ref={syncRef} onStart={sync.start} />
      )}
      <StatementImportDialog ref={importRef} />
    </div>
  );
}
