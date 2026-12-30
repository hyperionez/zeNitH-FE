import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  RotateCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { newsQueryOptions } from "@/app/api";
import type { NewsArticleDto } from "@/app/types";
import { NewsHeadline } from "@/components/NewsHeadline";
import { Skeleton } from "@/components/Skeleton";
import { QueryState } from "@/components/StateCards";
import { Button } from "@/components/ui/button";
import { useSpotlight } from "@/components/useSpotlight";
import { formatDateTime, formatList } from "@/lib/format";
import "./news.css";

const skeletonHeights = [140, 190, 160, 210, 150, 175];
const freshWindow = 2 * 60 * 60 * 1000;

function NewsSkeleton() {
  return (
    <div aria-hidden="true" className="news-skeleton">
      {skeletonHeights.map((height) => (
        <div key={height} style={{ blockSize: height }}>
          <Skeleton className="size-full rounded-2xl" />
        </div>
      ))}
    </div>
  );
}

function NewsCard({
  article,
  now,
  media,
}: {
  article: NewsArticleDto;
  now: number;
  media: "wide" | "tall" | null;
}) {
  const spotlight = useSpotlight();
  const fresh = now - Date.parse(article.published_at) < freshWindow;
  return (
    <li
      onPointerMove={spotlight}
      data-fresh={fresh ? "" : undefined}
      className="news-card zenith-glass-card zenith-card--spotlight"
    >
      {media === null ? null : (
        <div aria-hidden="true" className="news-media" data-ratio={media}>
          <ImageIcon className="size-6" />
        </div>
      )}
      <div className="news-body">
        <NewsHeadline article={article} now={now} variant="card" showSummary />
      </div>
    </li>
  );
}

function mediaFor(index: number) {
  if (index % 3 !== 0) {
    return null;
  }
  return index % 6 === 0 ? "wide" : "tall";
}

function useScrollEdges(itemCount: number) {
  const ref = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const update = useCallback(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const start = element.scrollLeft <= 1;
    const end =
      element.scrollLeft + element.clientWidth >= element.scrollWidth - 1;
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }, []);
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === "undefined") {
      return;
    }
    element.scrollLeft = 0;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [update, itemCount]);
  const page = (direction: 1 | -1) => {
    const element = ref.current;
    element?.scrollBy({ left: direction * (element.clientWidth + 16) });
  };
  return {
    ref,
    edges: itemCount === 0 ? { start: true, end: true } : edges,
    update,
    page,
  };
}

function NewsBoard({
  articles,
  failedSources,
  updatedAt,
  onReload,
}: {
  articles: NewsArticleDto[];
  failedSources: string[];
  updatedAt: number;
  onReload: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [source, setSource] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const sources = [...new Set(articles.map((article) => article.source))];
  const activeSource =
    source !== null && sources.includes(source) ? source : null;
  const needle = search.trim().toLocaleLowerCase();
  const visible = articles.filter(
    (article) =>
      (activeSource === null || article.source === activeSource) &&
      `${article.title} ${article.summary ?? ""}`
        .toLocaleLowerCase()
        .includes(needle),
  );
  const { ref, edges, update, page } = useScrollEdges(visible.length);
  return (
    <section aria-labelledby={id} className="news-board">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id={id} className="text-lg font-semibold">
            {t("news.caption")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("news.updated", {
              time: formatDateTime(new Date(updatedAt).toISOString()),
            })}
            {" · "}
            {t("news.articleCount", { count: articles.length })}
            {" · "}
            {t("news.sourceCount", { count: sources.length })}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onReload}>
            <RotateCw aria-hidden="true" />
            {t("news.reload")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("news.previous")}
            aria-disabled={edges.start}
            className="news-step"
            onClick={() => {
              page(-1);
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("news.next")}
            aria-disabled={edges.end}
            className="news-step"
            onClick={() => {
              page(1);
            }}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </header>
      {articles.length === 0 ? null : (
        <search className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label={t("news.sourceFilter")}
            className="flex flex-wrap gap-2"
          >
            {[null, ...sources].map((option) => (
              <button
                key={option ?? ""}
                type="button"
                aria-pressed={activeSource === option}
                className={cn("news-chip")}
                onClick={() => {
                  setSource(option);
                }}
              >
                {option ?? t("news.allSources")}
              </button>
            ))}
          </div>
          <input
            type="search"
            aria-label={t("news.search")}
            placeholder={t("news.search")}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
            className="news-search"
          />
        </search>
      )}
      {failedSources.length > 0 ? (
        <p role="status" className="caution-callout text-sm">
          {t("news.failedSources", { sources: formatList(failedSources) })}
        </p>
      ) : null}
      {visible.length === 0 ? (
        <div className="zenith-card flex flex-col items-start gap-3 p-5 text-sm">
          <p className="text-muted-foreground">
            {t(articles.length === 0 ? "news.empty" : "news.noMatch")}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (articles.length === 0) {
                onReload();
                return;
              }
              setSource(null);
              setSearch("");
            }}
          >
            {t(articles.length === 0 ? "news.retry" : "news.resetFilter")}
          </Button>
        </div>
      ) : (
        <ul ref={ref} onScroll={update} className="news-columns">
          {visible.map((article, index) => (
            <NewsCard
              key={article.link}
              article={article}
              now={updatedAt}
              media={mediaFor(index)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export function NewsPage() {
  const news = useQuery(newsQueryOptions);
  return (
    <QueryState
      data={news.data}
      isPending={news.isPending}
      error={news.error}
      failureReason={news.failureReason}
      failureCount={news.failureCount}
      skeleton={<NewsSkeleton />}
    >
      {(digest) => (
        <NewsBoard
          articles={digest.articles}
          failedSources={digest.failed_sources}
          updatedAt={news.dataUpdatedAt}
          onReload={() => {
            void news.refetch();
          }}
        />
      )}
    </QueryState>
  );
}
