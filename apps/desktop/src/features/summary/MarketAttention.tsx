import { useId, useRef, useState, type SubmitEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatPrice } from "@/lib/format";
import {
  previewSourceClosesQueryOptions,
  useAcceptPriceJump,
  useSetCoinId,
  type CoinCandidateDto,
} from "./api";
import type { MarketRefreshDto } from "./types";

const previewHours = 6;
const hourMs = 3_600_000;

function Notice({
  text,
  action,
  onAction,
}: {
  text: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm">
      <Info className="size-4 shrink-0 text-link" />
      <span className="flex-1">{text}</span>
      <Button type="button" variant="outline" size="sm" onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

function CoinIdNotice({
  asset,
  candidates,
  onSaved,
}: {
  asset: string;
  candidates: CoinCandidateDto[];
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const save = useSetCoinId();
  const [failed, setFailed] = useState(false);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const coinId = new FormData(event.currentTarget).get("coin-id");
    if (typeof coinId !== "string") {
      return;
    }
    setFailed(false);
    save.mutate(
      { asset, coinId },
      {
        onSuccess: () => {
          dialogRef.current?.close();
          onSaved();
        },
        onError: () => {
          setFailed(true);
        },
      },
    );
  }

  return (
    <li>
      <Notice
        text={t("summary.attention.coinId", { asset })}
        action={t("summary.attention.chooseCoin")}
        onAction={() => {
          setFailed(false);
          dialogRef.current?.showModal();
        }}
      />
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onClose={(event) => {
          if (isOwnEvent(event)) {
            event.currentTarget.returnValue = "";
          }
        }}
        className={`${dialogClass} w-[min(30rem,calc(100%-2rem))]`}
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t("summary.attention.coinIdTitle", { asset })}
          </h2>
          <p id={`${id}-body`}>{t("summary.attention.coinIdBody")}</p>
          {candidates.length === 0 ? (
            <p className="text-muted-foreground">
              {t("summary.attention.noCandidates")}
            </p>
          ) : (
            <fieldset className="flex flex-col gap-1">
              <legend className="sr-only">
                {t("summary.attention.coinIdTitle", { asset })}
              </legend>
              {candidates.map((candidate) => (
                <label
                  key={candidate.id}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 has-checked:bg-accent has-checked:font-medium"
                >
                  <input
                    type="radio"
                    name="coin-id"
                    value={candidate.id}
                    required
                    className="size-4 accent-(--link)"
                  />
                  <span className="flex flex-col">
                    {candidate.name} ({candidate.symbol.toUpperCase()})
                    <span className="font-mono text-xs text-muted-foreground">
                      {candidate.id}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {failed ? (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-destructive"
            >
              <CircleAlert className="size-4" />
              {t("summary.attention.saveFailed")}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              ref={markAutofocus}
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              {t("events.confirm.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={save.isPending || candidates.length === 0}
            >
              {t("summary.attention.saveCoin")}
            </Button>
          </div>
        </form>
      </dialog>
    </li>
  );
}

function SourceCloses({ asset, hour }: { asset: string; hour: string }) {
  const { t } = useTranslation();
  const from = new Date(Date.parse(hour) - previewHours * hourMs).toISOString();
  const preview = useQuery(previewSourceClosesQueryOptions(asset, from, hour));
  if (preview.data?.status !== "found" || preview.data.closes.length === 0) {
    return null;
  }
  return (
    <TableRegion
      caption={t("summary.attention.sourceCloses", {
        source: preview.data.source,
      })}
      className="max-h-56 [&_td]:text-end [&_td]:tabular-nums"
    >
      <thead>
        <tr>
          <th scope="col">{t("summary.attention.hour")}</th>
          <th scope="col" className="text-end">
            {t("summary.attention.close")}
          </th>
        </tr>
      </thead>
      <tbody>
        {preview.data.closes.map((close) => (
          <tr key={close.hour}>
            <th scope="row" className="font-normal">
              {formatDateTime(close.hour)}
            </th>
            <td>{formatPrice(close.close)}</td>
          </tr>
        ))}
      </tbody>
    </TableRegion>
  );
}

function JumpNotice({
  asset,
  hour,
  previousClose,
  candidateClose,
  onDone,
}: {
  asset: string;
  hour: string;
  previousClose: string;
  candidateClose: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const accept = useAcceptPriceJump();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <li>
      <Notice
        text={t("summary.attention.jump", { asset })}
        action={t("summary.attention.review")}
        onAction={() => {
          setFailed(false);
          setOpen(true);
          dialogRef.current?.showModal();
        }}
      />
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onClose={(event) => {
          if (isOwnEvent(event)) {
            event.currentTarget.returnValue = "";
            setOpen(false);
          }
        }}
        className={`${dialogClass} w-[min(32rem,calc(100%-2rem))]`}
      >
        <div className="flex flex-col gap-4">
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t("summary.attention.jumpTitle", { asset })}
          </h2>
          <p id={`${id}-body`}>{t("summary.attention.jumpWhy")}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">
              {t("summary.attention.hour")}
            </dt>
            <dd>{formatDateTime(hour)}</dd>
            <dt className="text-muted-foreground">
              {t("summary.attention.previousClose")}
            </dt>
            <dd className="tabular-nums">{formatPrice(previousClose)}</dd>
            <dt className="text-muted-foreground">
              {t("summary.attention.candidateClose")}
            </dt>
            <dd className="tabular-nums">{formatPrice(candidateClose)}</dd>
          </dl>
          {open ? <SourceCloses asset={asset} hour={hour} /> : null}
          {failed ? (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-destructive"
            >
              <CircleAlert className="size-4" />
              {t("summary.attention.acceptFailed")}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              ref={markAutofocus}
              type="button"
              variant="outline"
              onClick={() => {
                dialogRef.current?.close();
                onDone();
              }}
            >
              {t("summary.attention.keep")}
            </Button>
            <Button
              type="button"
              disabled={accept.isPending}
              onClick={() => {
                setFailed(false);
                accept.mutate(
                  { asset, hour, expectedClose: candidateClose },
                  {
                    onSuccess: () => {
                      dialogRef.current?.close();
                      onDone();
                    },
                    onError: () => {
                      setFailed(true);
                    },
                  },
                );
              }}
            >
              {t("summary.attention.accept")}
            </Button>
          </div>
        </div>
      </dialog>
    </li>
  );
}

export function MarketAttention({
  report,
  relevant,
  onRefresh,
}: {
  report?: MarketRefreshDto;
  relevant: ReadonlySet<string>;
  onRefresh: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const items = (report?.prices ?? []).flatMap((entry) => {
    const { outcome, asset } = entry;
    if (outcome.status === "needs_coin_id" && relevant.has(asset)) {
      return [
        <CoinIdNotice
          key={`coin-${asset}`}
          asset={asset}
          candidates={outcome.candidates}
          onSaved={onRefresh}
        />,
      ];
    }
    const key = `jump-${asset}-${outcome.status === "jump_needs_confirmation" ? outcome.hour : ""}`;
    if (
      outcome.status === "jump_needs_confirmation" &&
      relevant.has(asset) &&
      !done.has(key)
    ) {
      return [
        <JumpNotice
          key={key}
          asset={asset}
          hour={outcome.hour}
          previousClose={outcome.previous_close}
          candidateClose={outcome.candidate_close}
          onDone={() => {
            setDone((previous) => new Set([...previous, key]));
          }}
        />,
      ];
    }
    return [];
  });
  if (items.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="sr-only">
        {t("summary.attention.title")}
      </h2>
      <ul className="flex flex-col gap-2">{items}</ul>
    </section>
  );
}
