import { useId, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { errorMessageKey } from "@/app/errors";
import { Skeleton } from "@/components/Skeleton";
import { useSpotlight } from "@/components/useSpotlight";

export function InsightCard<T>({
  title,
  badge,
  data,
  error,
  children,
  ref,
}: {
  title: string;
  badge?: ReactNode;
  data: T | undefined;
  error?: unknown;
  children: (data: T) => ReactNode;
  ref?: Ref<HTMLElement>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const spotlight = useSpotlight();
  const loading = data === undefined && !error;
  return (
    <article
      ref={ref}
      aria-labelledby={id}
      aria-busy={loading}
      onPointerMove={spotlight}
      className="zenith-card zenith-card--spotlight flex flex-col gap-4 p-5 text-sm"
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
