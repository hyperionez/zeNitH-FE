import { useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { llmTelemetryQueryOptions } from "@/app/api";
import { errorMessageKey, isNotConfigured } from "@/app/errors";
import { notify } from "@/app/notifications";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { formatCount, formatPercent } from "@/lib/format";
import { readStorage, writeStorage } from "@/lib/storage";
import { useClearLlmCache } from "./api";

const periods = [7, 30] as const;
const periodLabels = {
  7: "settings.ai.days.7",
  30: "settings.ai.days.30",
} as const;
const periodKey = "ai-usage-days";

function storedPeriod() {
  return periods.find((days) => String(days) === readStorage(periodKey)) ?? 7;
}

function seconds(milliseconds: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
    milliseconds / 1000,
  );
}

export function UsagePanel() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const clearRef = useRef<HTMLDialogElement>(null);
  const [days, setDays] = useState(storedPeriod);
  const usage = useQuery(llmTelemetryQueryOptions(days));
  const clear = useClearLlmCache();
  const data = usage.data;
  const term = (key: string) => `${id}-${key}`;

  const rows =
    data === undefined
      ? []
      : ([
          ["calls", "settings.ai.calls", formatCount(data.total_calls)],
          [
            "input",
            "settings.ai.inputTokens",
            formatCount(data.total_input_tokens),
          ],
          [
            "output",
            "settings.ai.outputTokens",
            formatCount(data.total_output_tokens),
          ],
          [
            "limited",
            "settings.ai.rateLimited",
            formatCount(data.rate_limited_calls),
          ],
          ["failed", "settings.ai.failed", formatCount(data.error_calls)],
          [
            "latency",
            "settings.ai.avgLatency",
            data.avg_latency_ms === null
              ? "-"
              : t("settings.ai.seconds", {
                  value: seconds(data.avg_latency_ms, i18n.language),
                }),
          ],
        ] as const);

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-medium">{t("settings.ai.usageTitle")}</h3>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="sr-only">{t("settings.ai.period")}</legend>
        {periods.map((option) => (
          <label key={option} className="flex min-h-6 items-center gap-2">
            <input
              type="radio"
              name={`${id}-period`}
              checked={days === option}
              onChange={() => {
                setDays(option);
                writeStorage(periodKey, String(option));
              }}
              className="size-4 accent-primary"
            />
            {t(periodLabels[option])}
          </label>
        ))}
      </fieldset>
      {usage.isError && isNotConfigured(usage.error) ? (
        <p className="text-muted-foreground">
          {t("settings.ai.usageFailed")} {t(errorMessageKey(usage.error))}
        </p>
      ) : usage.isError ? (
        <p role="alert" className="text-destructive">
          {t("settings.ai.usageFailed")} {t(errorMessageKey(usage.error))}
        </p>
      ) : data === undefined ? null : data.total_calls === 0 ? (
        <p className="text-muted-foreground">
          {t("settings.ai.usageEmpty", { count: days })}
        </p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 tabular-nums">
          <dt id={term("cache")} className="text-muted-foreground">
            {t("settings.ai.fromCache")}
          </dt>
          <dd className="flex items-center gap-2">
            {data.cache_hit_rate === null ? (
              "-"
            ) : (
              <>
                <meter
                  min={0}
                  max={1}
                  value={data.cache_hit_rate}
                  aria-labelledby={term("cache")}
                  className="w-24"
                />
                {formatPercent(data.cache_hit_rate)}
              </>
            )}
          </dd>
          {rows.map(([key, label, value]) => (
            <div key={key} className="contents">
              <dt id={term(key)} className="text-muted-foreground">
                {t(label)}
              </dt>
              <dd aria-labelledby={term(key)}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Button
        type="button"
        variant="ghost"
        className="w-fit"
        onClick={() => clearRef.current?.showModal()}
      >
        {t("settings.ai.clearCache")}
      </Button>
      <ConfirmDialog
        ref={clearRef}
        title={t("settings.ai.clearCacheTitle")}
        body={t("settings.ai.clearCacheBody")}
        confirmLabel={t("settings.ai.clearCacheAction")}
        busy={clear.isPending}
        onConfirm={() => {
          clear.mutate(undefined, {
            onSuccess: (count) => {
              notify({
                tone: "success",
                title: t("settings.ai.cacheCleared", { count }),
              });
            },
            onError: (error) => {
              notify({
                tone: "error",
                title: t("settings.ai.saveFailed"),
                description: t(errorMessageKey(error)),
              });
            },
          });
        }}
      />
    </div>
  );
}
