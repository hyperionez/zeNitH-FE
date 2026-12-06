import {
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorKind, errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import type { AiSettingsDto } from "@/app/types";
import { AssistantSetupCard } from "@/components/AssistantSetupCard";
import { CopyButton } from "@/components/CopyButton";
import { dialogClass, isOwnEvent } from "@/components/dialog";
import type { DialogOpener } from "@/components/events/RecordEventDialog";
import { PrivacyGuard } from "@/components/PrivacyGuard";
import { TableRegion } from "@/components/TableRegion";
import { Button } from "@/components/ui/button";
import {
  aiSettingsQueryOptions,
  chooseImportFile,
  useImportFile,
  type CsvPresetDto,
  type ImportErrorCodeDto,
  type ImportRowErrorDto,
} from "./api";

const presets = ["auto", "zenith", "bybit", "binance"] as const;
const zenithHeader =
  "occurred_at,type,asset,quantity,price_usd,amount_usd,fee_usd,note";
const shownRowErrors = 20;
const llmKinds = new Set(["llm_rate_limited", "llm_quota_exhausted"]);

type Phase =
  | { name: "idle" }
  | { name: "processing"; file: string }
  | { name: "rejected"; code: ImportErrorCodeDto; rows: ImportRowErrorDto[] }
  | { name: "failed"; error: unknown };

type ImportRequest = Parameters<ReturnType<typeof useImportFile>["mutate"]>[0];

function useImportFlow(kind: "csv" | "screenshot", onFileChosen: () => void) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [picking, setPicking] = useState(false);
  const importFile = useImportFile();
  const settings = useQuery({ ...aiSettingsQueryOptions, enabled: open });

  function start() {
    setPhase({ name: "idle" });
    setOpen(true);
    dialogRef.current?.showModal();
  }

  function pick(request: ImportRequest) {
    if (picking) {
      return;
    }
    setPicking(true);
    chooseImportFile(kind).then(
      (file) => {
        setPicking(false);
        if (file === null) {
          return;
        }
        onFileChosen();
        setPhase({ name: "processing", file });
        importFile.mutate(request, {
          onSuccess: (outcome) => {
            if (outcome.outcome === "imported") {
              setPhase({ name: "idle" });
              dialogRef.current?.close();
              notify({
                tone: "success",
                title: t("imports.imported", {
                  count: outcome.batch.item_count,
                }),
              });
              void navigate({
                to: "/proposals/$batchId",
                params: { batchId: outcome.batch.batch_id },
              });
              return;
            }
            setPhase({
              name: "rejected",
              code: outcome.code,
              rows: outcome.row_errors,
            });
            if (dialogRef.current?.open !== true) {
              notify({
                tone: "error",
                title: t("imports.rejectedTitle"),
                description: t(`imports.codes.${outcome.code}`),
              });
            }
          },
          onError: (error) => {
            setPhase({ name: "failed", error });
            if (dialogRef.current?.open !== true) {
              notify({
                tone: "error",
                title: t("imports.failed"),
                description: t(errorMessageKey(error)),
              });
            }
          },
        });
      },
      (error: unknown) => {
        setPicking(false);
        setPhase({ name: "failed", error });
      },
    );
  }

  function closed() {
    setOpen(false);
  }

  return { dialogRef, open, phase, picking, settings, start, pick, closed };
}

function ImportDialogShell({
  dialogRef,
  open,
  title,
  onClosed,
  children,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  open: boolean;
  title: string;
  onClosed: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={`${id}-title`}
      onClose={(event) => {
        if (isOwnEvent(event)) {
          onClosed();
        }
      }}
      className={`${dialogClass} max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100%-2rem))] overflow-y-auto`}
    >
      <h2 id={`${id}-title`} className="text-base font-medium">
        {title}
      </h2>
      {open ? children : null}
    </dialog>
  );
}

function Processing({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2">
      <progress aria-label={t("imports.progress")} className="w-full" />
      <p className="break-all">{text}</p>
    </div>
  );
}

function RowErrors({ rows }: { rows: ImportRowErrorDto[] }) {
  const { t } = useTranslation();
  const shown = rows.slice(0, shownRowErrors);
  const rest = rows.length - shown.length;
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium text-destructive">
        {t("imports.rejectedTitle")}
      </p>
      <p>{t("imports.rowsFailed", { count: rows.length })}</p>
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

function Problem({
  phase,
  hint,
}: {
  phase: Phase;
  hint: (code: ImportErrorCodeDto | null, error: unknown) => string | null;
}) {
  const { t } = useTranslation();
  if (phase.name === "rejected" && phase.rows.length > 0) {
    return <RowErrors rows={phase.rows} />;
  }
  if (phase.name !== "rejected" && phase.name !== "failed") {
    return null;
  }
  const message =
    phase.name === "rejected"
      ? t(`imports.codes.${phase.code}`)
      : t(errorMessageKey(phase.error));
  const extra =
    phase.name === "rejected"
      ? hint(phase.code, null)
      : hint(null, phase.error);
  return (
    <div role="alert" className="flex items-start gap-1 text-destructive">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        {message}
        {extra === null ? null : ` ${extra}`}
      </span>
    </div>
  );
}

function aiAvailability(settings: AiSettingsDto | undefined) {
  if (settings === undefined) {
    return { usable: false, reason: null };
  }
  if (!settings.has_api_key) {
    return { usable: false, reason: "imports.csv.allowAiNoKey" } as const;
  }
  if (!settings.allowed_on_active_db) {
    return { usable: false, reason: "imports.csv.allowAiBlocked" } as const;
  }
  return { usable: true, reason: null };
}

export function ImportCsvDialog({ ref }: { ref?: Ref<DialogOpener> }) {
  const { t } = useTranslation();
  const id = useId();
  const [notPersonal, setNotPersonal] = useState(false);
  const flow = useImportFlow("csv", () => {
    setNotPersonal(false);
  });
  const { dialogRef, open, closed } = flow;
  const [preset, setPreset] = useState<CsvPresetDto>("auto");
  const [allowAi, setAllowAi] = useState(false);
  const ai = aiAvailability(flow.settings.data);
  const mapping = allowAi && ai.usable;
  const needsConfirmation =
    mapping && flow.settings.data?.billing_tier === "free";
  const processing = flow.phase.name === "processing";
  const ready =
    !processing && !flow.picking && (!needsConfirmation || notPersonal);

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        setPreset("auto");
        setAllowAi(false);
        setNotPersonal(false);
        flow.start();
      },
    }),
    [flow],
  );

  return (
    <ImportDialogShell
      dialogRef={dialogRef}
      open={open}
      title={t("imports.csv.title")}
      onClosed={closed}
    >
      <div className="mt-4 flex flex-col gap-4 text-sm">
        <fieldset className="flex flex-col gap-2" disabled={processing}>
          <legend className="mb-1 font-medium">
            {t("imports.csv.presetLegend")}
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {presets.map((option) => (
              <label
                key={option}
                htmlFor={`${id}-${option}`}
                className="flex min-h-6 items-center gap-2"
              >
                <input
                  id={`${id}-${option}`}
                  type="radio"
                  name={`${id}-preset`}
                  value={option}
                  checked={preset === option}
                  onChange={() => {
                    setPreset(option);
                  }}
                  className="size-4 accent-primary"
                />
                {t(`imports.csv.presets.${option}`)}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">
              {t("imports.csv.zenithFormat")}
            </span>
            <code className="break-all">{zenithHeader}</code>
            <CopyButton
              text={zenithHeader}
              label={t("imports.csv.copyHeader")}
            />
          </div>
        </fieldset>
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${id}-ai`}
            className="flex items-start gap-2 font-medium"
          >
            <input
              id={`${id}-ai`}
              type="checkbox"
              checked={mapping}
              disabled={!ai.usable || processing}
              aria-describedby={`${id}-ai-hint`}
              onChange={(event) => {
                setAllowAi(event.currentTarget.checked);
                setNotPersonal(false);
              }}
              className="mt-0.5 size-4 accent-primary"
            />
            {t("imports.csv.allowAi")}
          </label>
          <p id={`${id}-ai-hint`} className="ps-6 text-muted-foreground">
            {ai.reason === null ? t("imports.csv.allowAiHint") : t(ai.reason)}
          </p>
          {needsConfirmation ? (
            <label
              htmlFor={`${id}-personal`}
              className="flex items-start gap-2 ps-6"
            >
              <input
                id={`${id}-personal`}
                type="checkbox"
                checked={notPersonal}
                disabled={processing}
                onChange={(event) => {
                  setNotPersonal(event.currentTarget.checked);
                }}
                className="mt-0.5 size-4 accent-primary"
              />
              {t("imports.csv.notPersonal")}
            </label>
          ) : null}
        </div>
        <p className="text-muted-foreground">{t("imports.csv.limits")}</p>
        {flow.phase.name === "processing" ? (
          <Processing
            text={t("imports.csv.processing", { name: flow.phase.file })}
          />
        ) : null}
        <Problem
          phase={flow.phase}
          hint={(code, error) => {
            if (code === "csv_unknown_format" && ai.usable && !mapping) {
              return t("imports.csv.unknownFormatHint");
            }
            const kind = errorKind(error);
            return kind !== null && llmKinds.has(kind)
              ? t("imports.csv.llmHint")
              : null;
          }}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => dialogRef.current?.close()}
          >
            {t("events.confirm.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!ready}
            onClick={() => {
              flow.pick({
                kind: "csv",
                input: {
                  preset,
                  allow_llm_mapping: mapping,
                  ...(mapping && needsConfirmation
                    ? { not_personal_data_confirmed: notPersonal }
                    : {}),
                },
              });
            }}
          >
            {t(
              flow.phase.name === "rejected" || flow.phase.name === "failed"
                ? "imports.chooseAnother"
                : "imports.csv.choose",
            )}
          </Button>
        </div>
      </div>
    </ImportDialogShell>
  );
}

export function ImportScreenshotDialog({ ref }: { ref?: Ref<DialogOpener> }) {
  const { t } = useTranslation();
  const id = useId();
  const [notPersonal, setNotPersonal] = useState(false);
  const flow = useImportFlow("screenshot", () => {
    setNotPersonal(false);
  });
  const { dialogRef, open, closed } = flow;
  const settings = flow.settings.data;
  const free = settings?.billing_tier === "free";
  const processing = flow.phase.name === "processing";

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        setNotPersonal(false);
        flow.start();
      },
    }),
    [flow],
  );

  function content() {
    if (flow.settings.error) {
      return (
        <p role="alert" className="text-destructive">
          {t(errorMessageKey(flow.settings.error))}
        </p>
      );
    }
    if (settings === undefined) {
      return <p role="status">{t("state.loading")}</p>;
    }
    if (!settings.has_api_key) {
      return <AssistantSetupCard />;
    }
    if (!settings.allowed_on_active_db) {
      return <PrivacyGuard compact />;
    }
    return (
      <>
        <p className="font-medium">
          {t(
            `settings.ai.status.${settings.database_class}_${settings.billing_tier}`,
          )}
        </p>
        <p>
          {t(
            free
              ? "imports.screenshot.sentFree"
              : "imports.screenshot.sentPaid",
          )}
        </p>
        {free ? (
          <label htmlFor={`${id}-personal`} className="flex items-start gap-2">
            <input
              id={`${id}-personal`}
              type="checkbox"
              checked={notPersonal}
              disabled={processing}
              onChange={(event) => {
                setNotPersonal(event.currentTarget.checked);
              }}
              className="mt-0.5 size-4 accent-primary"
            />
            {t("imports.screenshot.notPersonal")}
          </label>
        ) : null}
        <p className="text-muted-foreground">
          {t("imports.screenshot.limits")}
        </p>
        {processing ? (
          <Processing text={t("imports.screenshot.processing")} />
        ) : null}
        <Problem phase={flow.phase} hint={() => null} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => dialogRef.current?.close()}
          >
            {t("events.confirm.cancel")}
          </Button>
          <Button
            type="button"
            disabled={processing || flow.picking || (free && !notPersonal)}
            onClick={() => {
              flow.pick({
                kind: "screenshot",
                input: free ? { not_personal_data_confirmed: notPersonal } : {},
              });
            }}
          >
            {t(
              flow.phase.name === "rejected" || flow.phase.name === "failed"
                ? "imports.chooseAnother"
                : "imports.screenshot.choose",
            )}
          </Button>
        </div>
      </>
    );
  }

  return (
    <ImportDialogShell
      dialogRef={dialogRef}
      open={open}
      title={t("imports.screenshot.title")}
      onClosed={closed}
    >
      <div className="mt-4 flex flex-col gap-4 text-sm">{content()}</div>
    </ImportDialogShell>
  );
}
