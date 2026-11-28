import { useId, useRef, useState, type SubmitEvent } from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { markAutofocus } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  assetPattern,
  earliestOccurredAt,
  eventSources,
  feePattern,
  fieldsOf,
  latestOccurredAt,
  ledgerErrorMessage,
  quantityPattern,
  readDraft,
  recordableTypes,
  toLocalInput,
  usdPattern,
  type RecordableType,
} from "./draft";
import { EventTypeIcon } from "./EventTypeBadge";
import {
  describedBy,
  FormField,
  inputClass,
  useFieldErrors,
} from "./form-fields";
import { PreviewPanel } from "./PreviewPanel";
import type { EventDraftInput, PreviewDto } from "./record-types";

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

export function RecordEventForm({
  labelledBy,
  onPreview,
  onRecord,
  onDirtyChange,
  onRecordingChange,
}: {
  labelledBy: string;
  onPreview: (draft: EventDraftInput) => Promise<PreviewDto>;
  onRecord: (draft: EventDraftInput) => Promise<unknown>;
  onDirtyChange?: (dirty: boolean) => void;
  onRecordingChange?: (recording: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [type, setType] = useState<RecordableType>("BUY");
  const [occurredAt] = useState(() => toLocalInput(new Date()));
  const [draftKey, setDraftKey] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState<"preview" | "record" | null>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const initialKey = useRef<string | null>(null);
  const recording = useRef(false);
  const errors = useFieldErrors(
    (name) =>
      `${t(labelKeys[name as FieldName])}: ${t(errorKeys[name as FieldName])}`,
  );
  const fields = fieldsOf(type);
  const canSave = preview !== null && preview.key === draftKey;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!errors.validate(event.currentTarget)) {
      return;
    }
    const draft = readDraft(event.currentTarget);
    const key = JSON.stringify(draft);
    setDraftKey(key);
    setPreview(null);
    setError(null);
    setPending("preview");
    onPreview(draft)
      .then(
        (result) => {
          setPreview({ key, draft, result });
        },
        (reason: unknown) => {
          setError(reason);
        },
      )
      .finally(() => {
        setPending(null);
      });
  }

  function record() {
    if (preview === null || pending !== null || recording.current) {
      return;
    }
    recording.current = true;
    onRecordingChange?.(true);
    setError(null);
    setPending("record");
    onRecord(preview.draft)
      .catch((reason: unknown) => {
        setPreview(null);
        setError(reason);
      })
      .finally(() => {
        recording.current = false;
        onRecordingChange?.(false);
        setPending(null);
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
          className={inputClass}
          {...errors.bind(name)}
        />
      </FormField>
    );
  }

  const typeId = `${id}-event_type`;
  const saveHintId = `${id}-save-hint`;
  const occurredId = `${id}-occurred_at`;
  const assetId = `${id}-asset`;
  const noteId = `${id}-note`;
  const sourceId = `${id}-source`;

  return (
    <div className="grid gap-6 text-sm lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
      <form
        ref={(node) => {
          if (node !== null && initialKey.current === null) {
            initialKey.current = JSON.stringify(readDraft(node));
          }
        }}
        aria-labelledby={labelledBy}
        onSubmit={submit}
        onInput={(event) => {
          const key = JSON.stringify(readDraft(event.currentTarget));
          setDraftKey(key);
          onDirtyChange?.(key !== initialKey.current);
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
              setType(
                recordableTypes.find(
                  (option) => option === event.currentTarget.value,
                ) ?? "BUY",
              );
              errors.reset();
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
            className={inputClass}
            {...errors.bind("occurred_at")}
          />
        </FormField>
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
              aria-describedby={describedBy(
                assetId,
                true,
                errors.isInvalid("asset"),
              )}
              className={inputClass}
              {...errors.bind("asset")}
            />
          </FormField>
        ) : null}
        {fields.position
          ? decimal(
              "quantity",
              quantityPattern,
              t("events.record.quantityHint"),
            )
          : null}
        {fields.position
          ? decimal("price_usd", usdPattern, t("events.record.priceHint"))
          : null}
        {decimal(
          "amount_usd",
          usdPattern,
          t(
            fields.position
              ? "events.record.amountTradeHint"
              : "events.record.amountHint",
          ),
        )}
        {fields.fee
          ? decimal("fee_usd", feePattern, t("events.record.feeHint"), "0")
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
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm user-invalid:border-2 user-invalid:border-destructive aria-invalid:border-2 aria-invalid:border-destructive"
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
            className={inputClass}
          >
            {eventSources.map((source) => (
              <option key={source} value={source}>
                {t(`events.record.sources.${source}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="outline" disabled={pending !== null}>
            {t(
              pending === "preview"
                ? "events.record.previewing"
                : "events.record.preview",
            )}
          </Button>
          <Button
            type="button"
            disabled={!canSave || pending !== null}
            aria-describedby={saveHintId}
            onClick={() => confirmRef.current?.showModal()}
          >
            {t(
              pending === "record"
                ? "events.record.saving"
                : "events.record.save",
            )}
          </Button>
        </div>
        <p id={saveHintId} className="text-muted-foreground">
          {t("events.record.saveHint")}
        </p>
        <p aria-live="polite" className="sr-only">
          {errors.announcement}
        </p>
      </form>
      <div className="flex min-w-0 flex-col gap-4">
        <p role="status" className="sr-only">
          {canSave ? t("events.record.previewReady") : ""}
        </p>
        {error === null || pending !== null ? null : (
          <p role="alert" className="flex items-center gap-1 text-destructive">
            <CircleAlert className="size-4 shrink-0" />
            {ledgerErrorMessage(t, error, "record")}
          </p>
        )}
        {canSave ? <PreviewPanel preview={preview.result} /> : null}
      </div>
      <ConfirmDialog
        ref={confirmRef}
        title={t("events.record.confirmTitle")}
        body={t("events.record.confirmBody")}
        confirmLabel={t("events.record.confirm")}
        busy={pending !== null}
        onConfirm={record}
      />
    </div>
  );
}
