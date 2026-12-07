import { useRef } from "react";
import type { TFunction } from "i18next";
import { ArrowDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  assetPattern,
  cashAsset,
  feePattern,
  normalizedSymbol,
  quantityPattern,
  usdPattern,
} from "./draft";
import {
  describedBy,
  fieldClass,
  FormField,
  type Control,
  type FieldErrors,
} from "./form-fields";

export const swapFieldNames = [
  "asset",
  "quantity",
  "to_asset",
  "to_quantity",
  "amount_usd",
  "fee_usd",
] as const;

export type SwapFieldName = (typeof swapFieldNames)[number];

const labelKeys = {
  asset: "events.record.fromAsset",
  quantity: "events.record.quantityOut",
  to_asset: "events.record.toAsset",
  to_quantity: "events.record.quantityIn",
  amount_usd: "events.record.marketValue",
  fee_usd: "events.record.fee",
} as const satisfies Record<SwapFieldName, string>;

const errorKeys = {
  asset: "events.record.swapAssetError",
  quantity: "events.record.quantityError",
  to_asset: "events.record.swapAssetError",
  to_quantity: "events.record.quantityError",
  amount_usd: "events.record.amountError",
  fee_usd: "events.record.feeError",
} as const satisfies Record<SwapFieldName, string>;

const hintKeys = {
  asset: "events.record.fromAssetHint",
  quantity: "events.record.quantityOutHint",
  to_asset: "events.record.toAssetHint",
  to_quantity: "events.record.quantityInHint",
  amount_usd: "events.record.marketValueHint",
  fee_usd: "events.record.swapFeeHint",
} as const satisfies Record<SwapFieldName, string>;

const patterns = {
  asset: assetPattern,
  quantity: quantityPattern,
  to_asset: assetPattern,
  to_quantity: quantityPattern,
  amount_usd: usdPattern,
  fee_usd: feePattern,
} as const satisfies Record<SwapFieldName, string>;

export function isSwapField(name: string): name is SwapFieldName {
  return swapFieldNames.some((field) => field === name);
}

export function describeSwapField(
  t: TFunction,
  name: SwapFieldName,
  message?: string,
) {
  return `${t(labelKeys[name])}: ${message ?? t(errorKeys[name])}`;
}

function siblingSymbol(control: Control, name: string) {
  const sibling = control.form?.elements.namedItem(name);
  return sibling instanceof HTMLInputElement
    ? normalizedSymbol(sibling.value)
    : "";
}

export function swapRule(t: TFunction, control: Control) {
  if (control.name !== "asset" && control.name !== "to_asset") {
    return "";
  }
  const symbol = normalizedSymbol(control.value);
  if (symbol === "") {
    return "";
  }
  if (symbol === cashAsset) {
    return t("events.record.swapCashError");
  }
  if (
    control.name === "to_asset" &&
    siblingSymbol(control, "asset") === symbol
  ) {
    return t("events.record.swapSameAssetError");
  }
  return "";
}

export type SwapDefaults = Partial<Record<SwapFieldName, string | null>>;

export function SwapFields({
  idPrefix,
  errors,
  defaults = {},
  feeRejected = false,
}: {
  idPrefix: string;
  errors: FieldErrors;
  defaults?: SwapDefaults;
  feeRejected?: boolean;
}) {
  const { t } = useTranslation();
  const toAssetRef = useRef<HTMLInputElement>(null);

  function refreshToAsset() {
    if (toAssetRef.current !== null) {
      errors.refresh(toAssetRef.current);
    }
  }

  function field(name: SwapFieldName) {
    const fieldId = `${idPrefix}-${name}`;
    const invalid = errors.isInvalid(name);
    const symbol = name === "asset" || name === "to_asset";
    const binding = errors.bind(name);
    const flagged = invalid || (name === "fee_usd" && feeRejected);
    return (
      <FormField
        id={fieldId}
        label={t(labelKeys[name])}
        required
        hint={t(hintKeys[name])}
        error={errors.message(name) ?? t(errorKeys[name])}
        invalid={invalid}
      >
        <input
          ref={name === "to_asset" ? toAssetRef : undefined}
          id={fieldId}
          type="text"
          inputMode={symbol ? "text" : "decimal"}
          autoComplete="off"
          autoCapitalize={symbol ? "characters" : undefined}
          autoCorrect={symbol ? "off" : undefined}
          spellCheck={false}
          required
          pattern={patterns[name]}
          defaultValue={defaults[name] ?? (name === "fee_usd" ? "0" : "")}
          aria-describedby={describedBy(fieldId, true, invalid)}
          className={`${fieldClass} [overflow-wrap:anywhere]`}
          {...binding}
          aria-invalid={flagged}
          onInput={(event) => {
            binding.onInput(event);
            if (name === "asset") {
              refreshToAsset();
            }
          }}
          onBlur={(event) => {
            binding.onBlur(event);
            if (name === "asset") {
              refreshToAsset();
            }
          }}
        />
      </FormField>
    );
  }

  const legClass =
    "flex min-w-0 flex-col gap-4 rounded-lg border border-border px-3 pt-1 pb-3";

  return (
    <>
      <fieldset className={legClass}>
        <legend className="px-1 font-semibold">
          {t("events.record.swapOut")}
        </legend>
        {field("asset")}
        {field("quantity")}
      </fieldset>
      <ArrowDown
        aria-hidden="true"
        className="mx-auto size-4 shrink-0 text-muted-foreground"
      />
      <fieldset className={legClass}>
        <legend className="px-1 font-semibold">
          {t("events.record.swapIn")}
        </legend>
        {field("to_asset")}
        {field("to_quantity")}
      </fieldset>
      {field("amount_usd")}
      {field("fee_usd")}
    </>
  );
}
