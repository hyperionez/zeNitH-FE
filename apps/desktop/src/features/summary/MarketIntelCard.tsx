import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { newsQueryOptions } from "@/app/api";
import { NewsHeadline } from "@/components/NewsHeadline";
import { InsightCard } from "./InsightCard";

const headlineCount = 3;

export function MarketIntelCard() {
  const { t } = useTranslation();
  const news = useQuery(newsQueryOptions);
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
              </li>
            ))}
          </ul>
        )
      }
    </InsightCard>
  );
}
