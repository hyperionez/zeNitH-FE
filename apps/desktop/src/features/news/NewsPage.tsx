import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { newsQueryOptions } from "@/app/api";
import { NewsHeadline } from "@/components/NewsHeadline";
import { TableSkeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { formatDateTime, formatList } from "@/lib/format";

export function NewsPage() {
  const { t } = useTranslation();
  const id = useId();
  const news = useQuery(newsQueryOptions);
  const now = news.dataUpdatedAt;
  return (
    <QueryState
      data={news.data}
      isPending={news.isPending}
      error={news.error}
      failureReason={news.failureReason}
      failureCount={news.failureCount}
      skeleton={<TableSkeleton columns={1} rows={8} />}
    >
      {(digest) => (
        <section
          aria-labelledby={id}
          className="flex max-w-3xl flex-col gap-4 rounded-xl border bg-card p-5 text-sm text-card-foreground"
        >
          <header className="flex flex-col gap-1">
            <h2 id={id} className="text-base font-medium">
              {t("news.caption")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("news.updated", {
                time: formatDateTime(new Date(now).toISOString()),
              })}
            </p>
          </header>
          {digest.failed_sources.length > 0 ? (
            <p role="status" className="text-muted-foreground">
              {t("news.failedSources", {
                sources: formatList(digest.failed_sources),
              })}
            </p>
          ) : null}
          {digest.articles.length === 0 ? (
            <p className="text-muted-foreground">{t("news.empty")}</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {digest.articles.map((article) => (
                <li key={article.link} className="py-3 first:pt-0 last:pb-0">
                  <NewsHeadline article={article} now={now} showSummary />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </QueryState>
  );
}
