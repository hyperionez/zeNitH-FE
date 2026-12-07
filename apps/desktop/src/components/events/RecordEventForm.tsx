import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAmountsHidden } from "@/app/privacy";
import { markAutofocus } from "@/components/dialog";
import { TableSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  assetPattern,
  earliestOccurredAt,
  eventSources,
  feePattern,
  fieldsOf,
  latestOccurredAt,
  ledgerErrorMessage,
  quantityPattern,
  carriedLegValues,
  readDraft,
  recordableTypes,
  rejectionReason,
  toLocalInput,
  usdPattern,
  type RecordableType,
} from "./draft";
import { EventTypeIcon } from "./EventTypeBadge";
import {
  describedBy,
  fieldClass,
  FormField,
  useFieldErrors,
} from "./form-fields";
import { PreviewPanel } from "./PreviewPanel";
import type { EventDraftInput, PreviewDto } from "./record-types";
import {
  describeSwapField,
  isSwapField,
  SwapFields,
  swapRule,
} from "./SwapFields";

type FieldName =
  | "occurred_at"
  | "asset"
  | "quantity"
  | "price_usd"
  | "amount_usd"
  | "fee_usd"
  | "note";

const labelKeys = {
  occurred_at: "events.record.occurredAt",
  asset: "events.record.asset",
  quantity: "events.record.quantity",
  price_usd: "events.record.price",
  amount_usd: "events.record.amount",
  fee_usd: "events.record.fee",
  note: "events.record.note",
} as const;

const errorKeys = {
  occurred_at: "events.record.occurredAtError",
  asset: "events.record.assetError",
  quantity: "events.record.quantityError",
  price_usd: "events.record.priceError",
  amount_usd: "events.record.amountError",
  fee_usd: "events.record.feeError",
  note: "events.record.noteError",
} as const;

interface Preview {
  key: string;
  draft: EventDraftInput;
  result: PreviewDto;
}

interface Failure {
  key: string;
  reason: unknown;
}

export const previewDelay = 400;

function isComplete(form: HTMLFormElement) {
  return Array.from(form.elements).every(
    (control) =>
      !(
        control instanceof HTMLInputElement ||
        control instanceof HTMLTextAreaElement ||
        control instanceof HTMLSelectElement
      ) || control.validity.valid,
  );
}

function isValidInput(form: HTMLFormElement, name: string) {
  const control = form.elements.namedItem(name);
  return control instanceof HTMLInputElement && control.validity.valid;
}

const amountUnavailable = Symbol("amountUnavailable");

export function RecordEventForm({
  labelledBy,
  header,
  footer,
  onTradeAmount,
  onPreview,
  onRecord,
  onDirtyChange,
  onRecordingChange,
}: {
  labelledBy: string;
  header?: ReactNode;
  footer?: ReactNode;
  onTradeAmount: (quantity: string, price: string) => Promise<string | null>;
  onPreview: (draft: EventDraftInput) => Promise<PreviewDto>;
  onRecord: (draft: EventDraftInput) => Promise<unknown>;
  onDirtyChange?: (dirty: boolean) => void;
  onRecordingChange?: (recording: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [type, setType] = useState<RecordableType>("BUY");
  const [carried, setCarried] = useState(() => carriedLegValues(null));
  const [occurredAt] = useState(() => toLocalInput(new Date()));
  const [draftKey, setDraftKey] = useState("");
  const [amount, setAmount] = useState("");
  const [opened, setOpened] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [saving, setSaving] = useState(false);
  const hidden = useAmountsHidden();
  const confirmRef = useRef<HTMLDialogElement>(null);
  const initialKey = useRef<string | null>(null);
  const requestedKey = useRef<string | null>(null);
  const latestKey = useRef<string | null>(null);
  const amountPair = useRef("");
  const previewTimer = useRef<number | undefined>(undefined);
  const recording = useRef(false);
  const fields = fieldsOf(type);
  const errors = useFieldErrors(
    (name, message) =>
      fields.swap && isSwapField(name)
        ? describeSwapField(t, name, message)
        : `${t(labelKeys[name as FieldName])}: ${message ?? t(errorKeys[name as FieldName])}`,
    (control) => (fields.swap ? swapRule(t, control) : ""),
  );
  const canSave = preview !== null && preview.key === draftKey;
  const failed = failure !== null && failure.key === draftKey ? failure : null;
  const feeRejected =
    failed !== null &&
    rejectionReason(failed.reason) === "swap_fee_not_below_amount";
  const waiting = !canSave && failed === null && pendingKey === draftKey;

  useEffect(
    () => () => {
      window.clearTimeout(previewTimer.current);
    },
    [],
  );

  function requestPreview(draft: EventDraftInput, key: string) {
    requestedKey.current = key;
    onPreview(draft).then(
      (result) => {
        if (requestedKey.current === key) {
          setPreview({ key, draft, result });
        }
      },
      (reason: unknown) => {
        if (requestedKey.current === key) {
          setFailure({ key, reason });
        }
      },
    );
  }

  async function settle(
    draft: EventDraftInput,
    key: string,
    pair: [string, string] | null,
    wantsPreview: boolean,
  ) {
    let ready = draft;
    if (pair !== null) {
      const value = await onTradeAmount(...pair).catch(() => null);
      if (latestKey.current !== key) {
        return;
      }
      setAmount(value ?? "");
      if (value === null) {
        if (wantsPreview) {
          setFailure({ key, reason: amountUnavailable });
        }
        return;
      }
      ready = { ...draft, amount_usd: value };
    }
    if (wantsPreview) {
      requestPreview(ready, key);
    }
  }

  function follow(form: HTMLFormElement) {
    const draft = readDraft(form);
    const key = JSON.stringify(draft);
    latestKey.current = key;
    setDraftKey(key);
    onDirtyChange?.(key !== initialKey.current);
    window.clearTimeout(previewTimer.current);
    const pair: [string, string] | null =
      typeof draft.quantity === "string" &&
      typeof draft.price_usd === "string" &&
      isValidInput(form, "quantity") &&
      isValidInput(form, "price_usd")
        ? [draft.quantity, draft.price_usd]
        : null;
    const pairKey = pair?.join(" ") ?? "";
    if (pairKey !== amountPair.current) {
      amountPair.current = pairKey;
      setAmount("");
    }
    const wantsPreview =
      isComplete(form) &&
      !recording.current &&
      preview?.key !== key &&
      failure?.key !== key;
    setPendingKey(wantsPreview ? key : null);
    if (wantsPreview) {
      setOpened(true);
    }
    if (pair === null && !wantsPreview) {
      return;
    }
    previewTimer.current = window.setTimeout(() => {
      void settle(draft, key, pair, wantsPreview);
    }, previewDelay);
  }

  function record() {
    if (preview === null || saving || recording.current) {
      return;
    }
    const recorded = preview;
    recording.current = true;
    onRecordingChange?.(true);
    setFailure(null);
    setSaving(true);
    onRecord(recorded.draft)
      .catch((reason: unknown) => {
        setPreview(null);
        setFailure({ key: recorded.key, reason });
      })
      .finally(() => {
        recording.current = false;
        onRecordingChange?.(false);
        setSaving(false);
      });
  }

  function decimal(
    name: "quantity" | "price_usd" | "amount_usd" | "fee_usd",
    pattern: string,
    hint: string,
    defaultValue?: string,
  ) {
    const fieldId = `${id}-${name}`;
    const invalid = errors.isInvalid(name);
    return (
      <FormField
        id={fieldId}
        label={t(labelKeys[name])}
        required
        hint={hint}
        error={t(errorKeys[name])}
        invalid={invalid}
      >
        <input
          id={fieldId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          required
          pattern={pattern}
          defaultValue={defaultValue}
          aria-describedby={describedBy(fieldId, true, invalid)}
          className={fieldClass}
          {...errors.bind(name)}
        />
      </FormField>
    );
  }

  const amountId = `${id}-amount_usd`;

  const typeId = `${id}-event_type`;
  const saveHintId = `${id}-save-hint`;
  const occurredId = `${id}-occurred_at`;
  const assetId = `${id}-asset`;
  const noteId = `${id}-note`;
  const sourceId = `${id}-source`;

  return (
    <div className="record-layout text-sm">
      <p role="status" className="sr-only">
        {canSave ? t("events.record.previewReady") : ""}
      </p>
      <section className="record-card record-form-card">
        {header}
        <form
          ref={(node) => {
            if (node !== null && initialKey.current === null) {
              initialKey.current = JSON.stringify(readDraft(node));
            }
          }}
          aria-labelledby={labelledBy}
          onSubmit={(event) => {
            event.preventDefault();
          }}
          onInput={(event) => {
            const target = event.target;
            if (
              target instanceof HTMLSelectElement &&
              target.name === "event_type"
            ) {
              window.clearTimeout(previewTimer.current);
              return;
            }
            follow(event.currentTarget);
          }}
          className="flex flex-col gap-4"
        >
          <p className="text-muted-foreground">
            {t("settings.connection.requiredNote")}
          </p>
          <div className="flex flex-col gap-1">
            <label htmlFor={typeId}>{t("events.record.typeLegend")}</label>
            <select
              ref={markAutofocus}
              id={typeId}
              name="event_type"
              defaultValue="BUY"
              onChange={(event) => {
                const form = event.currentTarget.form;
                const next =
                  recordableTypes.find(
                    (option) => option === event.currentTarget.value,
                  ) ?? "BUY";
                window.clearTimeout(previewTimer.current);
                flushSync(() => {
                  setCarried(carriedLegValues(form));
                  setType(next);
                });
                errors.reset();
                if (form !== null) {
                  follow(form);
                }
              }}
              className="type-select"
            >
              <button type="button">
                <selectedcontent />
              </button>
              {recordableTypes.map((option) => (
                <option key={option} value={option}>
                  <EventTypeIcon type={option} />
                  <span>{t(`events.types.${option}`)}</span>
                </option>
              ))}
            </select>
          </div>
          <FormField
            id={occurredId}
            label={t(labelKeys.occurred_at)}
            required
            hint={t("events.record.occurredAtHint")}
            error={t(errorKeys.occurred_at)}
            invalid={errors.isInvalid("occurred_at")}
          >
            <input
              id={occurredId}
              type="datetime-local"
              required
              min={earliestOccurredAt}
              max={latestOccurredAt()}
              defaultValue={occurredAt}
              aria-describedby={describedBy(
                occurredId,
                true,
                errors.isInvalid("occurred_at"),
              )}
              className={fieldClass}
              {...errors.bind("occurred_at")}
            />
          </FormField>
          {fields.swap ? (
            <SwapFields
              idPrefix={id}
              errors={errors}
              defaults={carried}
              feeRejected={feeRejected}
            />
          ) : null}
          {fields.position ? (
            <FormField
              id={assetId}
              label={t(labelKeys.asset)}
              required
              hint={t("events.record.assetHint")}
              error={t(errorKeys.asset)}
              invalid={errors.isInvalid("asset")}
            >
              <input
                id={assetId}
                required
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                pattern={assetPattern}
                defaultValue={carried.asset ?? ""}
                aria-describedby={describedBy(
                  assetId,
                  true,
                  errors.isInvalid("asset"),
                )}
                className={fieldClass}
                {...errors.bind("asset")}
              />
            </FormField>
          ) : null}
          {fields.position
            ? decimal(
                "quantity",
                quantityPattern,
                t("events.record.quantityHint"),
                carried.quantity ?? undefined,
              )
            : null}
          {fields.position
            ? decimal("price_usd", usdPattern, t("events.record.priceHint"))
            : null}
          {fields.position ? (
            <div className="flex flex-col gap-1">
              <label htmlFor={amountId}>{t(labelKeys.amount_usd)}</label>
              <p id={`${amountId}-hint`} className="text-muted-foreground">
                {t("events.record.amountComputedHint")}
              </p>
              <output
                id={amountId}
                htmlFor={`${id}-quantity ${id}-price_usd`}
                aria-live="off"
                aria-describedby={`${amountId}-hint`}
                className="flex h-9 items-center rounded-lg border border-dashed border-input px-2.5 tabular-nums"
              >
                {amount === "" ? "—" : hidden ? "••••" : `${amount} USD`}
              </output>
            </div>
          ) : fields.swap ? null : (
            decimal("amount_usd", usdPattern, t("events.record.amountHint"))
          )}
          {fields.fee && !fields.swap
            ? decimal(
                "fee_usd",
                feePattern,
                t("events.record.feeHint"),
                carried.fee_usd ?? "0",
              )
            : null}
          <FormField
            id={noteId}
            label={t(labelKeys.note)}
            required={fields.noteRequired}
            hint={t(
              fields.noteRequired
                ? "events.record.noteRequiredHint"
                : "events.record.noteHint",
            )}
            error={t(errorKeys.note)}
            invalid={errors.isInvalid("note")}
          >
            <textarea
              id={noteId}
              required={fields.noteRequired}
              maxLength={500}
              rows={3}
              aria-describedby={describedBy(
                noteId,
                true,
                errors.isInvalid("note"),
              )}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm aria-invalid:border-2 aria-invalid:border-destructive"
              {...errors.bind("note")}
            />
          </FormField>
          <div className="flex flex-col gap-1">
            <label htmlFor={sourceId}>{t("events.record.source")}</label>
            <p id={`${sourceId}-hint`} className="text-muted-foreground">
              {t("events.record.sourceHint")}
            </p>
            <select
              id={sourceId}
              name="source"
              defaultValue="manual"
              aria-describedby={`${sourceId}-hint`}
              className={fieldClass}
            >
              {eventSources.map((source) => (
                <option key={source} value={source}>
                  {t(`events.record.sources.${source}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={!canSave || saving}
              aria-describedby={saveHintId}
              onClick={() => confirmRef.current?.showModal()}
            >
              {t(saving ? "events.record.saving" : "events.record.save")}
            </Button>
          </div>
          <p id={saveHintId} className="text-muted-foreground">
            {t("events.record.saveHint")}
          </p>
          <p aria-live="polite" className="sr-only">
            {errors.announcement}
          </p>
        </form>
        {footer}
      </section>
      {opened ? (
        <div className="record-preview-slot">
          <section
            aria-busy={waiting}
            className="record-card record-preview-card"
          >
            {canSave ? (
              <PreviewPanel
                preview={preview.result}
                className=""
                note={
                  preview.draft.event_type === "SWAP"
                    ? t("events.preview.swapNoCash")
                    : undefined
                }
              />
            ) : (
              <>
                <h3 className="pb-2 text-base font-medium">
                  {t("events.preview.caption")}
                </h3>
                {failed !== null ? (
                  <p
                    role="alert"
                    className="flex items-center gap-1 text-destructive"
                  >
                    <CircleAlert className="size-4 shrink-0" />
                    {failed.reason === amountUnavailable
                      ? t("events.record.amountUnavailable")
                      : ledgerErrorMessage(t, failed.reason, "record")}
                  </p>
                ) : waiting ? (
                  <>
                    <p className="sr-only">{t("events.record.previewing")}</p>
                    <TableSkeleton columns={4} rows={6} />
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    {t("events.record.previewIncomplete")}
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      ) : null}
      <ConfirmDialog
        ref={confirmRef}
        title={t("events.record.confirmTitle")}
        body={t("events.record.confirmBody")}
        confirmLabel={t("events.record.confirm")}
        busy={saving}
        onConfirm={record}
      />
    </div>
  );
}
