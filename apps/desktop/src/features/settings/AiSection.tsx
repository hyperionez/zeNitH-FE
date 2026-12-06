import { useId, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleAlert, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { aiSettingsQueryOptions } from "@/app/api";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { FormSkeleton } from "@/components/Skeleton";
import { PendingState } from "@/components/StateCards";
import { Switch } from "@/components/Switch";
import { ApiKeyForm } from "./ApiKeyForm";
import { useSaveAiSettings } from "./api";
import { BillingTierField } from "./BillingTierField";
import { CategoryFallback } from "./CategoryFallback";
import { ModelForm } from "./ModelForm";
import { UsagePanel } from "./UsagePanel";

export function AiSection() {
  const { t } = useTranslation();
  const id = useId();
  const tierRef = useRef<HTMLFieldSetElement>(null);
  const settings = useQuery(aiSettingsQueryOptions);
  const save = useSaveAiSettings();

  if (settings.isError) {
    return (
      <p role="alert" className="flex items-center gap-1 text-destructive">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
        {t("settings.ai.loadFailed")} {t(errorMessageKey(settings.error))}
      </p>
    );
  }
  if (settings.data === undefined) {
    return <PendingState skeleton={<FormSkeleton fields={4} />} />;
  }
  const ai = settings.data;
  const blocked = !ai.allowed_on_active_db;

  return (
    <div className="flex flex-col gap-8 text-sm">
      <div className="flex flex-col gap-2">
        <h3 className="font-medium">{t("settings.ai.statusTitle")}</h3>
        <p className="flex items-start gap-2">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t(`settings.ai.status.${ai.database_class}_${ai.billing_tier}`)}
        </p>
        {blocked ? (
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <Link
              to="/settings"
              search={{ section: "demo" }}
              className="text-link underline underline-offset-2"
            >
              {t("settings.ai.exits.demo")}
            </Link>
            <button
              type="button"
              onClick={() => {
                tierRef.current?.focus();
              }}
              className="text-link underline underline-offset-2"
            >
              {t("settings.ai.exits.tier")}
            </button>
            <Link
              to="/settings"
              search={{ section: "mcp" }}
              className="text-link underline underline-offset-2"
            >
              {t("settings.ai.exits.mcp")}
            </Link>
          </p>
        ) : null}
      </div>
      <ApiKeyForm hasKey={ai.has_api_key} titleId={`${id}-key`} />
      <BillingTierField ref={tierRef} settings={ai} />
      <ModelForm key={`${ai.model} ${ai.fast_model}`} settings={ai} />
      <Switch
        checked={ai.rpm_saver}
        label={t("settings.ai.rpmSaver")}
        hint={t("settings.ai.rpmSaverHint")}
        disabled={save.isPending}
        onChange={(next) => {
          save.save(
            { rpm_saver: next },
            {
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
      />
      <CategoryFallback blocked={blocked} />
      <UsagePanel />
    </div>
  );
}
