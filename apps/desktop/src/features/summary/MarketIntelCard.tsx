import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { newsQueryOptions, useOpenNewsArticle } from "@/app/api";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { NewsHeadline } from "@/components/NewsHeadline";
import { InsightCard } from "./InsightCard";

const headlineCount = 3;

export function MarketIntelCard() {
  const { t } = useTranslation();
  const news = useQuery(newsQueryOptions);
  const opener = useOpenNewsArticle((error) => {
    notify({
      tone: "error",
      title: t("news.openFailed"),
      description: t(errorMessageKey(error)),
    });
  });
  return (
    <InsightCard
      title={t("summary.intel.title")}
      badge={
        <Link to="/news" className="text-link underline underline-offset-4">
          {t("summary.intel.seeAll")}
        </Link>
      }
      data={news.data}
      error={news.error}
    >
      {(digest) =>
        digest.articles.length === 0 ? (
          <p className="text-muted-foreground">{t("summary.intel.empty")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {digest.articles.slice(0, headlineCount).map((article) => (
              <li key={article.link}>
                <NewsHeadline article={article} now={news.dataUpdatedAt} />
                {article.summary ? (
                  <details className="intel-summary">
                    <summary className="w-fit cursor-pointer text-xs text-muted-foreground">
                      {t("summary.intel.expand")}
                    </summary>
                    <div className="intel-summary-body">
                      <p className="line-clamp-3">{article.summary}</p>
                      <button
                        type="button"
                        className="w-fit text-link underline underline-offset-4"
                        onClick={() => {
                          opener.mutate(article.link);
                        }}
                      >
                        {t("summary.intel.open")}{" "}
                        <span aria-hidden="true">↗</span>
                      </button>
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )
      }
    </InsightCard>
  );
}
