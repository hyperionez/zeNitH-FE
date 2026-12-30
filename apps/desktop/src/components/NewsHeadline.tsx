import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useOpenNewsArticle } from "@/app/api";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import type { NewsArticleDto } from "@/app/types";
import { formatDateTime, formatRelativeTime } from "@/lib/format";

function isWebLink(link: string) {
  try {
    const { protocol } = new URL(link);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function NewsHeadline({
  article,
  now,
  showSummary = false,
  variant = "list",
}: {
  article: NewsArticleDto;
  now: number;
  showSummary?: boolean;
  variant?: "list" | "card";
}) {
  const { t } = useTranslation();
  const opener = useOpenNewsArticle((error) => {
    notify({
      tone: "error",
      title: t("news.openFailed"),
      description: t(errorMessageKey(error)),
    });
  });
  const card = variant === "card";
  const link = isWebLink(article.link) ? (
    <a
      href={article.link}
      draggable={false}
      onClick={(event) => {
        event.preventDefault();
        opener.mutate(article.link);
      }}
      onAuxClick={(event) => {
        event.preventDefault();
        if (event.button === 1) {
          opener.mutate(article.link);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
      onDragStart={(event) => {
        event.preventDefault();
      }}
      className={
        card
          ? "news-link"
          : "font-medium text-link underline underline-offset-4"
      }
    >
      {article.title}{" "}
      {card ? null : (
        <ExternalLink aria-hidden="true" className="inline size-3.5" />
      )}
      <span className="sr-only">{t("news.opensInBrowser")}</span>
    </a>
  ) : (
    <span className="font-medium">{article.title}</span>
  );
  const meta = (
    <>
      {article.source} ·{" "}
      <time
        dateTime={article.published_at}
        title={formatDateTime(article.published_at)}
      >
        {formatRelativeTime(Date.parse(article.published_at), now)}
      </time>
    </>
  );
  const summary =
    showSummary && article.summary ? (
      <p className={card ? "news-summary" : "text-muted-foreground"}>
        {article.summary}
      </p>
    ) : null;
  if (card) {
    return (
      <div className="flex flex-col gap-2">
        <h3 className="news-title">{link}</h3>
        {summary}
        <p className="news-meta">
          <span>{meta}</span>
          {isWebLink(article.link) ? (
            <ExternalLink aria-hidden="true" className="news-meta-icon" />
          ) : null}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      {link}
      <p className="text-xs text-muted-foreground">{meta}</p>
      {summary}
    </div>
  );
}
