import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { dialogClass, isOwnEvent } from "@/components/dialog";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import {
  chooseStatementCsv,
  useImportStatement,
  type ImportErrorCodeDto,
  type ImportRowErrorDto,
  type StatementCsvPresetDto,
} from "./api";

export interface StatementImportOpener {
  open: () => void;
}

const presets = [
  "auto",
  "bybit_spot",
  "bybit_uta_log",
  "binance_spot",
  "binance_statements",
] as const satisfies readonly StatementCsvPresetDto[];

const shownRowErrors = 20;

type Problem =
  | { name: "rejected"; code: ImportErrorCodeDto; rows: ImportRowErrorDto[] }
  | { name: "failed"; error: unknown };

function RowErrors({ rows }: { rows: ImportRowErrorDto[] }) {
  const { t } = useTranslation();
  const shown = rows.slice(0, shownRowErrors);
  const rest = rows.length - shown.length;
  return (
    <div className="flex flex-col gap-2">
      <TableRegion caption={t("imports.rowCaption")}>
        <thead>
          <tr>
            <th scope="col" className="text-start">
              {t("imports.columns.row")}
            </th>
            <th scope="col" className="text-start">
              {t("imports.columns.column")}
            </th>
            <th scope="col" className="text-start">
              {t("imports.columns.problem")}
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row, index) => (
            <tr key={`${String(row.row)}-${String(index)}`}>
              <th scope="row" className="text-start font-medium tabular-nums">
                {row.row}
              </th>
              <td>{row.column ?? "—"}</td>
              <td>{t(`imports.rowCodes.${row.code}`)}</td>
            </tr>
          ))}
        </tbody>
      </TableRegion>
      {rest > 0 ? <p>{t("imports.moreRows", { count: rest })}</p> : null}
    </div>
  );
}

function ProblemView({ problem }: { problem: Problem }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <p role="alert" className="flex items-start gap-1 text-destructive">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {problem.name === "rejected"
          ? t(`reconcile.import.codes.${problem.code}`)
          : t(errorMessageKey(problem.error))}
      </p>
      {problem.name === "rejected" && problem.rows.length > 0 ? (
        <RowErrors rows={problem.rows} />
      ) : null}
    </div>
  );
}

export function StatementImportDialog({
  ref,
}: {
  ref?: Ref<StatementImportOpener>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<StatementCsvPresetDto>("auto");
  const [file, setFile] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const importStatement = useImportStatement();
  const importing = importStatement.isPending;

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        setPreset("auto");
        setFile(null);
        setProblem(null);
        setOpen(true);
        dialogRef.current?.showModal();
      },
    }),
    [],
  );

  function pick() {
    if (picking) {
      return;
    }
    setPicking(true);
    chooseStatementCsv().then(
      (name) => {
        setPicking(false);
        if (name !== null) {
          setFile(name);
          setProblem(null);
        }
      },
      (error: unknown) => {
        setPicking(false);
        setProblem({ name: "failed", error });
      },
    );
  }

  function submit() {
    if (file === null || importing) {
      return;
    }
    setProblem(null);
    importStatement.mutate(preset, {
      onSuccess: (outcome) => {
        if (outcome.outcome === "rejected") {
          setProblem({
            name: "rejected",
            code: outcome.code,
            rows: outcome.row_errors,
          });
          return;
        }
        const { report } = outcome;
        dialogRef.current?.close();
        const title = t("reconcile.import.done", {
          inserted: report.fills_inserted,
          skipped: report.fills_skipped_duplicate,
        });
        notify({
          tone: "success",
          title,
          description:
            report.synced_from === null || report.synced_to === null
              ? t(`reconcile.import.presets.${report.preset}`)
              : t("reconcile.import.coverage", {
                  from: formatDateTime(report.synced_from),
                  to: formatDateTime(report.synced_to),
                  format: t(`reconcile.import.presets.${report.preset}`),
                }),
        });
      },
      onError: (error) => {
        setProblem({ name: "failed", error });
      },
    });
  }

  const reasonId = `${id}-reason`;

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={`${id}-title`}
      onClose={(event) => {
        if (isOwnEvent(event)) {
          setProblem(null);
          setOpen(false);
        }
      }}
      className={`${dialogClass} max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100%-2rem))] overflow-y-auto`}
    >
      <h2 id={`${id}-title`} className="text-base font-medium">
        {t("reconcile.import.title")}
      </h2>
      {open ? (
        <div className="mt-4 flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2" disabled={importing}>
            <legend className="mb-1 font-medium">
              {t("reconcile.import.format")}
            </legend>
            {presets.map((option) => (
              <label
                key={option}
                className="flex min-h-6 w-fit items-center gap-2"
              >
                <input
                  type="radio"
                  name={`${id}-preset`}
                  value={option}
                  checked={preset === option}
                  onChange={() => {
                    setPreset(option);
                  }}
                  className="size-4 accent-primary"
                />
                {t(`reconcile.import.presets.${option}`)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={picking || importing}
              onClick={pick}
            >
              {t("reconcile.import.chooseFile")}
            </Button>
            <span className="min-w-0 break-all text-muted-foreground">
              {file ?? t("reconcile.import.noFile")}
            </span>
          </div>
          <p className="text-muted-foreground">
            {t("reconcile.import.limits")}
          </p>
          {importing ? (
            <progress
              aria-label={t("reconcile.import.importing")}
              className="spinner-bar"
            />
          ) : null}
          {problem === null ? null : <ProblemView problem={problem} />}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {file === null ? (
              <p id={reasonId} className="me-auto text-muted-foreground">
                {t("reconcile.import.pickFirst")}
              </p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              {t("events.confirm.cancel")}
            </Button>
            <Button
              type="button"
              disabled={file === null || importing}
              aria-describedby={file === null ? reasonId : undefined}
              onClick={submit}
            >
              {importing
                ? t("reconcile.import.importing")
                : t("reconcile.import.submit")}
            </Button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
