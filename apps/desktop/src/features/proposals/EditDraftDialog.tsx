import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorKind } from "@/app/errors";
import { notify } from "@/app/notifications";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";
import {
  assetPattern,
  earliestOccurredAt,
  feePattern,
  fieldsOf,
  latestOccurredAt,
  ledgerErrorMessage,
  normalizedSymbol,
  quantityPattern,
  readText,
  recordableTypes,
  rejectionReason,
  toLocalInput,
  toUtc,
  usdPattern,
} from "@/components/events/draft";
import {
  EventTypeBadge,
  EventTypeIcon,
} from "@/components/events/EventTypeBadge";
import { isEventType, type EventType } from "@/components/events/event-types";
import {
  describedBy,
  fieldClass,
  FormField,
  useFieldErrors,
} from "@/components/events/form-fields";
import { previewDelay } from "@/components/events/RecordEventForm";
import {
  describeSwapField,
  isSwapField,
  SwapFields,
  swapRule,
} from "@/components/events/SwapFields";
import { Button } from "@/components/ui/button";
import {
  tradeAmount,
  useUpdateProposalDraft,
  type ProposalItemDto,
  type UpdateProposalDraftInput,
} from "./api";

const seqPattern = String.raw`\s*(?:[1-9]\d{0,8}|[1-3]\d{9}|4[01]\d{8}|42[0-8]\d{7}|429[0-3]\d{6}|4294[0-8]\d{5}|42949[0-5]\d{4}|429496[0-6]\d{3}|4294967[01]\d{2}|42949672[0-8]\d|429496729[0-5])\s*`;

const labelKeys = {
  occurred_at: "events.record.occurredAt",
  asset: "events.record.asset",
  quantity: "events.record.quantity",
  price_usd: "events.record.price",
  amount_usd: "events.record.amount",
  fee_usd: "events.record.fee",
  note: "events.record.note",
  reverses_seq: "proposals.edit.reverses",
} as const;

const errorKeys = {
  occurred_at: "events.record.occurredAtError",
  asset: "events.record.assetError",
  quantity: "events.record.quantityError",
  price_usd: "events.record.priceError",
  amount_usd: "events.record.amountError",
  fee_usd: "events.record.feeError",
  note: "events.record.noteError",
  reverses_seq: "proposals.edit.reversesError",
} as const;

type FieldName = keyof typeof labelKeys;

function initialType(item: ProposalItemDto): EventType {
  return isEventType(item.event_type) ? item.event_type : "BUY";
}

function readInput(
  form: HTMLFormElement,
  item: ProposalItemDto,
): UpdateProposalDraftInput {
  const data = new FormData(form);
  const text = (key: string) => readText(data, key);
  const chosen = text("event_type");
  const type =
    item.event_type === "REVERSAL"
      ? "REVERSAL"
      : (recordableTypes.find((option) => option === chosen) ?? "BUY");
  const fields = fieldsOf(type);
  const reversal = type === "REVERSAL";
  const note = text("note");
  const common = {
    id: item.id,
    event_type: type,
    note: note === "" ? null : note,
    reverses_seq: reversal ? Number(text("reverses_seq")) : null,
    occurred_at: toUtc(text("occurred_at")),
  };
  if (fields.swap) {
    return {
      ...common,
      asset: normalizedSymbol(text("asset")),
      quantity: text("quantity"),
      price_usd: null,
      amount_usd: text("amount_usd"),
      fee_usd: text("fee_usd"),
      to_asset: normalizedSymbol(text("to_asset")),
      to_quantity: text("to_quantity"),
    };
  }
  return {
    ...common,
    asset: fields.position ? text("asset").toUpperCase() : null,
    quantity: fields.position ? text("quantity") : null,
    price_usd: fields.position ? text("price_usd") : null,
    amount_usd: fields.position || reversal ? null : text("amount_usd"),
    fee_usd: fields.fee ? text("fee_usd") : null,
  };
}

function validInput(form: HTMLFormElement, name: string) {
  const control = form.elements.namedItem(name);
  return control instanceof HTMLInputElement && control.validity.valid;
}

export function EditDraftDialog({
  item,
  onClosed,
}: {
  item: ProposalItemDto;
  onClosed: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const hidden = useAmountsHidden();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const discardRef = useRef<HTMLDialogElement>(null);
  const initialKey = useRef<string | null>(null);
  const amountTimer = useRef<number | undefined>(undefined);
  const amountPair = useRef("");
  const [type, setType] = useState<EventType>(() => initialType(item));
  const [amount, setAmount] = useState<string | null>(item.amount_usd);
  const [dirty, setDirty] = useState(false);
  const save = useUpdateProposalDraft();
  const fields = fieldsOf(type);
  const errors = useFieldErrors(
    (name, message) =>
      fields.swap && isSwapField(name)
        ? describeSwapField(t, name, message)
        : `${t(labelKeys[name as FieldName])}: ${message ?? t(errorKeys[name as FieldName])}`,
    (control) => (fields.swap ? swapRule(t, control) : ""),
  );
  const reversal = type === "REVERSAL";
  const number = item.batch_ord + 1;
  const inlineError =
    save.error === null || errorKind(save.error) === "proposal_conflict"
      ? null
      : ledgerErrorMessage(t, save.error, "record");
  const feeRejected =
    rejectionReason(save.error) === "swap_fee_not_below_amount";

  useEffect(() => {
    dialogRef.current?.showModal();
    return () => {
      window.clearTimeout(amountTimer.current);
    };
  }, []);

  function follow(form: HTMLFormElement) {
    const input = readInput(form, item);
    setDirty(JSON.stringify(input) !== initialKey.current);
    if (!fieldsOf(input.event_type as EventType).position) {
      window.clearTimeout(amountTimer.current);
      amountPair.current = "";
      return;
    }
    const pair =
      validInput(form, "quantity") && validInput(form, "price_usd")
        ? [input.quantity ?? "", input.price_usd ?? ""]
        : null;
    const pairKey = pair?.join(" ") ?? "";
    if (pairKey === amountPair.current) {
      return;
    }
    amountPair.current = pairKey;
    window.clearTimeout(amountTimer.current);
    setAmount(null);
    if (pair === null) {
      return;
    }
    amountTimer.current = window.setTimeout(() => {
      void tradeAmount(pair[0], pair[1])
        .catch(() => null)
        .then((value) => {
          if (amountPair.current === pairKey) {
            setAmount(value);
          }
        });
    }, previewDelay);
  }

  function decimal(
    name: "quantity" | "price_usd" | "amount_usd" | "fee_usd",
    pattern: string,
    defaultValue: string | null,
  ) {
    const fieldId = `${id}-${name}`;
    const invalid = errors.isInvalid(name);
    return (
      <FormField
        id={fieldId}
        label={t(labelKeys[name])}
        required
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
          defaultValue={defaultValue ?? ""}
          aria-describedby={describedBy(fieldId, false, invalid)}
          className={fieldClass}
          {...errors.bind(name)}
        />
      </FormField>
    );
  }

  const typeId = `${id}-event_type`;
  const occurredId = `${id}-occurred_at`;
  const assetId = `${id}-asset`;
  const amountId = `${id}-amount_usd`;
  const noteId = `${id}-note`;
  const seqId = `${id}-reverses_seq`;

  return (
    <>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          if (isOwnEvent(event) && dirty) {
            event.preventDefault();
            discardRef.current?.showModal();
          }
        }}
        onClose={(event) => {
          if (isOwnEvent(event)) {
            onClosed();
          }
        }}
        className={`${dialogClass} max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100%-2rem))] overflow-y-auto`}
      >
        <h2 id={`${id}-title`} className="text-base font-medium">
          {t("proposals.edit.title", { n: number })}
        </h2>
        {hidden ? (
          <div className="mt-4 flex flex-col items-start gap-3">
            <p>{t("proposals.edit.showAmountsFirst")}</p>
            <Button
              ref={markAutofocus}
              type="button"
              onClick={() => {
                setAmountsHidden(false);
              }}
            >
              {t("privacy.showAmounts")}
            </Button>
          </div>
        ) : (
          <form
            ref={(node) => {
              if (node !== null && initialKey.current === null) {
                initialKey.current = JSON.stringify(readInput(node, item));
              }
            }}
            noValidate
            aria-labelledby={`${id}-title`}
            className="mt-4 flex flex-col gap-4"
            onInput={(event) => {
              follow(event.currentTarget);
            }}
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              if (save.isPending || !errors.validate(form)) {
                return;
              }
              save.mutate(readInput(form, item), {
                onSuccess: () => {
                  notify({ tone: "success", title: t("proposals.edit.saved") });
                  dialogRef.current?.close();
                },
                onError: (error) => {
                  if (errorKind(error) === "proposal_conflict") {
                    notify({
                      tone: "info",
                      title: t("proposals.edit.conflict"),
                    });
                    dialogRef.current?.close();
                  }
                },
              });
            }}
          >
            {reversal ? (
              <p className="flex items-center gap-2">
                {t("events.record.typeLegend")}
                <EventTypeBadge type="REVERSAL" />
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                <label htmlFor={typeId}>{t("events.record.typeLegend")}</label>
                <select
                  ref={markAutofocus}
                  id={typeId}
                  name="event_type"
                  defaultValue={type}
                  onChange={(event) => {
                    const next = recordableTypes.find(
                      (option) => option === event.currentTarget.value,
                    );
                    setType(next ?? "BUY");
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
            )}
            {reversal ? (
              <FormField
                id={seqId}
                label={t(labelKeys.reverses_seq)}
                required
                hint={t("proposals.edit.reversesHint")}
                error={t(errorKeys.reverses_seq)}
                invalid={errors.isInvalid("reverses_seq")}
              >
                <input
                  id={seqId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  pattern={seqPattern}
                  defaultValue={
                    item.reverses_seq === null ? "" : String(item.reverses_seq)
                  }
                  aria-describedby={describedBy(
                    seqId,
                    true,
                    errors.isInvalid("reverses_seq"),
                  )}
                  className={fieldClass}
                  {...errors.bind("reverses_seq")}
                />
                {item.reverses_seq === null ? null : (
                  <Link
                    to="/events/$seq"
                    params={{ seq: item.reverses_seq }}
                    className="text-link underline underline-offset-4"
                  >
                    {t("proposals.edit.openEvent", { seq: item.reverses_seq })}
                  </Link>
                )}
              </FormField>
            ) : null}
            <FormField
              id={occurredId}
              label={t(labelKeys.occurred_at)}
              required
              error={t(errorKeys.occurred_at)}
              invalid={errors.isInvalid("occurred_at")}
            >
              <input
                id={occurredId}
                type="datetime-local"
                required
                min={earliestOccurredAt}
                max={latestOccurredAt()}
                defaultValue={toLocalInput(new Date(item.occurred_at))}
                aria-describedby={describedBy(
                  occurredId,
                  false,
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
                defaults={{
                  asset: item.asset,
                  quantity: item.quantity,
                  to_asset: item.to_asset,
                  to_quantity: item.to_quantity,
                  amount_usd: item.amount_usd,
                  fee_usd: item.fee_usd,
                }}
                feeRejected={feeRejected}
              />
            ) : null}
            {fields.position ? (
              <FormField
                id={assetId}
                label={t(labelKeys.asset)}
                required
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
                  defaultValue={item.asset ?? ""}
                  aria-describedby={describedBy(
                    assetId,
                    false,
                    errors.isInvalid("asset"),
                  )}
                  className={fieldClass}
                  {...errors.bind("asset")}
                />
              </FormField>
            ) : null}
            {fields.position
              ? decimal("quantity", quantityPattern, item.quantity)
              : null}
            {fields.position
              ? decimal("price_usd", usdPattern, item.price_usd)
              : null}
            {fields.position ? (
              <div className="flex flex-col gap-1">
                <label htmlFor={amountId}>{t(labelKeys.amount_usd)}</label>
                <p id={`${amountId}-hint`} className="text-muted-foreground">
                  {t("proposals.edit.amountHint")}
                </p>
                <output
                  id={amountId}
                  htmlFor={`${id}-quantity ${id}-price_usd`}
                  aria-live="off"
                  aria-describedby={`${amountId}-hint`}
                  className="flex h-9 items-center rounded-lg border border-dashed border-input px-2.5 tabular-nums"
                >
                  <Amount value={amount} kind="usd" />
                </output>
              </div>
            ) : reversal || fields.swap ? null : (
              decimal("amount_usd", usdPattern, item.amount_usd)
            )}
            {fields.fee && !fields.swap
              ? decimal("fee_usd", feePattern, item.fee_usd)
              : null}
            <FormField
              id={noteId}
              label={t(labelKeys.note)}
              required={fields.noteRequired}
              error={t(errorKeys.note)}
              invalid={errors.isInvalid("note")}
            >
              <textarea
                id={noteId}
                required={fields.noteRequired}
                maxLength={500}
                rows={3}
                defaultValue={item.note ?? ""}
                aria-describedby={describedBy(
                  noteId,
                  false,
                  errors.isInvalid("note"),
                )}
                className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm aria-invalid:border-2 aria-invalid:border-destructive"
                {...errors.bind("note")}
              />
            </FormField>
            {inlineError === null ? null : (
              <p
                role="alert"
                className="flex items-center gap-1 text-destructive"
              >
                <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
                {inlineError}
              </p>
            )}
            <p aria-live="polite" className="sr-only">
              {errors.announcement}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => dialogRef.current?.requestClose()}
              >
                {t("events.confirm.cancel")}
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {t(
                  save.isPending
                    ? "proposals.edit.saving"
                    : "proposals.edit.save",
                )}
              </Button>
            </div>
          </form>
        )}
      </dialog>
      <ConfirmDialog
        ref={discardRef}
        title={t("proposals.edit.discardTitle")}
        body={t("proposals.edit.discardBody")}
        confirmLabel={t("proposals.edit.discard")}
        cancelLabel={t("proposals.edit.keepEditing")}
        busy={false}
        onConfirm={() => {
          dialogRef.current?.close();
        }}
      />
    </>
  );
}
