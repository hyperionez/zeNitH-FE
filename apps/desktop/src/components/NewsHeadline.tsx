import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useOpenNewsArticle } from "@/app/api";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import type { NewsArticleDto } from "@/app/types";
import { formatDateTime, formatRelativeTime } from "@/lib/format";

export function NewsHeadline({
  article,
  now,
  showSummary = false,
}: {
  article: NewsArticleDto;
  now: number;
  showSummary?: boolean;
}) {
  const { t } = useTranslation();
  const opener = useOpenNewsArticle((error) => {
    notify({
      tone: "error",
      title: t("news.openFailed"),
      description: t(errorMessageKey(error)),
    });
  });
  return (
    <div className="flex flex-col gap-1">
      <a
        href={article.link}
        onClick={(event) => {
          event.preventDefault();
          opener.mutate(article.link);
        }}
        className="font-medium text-link underline underline-offset-4"
      >
        {article.title}{" "}
        <ExternalLink aria-hidden="true" className="inline size-3.5" />
        <span className="sr-only">{t("news.opensInBrowser")}</span>
      </a>
      <p className="text-xs text-muted-foreground">
        {article.source} ·{" "}
        <time
          dateTime={article.published_at}
          title={formatDateTime(article.published_at)}
        >
          {formatRelativeTime(Date.parse(article.published_at), now)}
        </time>
      </p>
      {showSummary && article.summary ? (
        <p className="text-muted-foreground">{article.summary}</p>
      ) : null}
    </div>
  );
}
