import { useEffect, useId, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Eye, EyeOff, KeyRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { inputClass } from "@/components/events/form-fields";
import { Button } from "@/components/ui/button";
import { useDeleteAiApiKey, useSaveAiSettings } from "./api";

export function ApiKeyForm({
  hasKey,
  titleId,
}: {
  hasKey: boolean;
  titleId: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const deleteRef = useRef<HTMLDialogElement>(null);
  const [replacing, setReplacing] = useState(false);
  const [shown, setShown] = useState(false);
  const save = useSaveAiSettings();
  const remove = useDeleteAiApiKey();
  const editing = !hasKey || replacing;
  const ShowIcon = shown ? EyeOff : Eye;
  const failure = save.error ?? remove.error;

  useEffect(() => {
    if (replacing) {
      inputRef.current?.focus();
    }
  }, [replacing]);

  return (
    <div className="flex flex-col gap-3">
      <h3 id={titleId} className="font-medium">
        {t("settings.ai.keyTitle")}
      </h3>
      {editing ? (
        <form
          aria-labelledby={titleId}
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.elements.namedItem("api-key");
            if (!(input instanceof HTMLInputElement)) {
              return;
            }
            const key = input.value.trim();
            input.value = "";
            if (key === "") {
              input.focus();
              input.reportValidity();
              return;
            }
            setShown(false);
            save.saveKey(key, {
              onSuccess: () => {
                setReplacing(false);
                notify({ tone: "success", title: t("settings.ai.keySaved") });
              },
            });
          }}
        >
          <label htmlFor={`${id}-key`} className="font-medium">
            {t("settings.ai.keyLabel")}
          </label>
          <p id={`${id}-hint`} className="text-muted-foreground">
            {t("settings.ai.keyHint")}
          </p>
          <div className="flex items-center gap-1">
            <input
              ref={inputRef}
              id={`${id}-key`}
              name="api-key"
              type={shown ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              required
              aria-describedby={`${id}-hint`}
              className={inputClass}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-pressed={shown}
              aria-label={t("settings.ai.showKey")}
              onClick={() => {
                setShown(!shown);
              }}
            >
              <ShowIcon />
            </Button>
          </div>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending}>
              {t("settings.ai.saveKey")}
            </Button>
            {replacing ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setShown(false);
                  setReplacing(false);
                }}
              >
                {t("settings.ai.cancelReplace")}
              </Button>
            ) : null}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-1.5">
            <KeyRound aria-hidden="true" className="size-4" />
            <CircleCheck aria-hidden="true" className="size-4 text-gain" />
            {t("settings.ai.keyStored")}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setReplacing(true);
            }}
          >
            {t("settings.ai.replaceKey")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-destructive"
            onClick={() => deleteRef.current?.showModal()}
          >
            {t("settings.ai.deleteKey")}
          </Button>
        </div>
      )}
      {failure === null ? null : (
        <p
          role="alert"
          className="flex items-center gap-1 text-sm text-destructive"
        >
          <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
          {t(errorMessageKey(failure))}
        </p>
      )}
      <ConfirmDialog
        ref={deleteRef}
        title={t("settings.ai.deleteTitle")}
        body={t("settings.ai.deleteBody")}
        confirmLabel={t("settings.ai.deleteKey")}
        busy={remove.isPending}
        onConfirm={() => {
          remove.mutate(undefined, {
            onSuccess: () => {
              notify({ tone: "success", title: t("settings.ai.keyDeleted") });
            },
          });
        }}
      />
    </div>
  );
}
