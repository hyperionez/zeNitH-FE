import { useId, useRef } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { FileSpreadsheet, ImageUp, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DialogOpener } from "@/components/events/RecordEventDialog";
import { SegmentedChoice } from "@/components/charts";
import { useSpotlight } from "@/components/useSpotlight";
import { NavCount } from "@/components/NavCount";
import { Skeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { StatusLabel } from "@/components/StatusLabel";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import {
  pendingProposalCountQueryOptions,
  proposalListQueryOptions,
  type ProposalBatchDto,
} from "./api";
import { assetSummary, batchTitle, typeCounts } from "./labels";
import { DecisionLine } from "./DecisionLine";
import { ImportCsvDialog, ImportScreenshotDialog } from "./ImportDialogs";
import { Rationale } from "./Rationale";
import { proposalStatusFilters, type ProposalStatusFilter } from "./search";

const routeApi = getRouteApi("/proposals");

function CardSkeletons() {
  return (
    <div className="masonry-columns proposal-columns">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex flex-col gap-2 zenith-card p-4">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="w-64" />
          <Skeleton className="w-24" />
        </div>
      ))}
    </div>
  );
}

function BatchCard({ batch }: { batch: ProposalBatchDto }) {
  const { t } = useTranslation();
  const id = useId();
  const pending = batch.status === "pending";
  const assets = assetSummary(t, batch.items);
  const spotlight = useSpotlight();
  return (
    <article
      aria-labelledby={`${id}-title`}
      onPointerMove={spotlight}
      className="zenith-card zenith-card--spotlight flex flex-col gap-2 p-4 text-sm"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={`${id}-title`} className="text-base font-medium">
          {batchTitle(t, batch)}
        </h2>
        <StatusLabel status={batch.status} />
      </header>
      <p className="text-muted-foreground">
        <time dateTime={batch.created_at}>
          {formatDateTime(batch.created_at)}
        </time>
      </p>
      <p>
        {[...typeCounts(t, batch.items), assets].filter(Boolean).join(" · ")}
      </p>
      <Rationale text={batch.rationale} clamp />
      {batch.warning_count > 0 ? (
        <p className="flex items-center gap-1">
          <TriangleAlert aria-hidden="true" className="size-4 text-caution" />
          {t("proposals.warningCount", { count: batch.warning_count })}
        </p>
      ) : null}
      <DecisionLine batch={batch} />
      <footer className="flex justify-end">
        <Link
          to="/proposals/$batchId"
          params={{ batchId: batch.batch_id }}
          aria-describedby={`${id}-title`}
          className="text-link underline underline-offset-4"
        >
          {t(pending ? "proposals.review" : "proposals.view")}
        </Link>
      </footer>
    </article>
  );
}

function ImportButtons({
  onCsv,
  onScreenshot,
}: {
  onCsv: () => void;
  onScreenshot: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={onCsv}>
        <FileSpreadsheet aria-hidden="true" />
        {t("dock.importCsv")}
      </Button>
      <Button type="button" variant="outline" onClick={onScreenshot}>
        <ImageUp aria-hidden="true" />
        {t("dock.importScreenshot")}
      </Button>
    </div>
  );
}

function EmptyState({
  status,
  onCsv,
  onScreenshot,
}: {
  status: ProposalStatusFilter;
  onCsv: () => void;
  onScreenshot: () => void;
}) {
  const { t } = useTranslation();
  if (status !== "pending") {
    return (
      <p className="text-muted-foreground">{t(`proposals.empty.${status}`)}</p>
    );
  }
  return (
    <section className="flex flex-col items-start gap-2 zenith-card p-4 text-sm">
      <h2 className="text-base font-medium">
        {t("proposals.empty.pendingTitle")}
      </h2>
      <p className="text-muted-foreground">
        {t("proposals.empty.pendingBody")}
      </p>
      <ImportButtons onCsv={onCsv} onScreenshot={onScreenshot} />
      <Link to="/assistant" className="text-link underline underline-offset-4">
        {t("proposals.empty.askAssistant")}
      </Link>
    </section>
  );
}

export function ProposalsPage() {
  const { t } = useTranslation();
  const { status } = routeApi.useSearch();
  const navigate = routeApi.useNavigate();
  const list = useInfiniteQuery(proposalListQueryOptions(status));
  const pendingCount = useQuery(pendingProposalCountQueryOptions).data ?? 0;
  const csvDialog = useRef<DialogOpener>(null);
  const screenshotDialog = useRef<DialogOpener>(null);
  const openCsv = () => {
    csvDialog.current?.open();
  };
  const openScreenshot = () => {
    screenshotDialog.current?.open();
  };
  const options = proposalStatusFilters.map((filter) => ({
    value: filter,
    label:
      filter === "pending" && pendingCount > 0 ? (
        <>
          {t("proposals.filters.pending")}
          <NavCount count={pendingCount} />
          <span className="sr-only">, {pendingCount}</span>
        </>
      ) : (
        t(`proposals.filters.${filter}`)
      ),
  }));

  return (
    <div className="flex flex-col gap-4">
      <search className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedChoice
          legend={t("proposals.filterLegend")}
          options={options}
          value={status}
          onChange={(next) => {
            void navigate({ search: { status: next } });
          }}
        />
        <ImportButtons onCsv={openCsv} onScreenshot={openScreenshot} />
      </search>
      <QueryState
        data={list.data}
        isPending={list.isPending}
        error={list.error}
        failureReason={list.failureReason}
        failureCount={list.failureCount}
        skeleton={<CardSkeletons />}
      >
        {(data) => {
          const batches = data.pages.flatMap((page) => page.batches);
          if (batches.length === 0) {
            return (
              <EmptyState
                status={status}
                onCsv={openCsv}
                onScreenshot={openScreenshot}
              />
            );
          }
          return (
            <div className="flex flex-col gap-3">
              <div className="masonry-columns proposal-columns">
                {batches.map((batch) => (
                  <BatchCard key={batch.batch_id} batch={batch} />
                ))}
              </div>
              {list.hasNextPage ? (
                <Button
                  type="button"
                  variant="outline"
                  className="self-center"
                  disabled={list.isFetchingNextPage}
                  onClick={() => {
                    void list.fetchNextPage();
                  }}
                >
                  {t("proposals.loadMore")}
                </Button>
              ) : null}
            </div>
          );
        }}
      </QueryState>
      <ImportCsvDialog ref={csvDialog} />
      <ImportScreenshotDialog ref={screenshotDialog} />
    </div>
  );
}
