import { useId, useState, type SubmitEvent } from "react";
import { CircleAlert, Eye, EyeOff } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  errorKind,
  errorMessageKey,
  exchangeReasonKey,
  retryAfterSeconds,
} from "@/app/errors";
import { notify } from "@/app/notifications";
import { inputClass } from "@/components/events/form-fields";
import { Button } from "@/components/ui/button";
import { useSaveBybitCredentials } from "./api";

const guideSteps = [
  "createKey",
  "readOnly",
  "readScopes",
  "noWithdraw",
  "ipLimit",
] as const;

export function exchangeErrorText(t: TFunction, error: unknown) {
  const seconds =
    errorKind(error) === "exchange_rate_limited"
      ? retryAfterSeconds(error)
      : null;
  const reason = exchangeReasonKey(error);
  return [
    seconds === null
      ? t(errorMessageKey(error))
      : t("errors.exchangeRateLimitedIn", { seconds }),
    reason === null ? null : t(reason),
  ]
    .filter((sentence) => sentence !== null)
    .join(" ");
}

export function BybitKeyGuide() {
  const { t } = useTranslation();
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">
        {t("settings.exchange.guideTitle")}
      </summary>
      <ol className="mt-2 flex list-decimal flex-col gap-1 ps-5">
        {guideSteps.map((step) => (
          <li key={step}>{t(`settings.exchange.guide.${step}`)}</li>
        ))}
      </ol>
    </details>
  );
}

export function BybitKeyForm({
  labelledBy,
  replacing,
  onCancel,
  onSaved,
}: {
  labelledBy: string;
  replacing: boolean;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [shown, setShown] = useState(false);
  const save = useSaveBybitCredentials();
  const ShowIcon = shown ? EyeOff : Eye;
  const verifying = save.isPending;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (verifying) {
      return;
    }
    const form = event.currentTarget;
    const keyInput = form.elements.namedItem("bybit-api-key");
    const secretInput = form.elements.namedItem("bybit-api-secret");
    if (
      !(keyInput instanceof HTMLInputElement) ||
      !(secretInput instanceof HTMLInputElement)
    ) {
      return;
    }
    const key = keyInput.value.trim();
    const secret = secretInput.value.trim();
    keyInput.value = "";
    secretInput.value = "";
    setShown(false);
    const blank = key === "" ? keyInput : secret === "" ? secretInput : null;
    if (blank !== null) {
      blank.focus();
      blank.reportValidity();
      return;
    }
    save.submit(key, secret, {
      onSuccess: () => {
        notify({ tone: "success", title: t("settings.exchange.saved") });
        onSaved();
      },
    });
  }

  return (
    <form
      aria-labelledby={labelledBy}
      aria-busy={verifying}
      onSubmit={submit}
      className="flex max-w-xl flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-key`} className="font-medium">
          {t("settings.exchange.apiKey")}
        </label>
        <input
          id={`${id}-key`}
          name="bybit-api-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          required
          readOnly={verifying}
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-secret`} className="font-medium">
          {t("settings.exchange.apiSecret")}
        </label>
        <div className="flex items-center gap-1">
          <input
            id={`${id}-secret`}
            name="bybit-api-secret"
            type={shown ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            required
            readOnly={verifying}
            className={inputClass}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-pressed={shown}
            aria-label={t("settings.exchange.showSecret")}
            onClick={() => {
              setShown(!shown);
            }}
          >
            <ShowIcon />
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={verifying}>
          {verifying ? (
            <progress
              aria-hidden="true"
              className="spinner-bar spinner-inline"
            />
          ) : null}
          {verifying
            ? t("settings.exchange.verifying")
            : t("settings.exchange.verifyAndSave")}
        </Button>
        {replacing ? (
          <Button
            type="button"
            variant="ghost"
            disabled={verifying}
            onClick={() => {
              setShown(false);
              onCancel();
            }}
          >
            {t("settings.ai.cancelReplace")}
          </Button>
        ) : null}
      </div>
      <p role="status" className="sr-only">
        {verifying ? t("settings.exchange.verifyingStatus") : ""}
      </p>
      <p className="text-muted-foreground">
        {t("settings.exchange.verifyNote")}
      </p>
      {save.isError ? (
        <p role="alert" className="flex items-start gap-1 text-destructive">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {exchangeErrorText(t, save.error)}
        </p>
      ) : null}
    </form>
  );
}
