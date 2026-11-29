import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";

export function InsightCard<T>({
  title,
  badge,
  data,
  error,
  children,
}: {
  title: string;
  badge?: ReactNode;
  data: T | undefined;
  error?: unknown;
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const loading = data === undefined && !error;
  return (
    <article
      aria-labelledby={id}
      aria-busy={loading}
      className="flex flex-col gap-4 rounded-xl border bg-card p-5 text-sm text-card-foreground"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-base font-medium">
          {title}
        </h2>
        {badge}
      </header>
      {error ? (
        <p className="text-muted-foreground">{t(errorMessageKey(error))}</p>
      ) : data === undefined ? (
        <div className="flex flex-col gap-2">
          <span className="sr-only">{t("state.loading")}</span>
          <Skeleton className="w-2/3" />
          <Skeleton className="w-1/2" />
          <Skeleton className="w-3/4" />
        </div>
      ) : (
        children(data)
      )}
    </article>
  );
}
