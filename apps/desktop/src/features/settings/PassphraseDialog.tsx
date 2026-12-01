import { useId, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { dialogClass, isOwnEvent, markAutofocus } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { useSetBackupPassphrase } from "./api";

const minimumLength = 12;
const strongLength = 20;
const maximumLength = 256;

export function passphraseLength(value: string) {
  return Array.from(value.normalize("NFC")).length;
}

function strengthOf(length: number) {
  if (length < minimumLength) {
    return "tooShort";
  }
  return length < strongLength ? "fair" : "strong";
}

export function PassphraseDialog({
  hasPassphrase,
  disabled,
}: {
  hasPassphrase: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [length, setLength] = useState(0);
  const [shown, setShown] = useState(false);
  const save = useSetBackupPassphrase();
  const strength = strengthOf(length);
  const ShowIcon = shown ? EyeOff : Eye;
  const inputId = `${id}-passphrase`;

  function reset() {
    formRef.current?.reset();
    setLength(0);
    setShown(false);
    save.reset();
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => dialogRef.current?.showModal()}
      >
        {t(
          hasPassphrase
            ? "settings.backup.changePassphrase"
            : "settings.backup.setPassphrase",
        )}
      </Button>
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby={`${id}-title`}
        onClose={(event) => {
          if (isOwnEvent(event)) {
            event.currentTarget.returnValue = "";
            reset();
          }
        }}
        className={`${dialogClass} w-[min(32rem,calc(100%-2rem))]`}
      >
        <form
          ref={formRef}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.elements.namedItem("passphrase");
            if (!(input instanceof HTMLInputElement)) {
              return;
            }
            const value = input.value;
            input.value = "";
            setLength(0);
            save.submit(value, {
              onSuccess: () => {
                dialogRef.current?.close();
                notify({
                  tone: "success",
                  title: t("settings.backup.passphraseSaved"),
                });
              },
            });
          }}
        >
          <h2 id={`${id}-title`} className="text-base font-medium">
            {t(
              hasPassphrase
                ? "settings.backup.changePassphrase"
                : "settings.backup.setPassphrase",
            )}
          </h2>
          <ul className="flex list-disc flex-col gap-1 ps-5 text-muted-foreground">
            <li>{t("settings.backup.passphraseLoss")}</li>
            {hasPassphrase ? (
              <li>{t("settings.backup.passphraseOldFiles")}</li>
            ) : null}
          </ul>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="font-medium">
              {t("settings.backup.newPassphrase")}
            </label>
            <p id={`${id}-hint`} className="text-muted-foreground">
              {t("settings.backup.passphraseHint")}
            </p>
            <div className="flex items-center gap-1">
              <input
                ref={markAutofocus}
                id={inputId}
                name="passphrase"
                type={shown ? "text" : "password"}
                autoComplete="new-password"
                spellCheck={false}
                required
                minLength={minimumLength}
                maxLength={maximumLength}
                aria-describedby={`${id}-hint ${id}-strength`}
                onInput={(event) => {
                  setLength(passphraseLength(event.currentTarget.value));
                }}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 user-invalid:border-2 user-invalid:border-destructive"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-pressed={shown}
                aria-label={t("settings.backup.showPassphrase")}
                onClick={() => {
                  setShown(!shown);
                }}
              >
                <ShowIcon />
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <meter
                min={0}
                max={strongLength + 4}
                low={minimumLength}
                high={strongLength}
                optimum={strongLength + 4}
                value={Math.min(length, strongLength + 4)}
                aria-labelledby={`${id}-strength`}
                className="h-2 w-40"
              />
              <span id={`${id}-strength`}>
                {t(`settings.backup.strength.${strength}`, { count: length })}
              </span>
            </div>
          </div>
          <label className="flex min-h-11 items-start gap-2">
            <input
              type="checkbox"
              name="stored"
              required
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            {t("settings.backup.storedOutside")}
          </label>
          {save.isError ? (
            <p role="alert" className="text-destructive">
              {t(errorMessageKey(save.error))}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => dialogRef.current?.close()}
            >
              {t("settings.backup.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {t("settings.backup.savePassphrase")}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
