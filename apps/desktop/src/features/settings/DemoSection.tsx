import { useId, useRef, useState, type SubmitEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Eye, EyeOff, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { demoStatusQueryOptions } from "@/app/api";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FormSkeleton } from "@/components/Skeleton";
import { PendingState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import { useResetDemoData, useSetDemoMode } from "./api";

const inputClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm";

export function DemoSection() {
  const { t } = useTranslation();
  const id = useId();
  const status = useQuery(demoStatusQueryOptions);
  const [askingPassword, setAskingPassword] = useState(false);
  const [passwordShown, setPasswordShown] = useState(false);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const notifyFailure = (error: unknown) => {
    notify({
      tone: "error",
      title: t("settings.demo.failed"),
      description: t(errorMessageKey(error)),
    });
  };
  const demo = useSetDemoMode({
    onDone: (enabled) => {
      setAskingPassword(false);
      notify({
        tone: "success",
        title: t(enabled ? "settings.demo.enabled" : "settings.demo.disabled"),
      });
    },
    onFailed: (error) => {
      setAskingPassword(true);
      notifyFailure(error);
    },
  });
  const reset = useResetDemoData({
    onDone: () => {
      notify({ tone: "success", title: t("settings.demo.resetDone") });
    },
    onFailed: notifyFailure,
  });

  if (status.isPending) {
    return <PendingState skeleton={<FormSkeleton fields={1} />} />;
  }
  if (status.isError) {
    return (
      <div className="flex flex-col items-start gap-3 text-sm">
        <p role="alert" className="flex items-center gap-1 text-destructive">
          <CircleAlert className="size-4 shrink-0" />
          {t("settings.demo.loadError")} {t(errorMessageKey(status.error))}
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={demo.isPending}
          onClick={() => {
            demo.switchTo(false, null);
          }}
        >
          {t("settings.demo.turnOff")}
        </Button>
      </div>
    );
  }

  const { enabled, has_password: hasPassword } = status.data;
  const busy = demo.isPending || reset.isPending;
  const PasswordIcon = passwordShown ? EyeOff : Eye;

  function submitPassword(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("demoPassword");
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    const secret = input.value;
    input.value = "";
    demo.switchTo(true, secret);
  }

  return (
    <div className="flex flex-col gap-4 text-sm" aria-busy={busy}>
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-describedby={`${id}-hint`}
          disabled={busy}
          onClick={() => {
            if (enabled) {
              demo.switchTo(false, null);
            } else if (hasPassword) {
              demo.switchTo(true, null);
            } else {
              setAskingPassword(true);
            }
          }}
          className="group flex w-fit items-center gap-3 rounded-md font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-input bg-muted p-0.5 group-aria-checked:border-primary group-aria-checked:bg-primary forced-colors:border-[CanvasText]"
          >
            <span className="size-4 rounded-full bg-muted-foreground group-aria-checked:translate-x-5 group-aria-checked:bg-primary-foreground motion-safe:transition-transform forced-colors:bg-[CanvasText]" />
          </span>
          {t("settings.demo.toggle")}
        </button>
        <p id={`${id}-hint`} className="text-muted-foreground">
          {t("settings.demo.hint")}
        </p>
      </div>
      <p role="status" className="text-muted-foreground">
        {demo.isPending ? t("settings.demo.pending") : null}
        {reset.isPending ? t("settings.demo.resetPending") : null}
      </p>
      {askingPassword && !enabled ? (
        <form
          onSubmit={submitPassword}
          className="flex max-w-md flex-col gap-2"
        >
          <label htmlFor={`${id}-password`} className="font-medium">
            {t("settings.demo.password")}
          </label>
          <p id={`${id}-password-hint`} className="text-muted-foreground">
            {t("settings.demo.passwordHint")}
          </p>
          <div className="flex gap-2">
            <input
              id={`${id}-password`}
              name="demoPassword"
              type={passwordShown ? "text" : "password"}
              autoComplete="current-password"
              required
              aria-describedby={`${id}-password-hint`}
              className={inputClass}
            />
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-pressed={passwordShown}
              aria-label={t("settings.connection.showPassword")}
              onClick={() => {
                setPasswordShown(!passwordShown);
              }}
            >
              <PasswordIcon />
            </Button>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {t("settings.demo.enable")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAskingPassword(false);
              }}
            >
              {t("events.confirm.cancel")}
            </Button>
          </div>
        </form>
      ) : null}
      {enabled ? (
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => confirmRef.current?.showModal()}
          >
            <RotateCcw aria-hidden="true" />
            {t("settings.demo.reset")}
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        ref={confirmRef}
        title={t("settings.demo.resetTitle")}
        body={t("settings.demo.resetBody")}
        confirmLabel={t("settings.demo.resetConfirm")}
        busy={reset.isPending}
        onConfirm={() => {
          reset.mutate();
        }}
      />
    </div>
  );
}
