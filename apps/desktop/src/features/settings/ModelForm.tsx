import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import type { AiSettingsDto } from "@/app/types";
import {
  describedBy,
  FormField,
  inputClass,
  useFieldErrors,
} from "@/components/events/form-fields";
import { Button } from "@/components/ui/button";
import { useSaveAiSettings } from "./api";

const modelPattern = String.raw`[A-Za-z0-9][A-Za-z0-9._\-]{0,127}`;
const modelFields = ["model", "fast_model"] as const;

export function ModelForm({ settings }: { settings: AiSettingsDto }) {
  const { t } = useTranslation();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const save = useSaveAiSettings();
  const fields = useFieldErrors(() => t("settings.ai.modelError"));
  const labels = {
    model: { label: "settings.ai.model", hint: "settings.ai.modelHint" },
    fast_model: {
      label: "settings.ai.fastModel",
      hint: "settings.ai.fastModelHint",
    },
  } as const;
  const defaults = {
    model: settings.default_model,
    fast_model: settings.default_fast_model,
  };

  return (
    <form
      ref={formRef}
      noValidate
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!fields.validate(form)) {
          return;
        }
        const data = new FormData(form);
        const text = (name: string) => {
          const value = data.get(name);
          return typeof value === "string" ? value.trim() : "";
        };
        save.save(
          { model: text("model"), fast_model: text("fast_model") },
          {
            onSuccess: () => {
              notify({ tone: "success", title: t("settings.ai.modelsSaved") });
            },
            onError: (error) => {
              notify({
                tone: "error",
                title: t("settings.ai.saveFailed"),
                description: t(errorMessageKey(error)),
              });
            },
          },
        );
      }}
    >
      <h3 id={`${id}-title`} className="font-medium">
        {t("settings.ai.modelTitle")}
      </h3>
      <p className="text-muted-foreground">{t("settings.ai.modelsHint")}</p>
      {modelFields.map((name) => {
        const fieldId = `${id}-${name}`;
        const invalid = fields.isInvalid(name);
        return (
          <FormField
            key={name}
            id={fieldId}
            label={t(labels[name].label)}
            hint={t(labels[name].hint)}
            error={t("settings.ai.modelError")}
            invalid={invalid}
          >
            <input
              id={fieldId}
              type="text"
              required
              pattern={modelPattern}
              maxLength={128}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              defaultValue={settings[name]}
              aria-describedby={describedBy(fieldId, true, invalid)}
              className={inputClass}
              {...fields.bind(name)}
            />
          </FormField>
        );
      })}
      <p aria-live="polite" className="sr-only">
        {fields.announcement}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {t("settings.ai.saveModels")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            const form = formRef.current;
            if (form === null) {
              return;
            }
            for (const name of modelFields) {
              const input = form.elements.namedItem(name);
              if (input instanceof HTMLInputElement) {
                input.value = defaults[name];
              }
            }
            fields.reset();
          }}
        >
          {t("settings.ai.resetModels")}
        </Button>
      </div>
    </form>
  );
}
