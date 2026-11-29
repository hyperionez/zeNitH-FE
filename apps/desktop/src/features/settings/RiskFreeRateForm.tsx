import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { marketSettingsQueryOptions, useSetRiskFreeRate } from "./api";

const ratePattern = "-?[0-9]{1,3}([.,][0-9]{1,6})?";

export function RiskFreeRateForm() {
  const { t } = useTranslation();
  const id = useId();
  const settings = useQuery(marketSettingsQueryOptions);
  const save = useSetRiskFreeRate();
  if (settings.data === undefined) {
    return settings.error ? (
      <p className="text-sm text-muted-foreground">
        {t(errorMessageKey(settings.error))}
      </p>
    ) : (
      <Skeleton className="h-9 w-48" />
    );
  }
  const errorId = `${id}-error`;
  return (
    <form
      className="flex flex-col gap-2 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("rate");
        const percent =
          typeof value === "string" ? value.trim().replace(",", ".") : "";
        save.mutate(percent, {
          onSuccess: () => {
            notify({ tone: "success", title: t("settings.riskFree.saved") });
          },
        });
      }}
    >
      <label htmlFor={`${id}-rate`} className="font-medium">
        {t("settings.riskFree.label")}
      </label>
      <p id={`${id}-hint`} className="text-muted-foreground">
        {t("settings.riskFree.hint")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1">
          <input
            id={`${id}-rate`}
            name="rate"
            type="text"
            inputMode="decimal"
            required
            pattern={ratePattern}
            defaultValue={settings.data.risk_free_rate_percent}
            key={settings.data.risk_free_rate_percent}
            aria-invalid={save.isError}
            aria-describedby={
              save.isError ? `${id}-hint ${errorId}` : `${id}-hint`
            }
            className="h-9 w-28 rounded-lg border border-input bg-transparent px-2.5 text-end tabular-nums user-invalid:border-2 user-invalid:border-destructive aria-invalid:border-2 aria-invalid:border-destructive"
          />
          <span aria-hidden="true">%</span>
        </span>
        <Button type="submit" variant="outline" disabled={save.isPending}>
          {t("settings.riskFree.save")}
        </Button>
      </div>
      {save.isError ? (
        <p id={errorId} role="alert" className="text-destructive">
          <span className="sr-only">
            {t("settings.connection.errorPrefix")}
          </span>
          {t("settings.riskFree.invalid")}
        </p>
      ) : null}
    </form>
  );
}
