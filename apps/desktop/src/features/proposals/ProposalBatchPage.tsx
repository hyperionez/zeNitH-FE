import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { TableSkeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { StatusLabel } from "@/components/StatusLabel";
import { formatDateTime, formatList } from "@/lib/format";
import {
  proposalBatchQueryOptions,
  proposalPreviewQueryOptions,
  useApproveProposalBatch,
  useRejectProposalBatch,
  type ProposalBatchDto,
  type ProposalItemDto,
  type ProposalItemErrorDto,
} from "./api";
import { BatchPreviewCard } from "./BatchPreviewCard";
import { DecisionLine } from "./DecisionLine";
import {
  draftPageSize,
  DraftTable,
  editButtonId,
  hasIssue,
} from "./DraftTable";
import { EditDraftDialog } from "./EditDraftDialog";
import { batchTitle, isFromModel, sourceLabel, typeCounts } from "./labels";
import { Rationale } from "./Rationale";

const routeApi = getRouteApi("/proposals/$batchId");

const noErrors = new Map<number, ProposalItemErrorDto>();

function BatchReview({ batch }: { batch: ProposalBatchDto }) {
  const { t } = useTranslation();
  const id = useId();
  const search = routeApi.useSearch();
  const navigate = routeApi.useNavigate();
  const pending = batch.status === "pending";
  const preview = useQuery({
    ...proposalPreviewQueryOptions(batch.batch_id),
    enabled: pending,
  });
  const approve = useApproveProposalBatch(batch.batch_id);
  const reject = useRejectProposalBatch(batch.batch_id);
  const approveRef = useRef<HTMLDialogElement>(null);
  const queryClient = useQueryClient();
  const rejectRef = useRef<HTMLDialogElement>(null);
  const focusOrd = useRef<number | null>(null);
  const [editing, setEditing] = useState<ProposalItemDto | null>(null);
  const [locked, setLocked] = useState(false);
  const errors = pending
    ? new Map(
        (preview.data?.item_errors ?? []).map((itemError) => [
          itemError.batch_ord,
          itemError,
        ]),
      )
    : noErrors;
  const reversed = batch.items.flatMap((item) =>
    item.reverses_seq === null ? [] : [`#${String(item.reverses_seq)}`],
  );
  const approveBody = [
    t("proposals.approveBody", {
      count: batch.item_count,
      types: formatList(typeCounts(t, batch.items)),
    }),
    reversed.length === 0
      ? ""
      : t("proposals.approveReversal", { seqs: formatList(reversed) }),
  ]
    .filter(Boolean)
    .join(" ");

  function focusPendingEdit() {
    if (focusOrd.current === null) {
      return;
    }
    const button = document.getElementById(editButtonId(id, focusOrd.current));
    if (button !== null) {
      focusOrd.current = null;
      button.focus();
    }
  }

  useEffect(focusPendingEdit);

  function decisionFailed(
    error: unknown,
    fallback: string,
    rejectedTitle?: string,
  ) {
    const kind = errorKind(error);
    if (kind === "proposal_conflict") {
      notify({ tone: "info", title: t("proposals.conflict") });
      return;
    }
    if (kind === "rejected" && rejectedTitle !== undefined) {
      notify({ tone: "error", title: rejectedTitle });
      return;
    }
    if (kind === "tampered") {
      setLocked(true);
    }
    notify({
      tone: "error",
      title: fallback,
      description: t(errorMessageKey(error)),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t("proposals.breadcrumb")} className="text-sm">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link
              to="/proposals"
              search={{ status: "pending" }}
              className="text-link underline underline-offset-4"
            >
              {t("nav.proposals")}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page">
            {sourceLabel(t, batch.source)} · {formatDateTime(batch.created_at)}
          </li>
        </ol>
      </nav>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)] lg:items-start">
        <section
          aria-labelledby={`${id}-title`}
          className="order-2 flex flex-col gap-3 text-sm lg:order-1"
        >
          <header className="flex flex-wrap items-start justify-between gap-2">
            <h2 id={`${id}-title`} className="text-base font-medium">
              {batchTitle(t, batch)}
            </h2>
            <StatusLabel status={batch.status} />
          </header>
          <p className="text-muted-foreground">
            {t("proposals.createdAt", {
              date: formatDateTime(batch.created_at),
            })}
            {batch.updated_at > batch.created_at
              ? ` · ${t("proposals.updatedAt", { date: formatDateTime(batch.updated_at) })}`
              : ""}
          </p>
          {batch.rationale.trim() === "" ? null : (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-medium text-muted-foreground">
                {t(
                  batch.source === "proposal:reconciliation"
                    ? "proposals.rationaleReconciliation"
                    : isFromModel(batch.source)
                      ? "proposals.rationaleAssistant"
                      : "proposals.rationaleImport",
                )}
              </p>
              <Rationale text={batch.rationale} />
            </div>
          )}
          <DraftTable
            items={batch.items}
            errors={errors}
            editable={pending}
            page={search.page}
            issuesOnly={search.issues}
            editPrefix={id}
            onPage={(page) => {
              void navigate({ search: (previous) => ({ ...previous, page }) });
            }}
            onIssuesOnly={(issues) => {
              void navigate({ search: { issues, page: 1 } });
            }}
            onEdit={setEditing}
          />
        </section>
        <div className="order-1 lg:order-2">
          {pending ? (
            <BatchPreviewCard
              preview={preview.data}
              loading={preview.isFetching}
              error={preview.error}
              count={batch.item_count}
              approving={approve.isPending}
              rejecting={reject.isPending}
              locked={locked}
              onRetry={() => {
                void preview.refetch();
              }}
              onApprove={() => {
                void preview.refetch().then((result) => {
                  if (!result.isError && result.data?.valid === true) {
                    approveRef.current?.showModal();
                    return;
                  }
                  if (errorKind(result.error) === "proposal_conflict") {
                    for (const queryKey of [
                      ["proposals", "batch", batch.batch_id],
                      ["proposals", "list"],
                      ["proposals", "pending-count"],
                    ]) {
                      void queryClient.invalidateQueries({ queryKey });
                    }
                  }
                });
              }}
              onReject={() => rejectRef.current?.showModal()}
              onShowRow={(ord) => {
                const shown = search.issues
                  ? batch.items.filter((item) => hasIssue(item, errors))
                  : batch.items;
                const index = shown.findIndex((item) => item.batch_ord === ord);
                focusOrd.current = ord;
                void navigate({
                  search: (previous) => ({
                    ...previous,
                    page: Math.floor(Math.max(index, 0) / draftPageSize) + 1,
                  }),
                }).then(focusPendingEdit);
              }}
            />
          ) : (
            <article className="flex flex-col gap-2 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">
              <StatusLabel status={batch.status} />
              <DecisionLine batch={batch} />
            </article>
          )}
        </div>
      </div>
      {editing === null ? null : (
        <EditDraftDialog
          key={editing.id}
          item={editing}
          onClosed={() => {
            focusOrd.current = editing.batch_ord;
            setEditing(null);
          }}
        />
      )}
      <ConfirmDialog
        ref={approveRef}
        title={t("proposals.approveTitle", { count: batch.item_count })}
        body={approveBody}
        confirmLabel={t("proposals.approveConfirm")}
        busy={approve.isPending}
        onConfirm={() => {
          if (approve.isPending) {
            return;
          }
          approve.mutate(undefined, {
            onSuccess: (result) => {
              notify({
                tone: "success",
                title: t("proposals.approved", {
                  count: result.resulting_seqs.length,
                }),
              });
            },
            onError: (error) => {
              decisionFailed(
                error,
                t("proposals.approveFailed"),
                t("proposals.approveRejected"),
              );
            },
          });
        }}
      />
      <ConfirmDialog
        ref={rejectRef}
        title={t("proposals.rejectTitle")}
        body={t("proposals.rejectBody")}
        confirmLabel={t("proposals.reject")}
        busy={reject.isPending}
        onConfirm={() => {
          if (reject.isPending) {
            return;
          }
          reject.mutate(undefined, {
            onSuccess: () => {
              notify({ tone: "success", title: t("proposals.rejected") });
              void navigate({
                to: "/proposals",
                search: { status: "pending" },
              });
            },
            onError: (error) => {
              decisionFailed(error, t("proposals.rejectFailed"));
            },
          });
        }}
      />
    </div>
  );
}

export function ProposalBatchPage() {
  const { batchId } = routeApi.useParams();
  const batch = useQuery(proposalBatchQueryOptions(batchId));
  return (
    <QueryState
      data={batch.data}
      isPending={batch.isPending}
      error={batch.error}
      failureReason={batch.failureReason}
      failureCount={batch.failureCount}
      skeleton={<TableSkeleton columns={8} rows={5} />}
    >
      {(data) => <BatchReview batch={data} />}
    </QueryState>
  );
}
