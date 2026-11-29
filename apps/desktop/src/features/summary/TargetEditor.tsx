import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import {
  CircleAlert,
  Plus,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { dialogClass, isOwnEvent } from "@/components/dialog";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import { formatPercent } from "@/lib/format";
import { formatScaled, parseScaled } from "@/lib/scaled";
import {
  cashAsset,
  rowsFrom,
  seriesColors,
  targetFrom,
  targetKey,
  targetScale,
  tenthsText,
  type DraftRow,
} from "./allocation";
import { allocationBacktestQueryOptions, useSetTargetAllocation } from "./api";
import { BacktestChart, mergeBacktests } from "@/components/BacktestChart";
import { WindowChoice } from "@/components/charts";
import type {
  BacktestWindowInput,
  TargetAllocation,
  ValuationDto,
} from "./types";

const inputClass =
  "h-9 rounded-lg border border-input bg-transparent px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2";

function percentOf(tenths: number) {
  return formatPercent(tenthsText(tenths));
}

function useSettled(text: string, delay: number) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(text);
    }, delay);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, delay]);
  return settled;
}

function targetErrorMessage(t: TFunction, error: unknown) {
  const kind = errorKind(error);
  const detail = (error as { message?: unknown } | null)?.message;
  const base =
    kind === "invalid_settings"
      ? t("summary.target.invalidTarget")
      : t(errorMessageKey(error));
  return (kind === "invalid_settings" || kind === "invalid_query") &&
    typeof detail === "string"
    ? `${base} (${detail})`
    : base;
}

function WeightBar({
  fraction,
  color,
}: {
  fraction: string | null;
  color: string;
}) {
  if (fraction === null) {
    return <>—</>;
  }
  return (
    <span className="flex items-center justify-end gap-2">
      <span
        aria-hidden="true"
        className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"
      >
        <span
          className="block h-full rounded-full"
          style={{ width: `calc(${fraction} * 100%)`, backgroundColor: color }}
        />
      </span>
      {formatPercent(fraction)}
    </span>
  );
}

function typedTenths(text: string) {
  const tenths = parseScaled(text.replace(",", "."), 1);
  return tenths !== null && tenths >= 0 && tenths <= targetScale
    ? tenths
    : null;
}

function isTypedInvalid(row: DraftRow) {
  return row.text !== undefined && typedTenths(row.text) === null;
}

function DraftRowControls({
  row,
  totalErrorId,
  typedErrorId,
  onSlide,
  onType,
  onTypedBlur,
  onRemove,
}: {
  row: DraftRow;
  totalErrorId?: string;
  typedErrorId: string;
  onSlide: (tenths: number) => void;
  onType: (text: string) => void;
  onTypedBlur: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const typedInvalid = isTypedInvalid(row);
  return (
    <li className="grid grid-cols-[4.5rem_1fr_auto_auto] items-center gap-3">
      <label htmlFor={`${id}-range`} className="font-medium">
        {row.asset}
      </label>
      <input
        id={`${id}-range`}
        type="range"
        min={0}
        max={targetScale}
        step={1}
        value={row.tenths}
        aria-valuetext={percentOf(row.tenths)}
        aria-describedby={totalErrorId}
        onChange={(event) => {
          onSlide(Number(event.currentTarget.value));
        }}
        className="weight-slider focus-visible:outline-2 focus-visible:outline-offset-2"
      />
      <span className="flex items-center gap-1">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={t("summary.target.percentOf", { asset: row.asset })}
          aria-describedby={typedInvalid ? typedErrorId : totalErrorId}
          aria-invalid={typedInvalid}
          value={row.text ?? formatScaled(row.tenths, 1)}
          onChange={(event) => {
            onType(event.currentTarget.value);
          }}
          onBlur={onTypedBlur}
          className={`${inputClass} w-20 text-end tabular-nums aria-invalid:border-2 aria-invalid:border-destructive`}
        />
        <span aria-hidden="true">%</span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("summary.target.remove", { asset: row.asset })}
        onClick={onRemove}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

function Comparison({
  previous,
  draft,
  current,
}: {
  previous: TargetAllocation;
  draft: TargetAllocation;
  current: Map<string, string | null>;
}) {
  const { t } = useTranslation();
  const assets = [
    ...new Set([...Object.keys(draft), ...Object.keys(previous)]),
  ];
  return (
    <TableRegion
      caption={t("summary.target.comparison")}
      className="[&_td]:text-end [&_td]:tabular-nums"
    >
      <thead>
        <tr>
          <th scope="col">{t("summary.holdings.asset")}</th>
          <th scope="col" className="text-end">
            {t("summary.target.previous")}
          </th>
          <th scope="col" className="text-end">
            {t("summary.target.draft")}
          </th>
          <th scope="col" className="text-end">
            {t("summary.target.current")}
          </th>
        </tr>
      </thead>
      <tbody>
        {assets.map((asset) => (
          <tr key={asset}>
            <th scope="row" className="font-normal">
              {asset}
            </th>
            <td>
              <WeightBar
                fraction={previous[asset] ?? null}
                color={seriesColors[1]}
              />
            </td>
            <td>
              <WeightBar
                fraction={draft[asset] ?? null}
                color={seriesColors[2]}
              />
            </td>
            <td>
              <WeightBar
                fraction={current.get(asset) ?? null}
                color={seriesColors[0]}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableRegion>
  );
}

function ComparisonBacktest({
  previous,
  draft,
  open,
  span,
  onSpanChange,
}: {
  previous: TargetAllocation;
  draft: TargetAllocation | null;
  open: boolean;
  span: BacktestWindowInput;
  onSpanChange: (next: BacktestWindowInput) => void;
}) {
  const { t } = useTranslation();
  const settledKey = useSettled(draft === null ? "" : targetKey(draft), 500);
  const settled: TargetAllocation | null =
    settledKey === ""
      ? null
      : Object.fromEntries<string>(
          JSON.parse(settledKey) as [string, string][],
        );
  const hasPrevious = Object.keys(previous).length > 0;
  const draftDiffers =
    settled !== null &&
    Object.keys(settled).length > 0 &&
    settledKey !== targetKey(previous);
  const previousBacktest = useQuery({
    ...allocationBacktestQueryOptions(previous, span),
    enabled: open && hasPrevious,
  });
  const draftBacktest = useQuery({
    ...allocationBacktestQueryOptions(settled ?? {}, span),
    enabled: open && draftDiffers,
  });
  const series = [
    {
      key: "actual",
      label: t("summary.allocation.actual"),
      color: seriesColors[0],
    },
    ...(hasPrevious
      ? [
          {
            key: "previous",
            label: t("summary.target.previous"),
            color: seriesColors[1],
          },
        ]
      : []),
    ...(draftDiffers
      ? [
          {
            key: "draft",
            label: t("summary.target.draft"),
            color: seriesColors[2],
          },
        ]
      : []),
  ];
  const waiting =
    (hasPrevious && previousBacktest.data === undefined) ||
    (draftDiffers && draftBacktest.data === undefined);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-medium">
          {t("summary.allocation.backtest.title")}
        </h3>
        <WindowChoice value={span} onChange={onSpanChange} />
      </div>
      {!hasPrevious && !draftDiffers ? (
        <p className="text-muted-foreground">
          {t("summary.allocation.noTarget")}
        </p>
      ) : waiting ? (
        <p className="text-muted-foreground">{t("state.loading")}</p>
      ) : (
        <BacktestChart
          title={t("summary.allocation.backtest.title")}
          rows={mergeBacktests([
            {
              key: "previous",
              backtest: previousBacktest.data,
              actual: hasPrevious,
            },
            {
              key: "draft",
              backtest: draftBacktest.data,
              actual: !hasPrevious,
            },
          ])}
          series={series}
          partialDays={
            (hasPrevious ? previousBacktest.data : draftBacktest.data)
              ?.partial_days ?? 0
          }
        />
      )}
    </section>
  );
}

export function TargetEditor({
  stored,
  valuation,
  span,
  onSpanChange,
}: {
  stored: TargetAllocation;
  valuation: ValuationDto;
  span: BacktestWindowInput;
  onSpanChange: (next: BacktestWindowInput) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const discardRef = useRef<HTMLButtonElement>(null);
  const closeAllowed = useRef(false);
  const save = useSetTargetAllocation();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [armed, setArmed] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [symbol, setSymbol] = useState("");
  const [addError, setAddError] = useState<"empty" | "duplicate" | null>(null);

  useEffect(() => {
    if (armed) {
      discardRef.current?.focus();
    }
  }, [armed]);

  const total = rows.reduce((sum, row) => sum + row.tenths, 0);
  const remainder = targetScale - total;
  const overTotal = remainder < 0;
  const typedInvalidRows = rows.filter(isTypedInvalid);
  const valid = !overTotal && typedInvalidRows.length === 0;
  const draft = targetFrom(rows);
  const changed = targetKey(draft) !== targetKey(stored);
  const current = new Map(
    valuation.drift.map((entry) => [entry.asset, entry.current_weight]),
  );
  const available = [
    ...valuation.holdings.map((holding) => holding.asset),
    cashAsset,
  ].filter((asset) => !rows.some((row) => row.asset === asset));
  const totalErrorId = overTotal ? `${id}-invalid` : undefined;
  const typedErrorId = (asset: string) => `${id}-typed-${asset}`;

  function replaceRow(asset: string, next: (row: DraftRow) => DraftRow) {
    update(rows.map((row) => (row.asset === asset ? next(row) : row)));
  }

  function update(next: DraftRow[]) {
    setRows(next);
    setArmed(false);
    setSaveError(null);
  }

  function closeNow() {
    const dialog = dialogRef.current;
    if (dialog?.open === true) {
      closeAllowed.current = true;
      dialog.close();
    }
  }

  function persist() {
    save.mutate(draft, {
      onSuccess: () => {
        closeNow();
        setOpen(false);
        notify({ tone: "success", title: t("summary.target.saved") });
      },
      onError: (error) => {
        setSaveError(error);
        const dialog = dialogRef.current;
        if (dialog !== null && !dialog.open) {
          setOpen(true);
          dialog.showModal();
          notify({ tone: "error", title: t("summary.target.saveFailed") });
        }
      },
    });
  }

  function add() {
    const asset = symbol.trim();
    if (asset === "") {
      setAddError("empty");
      return;
    }
    if (rows.some((row) => row.asset === asset)) {
      setAddError("duplicate");
      return;
    }
    setAddError(null);
    setSymbol("");
    update([...rows, { asset, tenths: 0 }]);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setRows(rowsFrom(stored));
          setArmed(false);
          setSaveError(null);
          setAddError(null);
          setSymbol("");
          setOpen(true);
          closeAllowed.current = false;
          dialogRef.current?.showModal();
        }}
      >
        <SlidersHorizontal />
        {t("summary.target.open")}
      </Button>
      <dialog
        ref={dialogRef}
        closedby="closerequest"
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          if (!isOwnEvent(event)) {
            return;
          }
          if (save.isPending) {
            event.preventDefault();
          } else if (!valid) {
            if (armed) {
              closeAllowed.current = true;
            } else {
              event.preventDefault();
              setArmed(true);
            }
          } else if (!changed) {
            closeAllowed.current = true;
          } else {
            event.preventDefault();
            persist();
          }
        }}
        onClose={(event) => {
          if (!isOwnEvent(event)) {
            return;
          }
          event.currentTarget.returnValue = "";
          const allowed = closeAllowed.current;
          closeAllowed.current = false;
          setArmed(false);
          if (!allowed && changed && valid && !save.isPending) {
            persist();
            return;
          }
          if (!save.isPending) {
            setOpen(false);
          }
        }}
        className={`${dialogClass} max-h-[calc(100dvh-2rem)] w-[min(64rem,calc(100%-2rem))] overflow-y-auto`}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t("summary.target.title")}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("summary.target.close")}
            disabled={save.isPending}
            onClick={() => dialogRef.current?.requestClose()}
          >
            <X />
          </Button>
        </div>
        <p className="mb-4 text-muted-foreground">{t("summary.target.hint")}</p>
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            {rows.length === 0 ? (
              <p className="text-muted-foreground">
                {t("summary.target.empty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {rows.map((row) => (
                  <DraftRowControls
                    key={row.asset}
                    row={row}
                    totalErrorId={totalErrorId}
                    typedErrorId={typedErrorId(row.asset)}
                    onSlide={(tenths) => {
                      replaceRow(row.asset, () => ({
                        asset: row.asset,
                        tenths,
                      }));
                    }}
                    onType={(text) => {
                      replaceRow(row.asset, (other) => ({
                        asset: other.asset,
                        tenths: typedTenths(text) ?? other.tenths,
                        text,
                      }));
                    }}
                    onTypedBlur={() => {
                      setRows((current) =>
                        current.map((other) =>
                          other.asset === row.asset && !isTypedInvalid(other)
                            ? { asset: other.asset, tenths: other.tenths }
                            : other,
                        ),
                      );
                    }}
                    onRemove={() => {
                      update(rows.filter((other) => other.asset !== row.asset));
                    }}
                  />
                ))}
              </ul>
            )}
            <p className="flex justify-between border-t pt-2">
              <span>{t("summary.target.unallocated")}</span>
              <span className="tabular-nums">
                {overTotal ? "—" : percentOf(remainder)}
              </span>
            </p>
            {typedInvalidRows.map((row) => (
              <p
                key={row.asset}
                id={typedErrorId(row.asset)}
                className="flex items-center gap-1.5 font-medium text-destructive"
              >
                <CircleAlert className="size-4" />
                <span className="sr-only">
                  {t("settings.connection.errorPrefix")}
                </span>{" "}
                {t("summary.target.invalidPercent", { asset: row.asset })}
              </p>
            ))}
            {overTotal ? (
              <p
                id={totalErrorId}
                className="flex items-center gap-1.5 font-medium text-destructive"
              >
                <CircleAlert className="size-4" />
                <span className="sr-only">
                  {t("settings.connection.errorPrefix")}
                </span>
                {t("summary.target.overTotal", { total: percentOf(total) })}
              </p>
            ) : null}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-symbol`}>{t("summary.target.add")}</label>
              <div className="flex gap-2">
                <input
                  id={`${id}-symbol`}
                  list={`${id}-held`}
                  value={symbol}
                  maxLength={20}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={addError !== null}
                  aria-describedby={
                    addError === null ? undefined : `${id}-add-error`
                  }
                  onChange={(event) => {
                    setSymbol(event.currentTarget.value.toUpperCase());
                    setAddError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      add();
                    }
                  }}
                  className={`${inputClass} w-40 uppercase aria-invalid:border-2 aria-invalid:border-destructive`}
                />
                <datalist id={`${id}-held`}>
                  {available.map((asset) => (
                    <option key={asset} value={asset} />
                  ))}
                </datalist>
                <Button type="button" variant="outline" onClick={add}>
                  <Plus />
                  {t("summary.target.addButton")}
                </Button>
              </div>
              {addError === null ? null : (
                <p
                  id={`${id}-add-error`}
                  role="alert"
                  className="text-destructive"
                >
                  {t(`summary.target.addError.${addError}`)}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-6">
            <Comparison previous={stored} draft={draft} current={current} />
            <ComparisonBacktest
              previous={stored}
              draft={valid ? draft : null}
              open={open}
              span={span}
              onSpanChange={onSpanChange}
            />
          </div>
        </div>
        {saveError === null ? null : (
          <p
            role="alert"
            className="mt-4 flex items-center gap-1.5 text-destructive"
          >
            <CircleAlert className="size-4" />
            {targetErrorMessage(t, saveError)}
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <p
            id={`${id}-unsaved`}
            className={armed ? "text-destructive" : "invisible"}
          >
            {t("summary.target.unsaved")}
          </p>
          {armed ? (
            <Button
              ref={discardRef}
              type="button"
              variant="destructive"
              aria-describedby={`${id}-unsaved`}
              onClick={closeNow}
            >
              {t("summary.target.discard")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={!changed || save.isPending}
            onClick={() => {
              update(rowsFrom(stored));
            }}
          >
            <Undo2 />
            {t("summary.target.restore")}
          </Button>
          <Button
            type="button"
            disabled={save.isPending}
            onClick={() => dialogRef.current?.requestClose()}
          >
            {t("summary.target.done")}
          </Button>
        </div>
      </dialog>
    </>
  );
}
