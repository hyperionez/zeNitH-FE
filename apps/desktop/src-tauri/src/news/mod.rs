use std::time::{Duration, Instant};

use adapter_news::RssFeed;
use ledger_app::{NewsDigest, NewsSource, latest_news};
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::{
    commands::AppState,
    dto::timestamp_text,
    error::{CommandError, CommandErrorKind},
    market::SingleFlight,
};

pub const NEWS_REUSE_FOR: Duration = Duration::from_secs(15 * 60);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct NewsArticleDto {
    pub source: String,
    pub title: String,
    pub link: String,
    pub published_at: String,
    pub summary: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct NewsDigestDto {
    pub articles: Vec<NewsArticleDto>,
    pub failed_sources: Vec<String>,
}

pub struct NewsServices {
    feeds: Vec<RssFeed>,
    latest: SingleFlight<NewsDigestDto, CommandError>,
}

impl NewsServices {
    pub fn public() -> Self {
        Self {
            feeds: RssFeed::defaults().unwrap_or_default(),
            latest: SingleFlight::new(),
        }
    }
}

pub fn news_digest_dto(digest: NewsDigest) -> Result<NewsDigestDto, CommandError> {
    if digest.articles.is_empty() && !digest.failed_sources.is_empty() {
        return Err(CommandError::new(
            CommandErrorKind::NewsSource,
            "no news source could be reached",
        ));
    }
    Ok(NewsDigestDto {
        articles: digest
            .articles
            .into_iter()
            .map(|article| NewsArticleDto {
                source: article.source,
                title: article.title,
                link: article.link,
                published_at: timestamp_text(article.published_at),
                summary: article.summary,
            })
            .collect(),
        failed_sources: digest.failed_sources,
    })
}

pub async fn news_view(sources: &[impl NewsSource]) -> Result<NewsDigestDto, CommandError> {
    if sources.is_empty() {
        return Err(CommandError::new(
            CommandErrorKind::Internal,
            "news client is unavailable",
        ));
    }
    news_digest_dto(latest_news(sources).await)
}

pub fn is_listed_link(digest: Option<&NewsDigestDto>, link: &str) -> bool {
    digest.is_some_and(|digest| digest.articles.iter().any(|article| article.link == link))
}

#[tauri::command]
#[specta::specta]
pub async fn get_news(state: State<'_, AppState>) -> Result<NewsDigestDto, CommandError> {
    let news = &state.news;
    news.latest
        .run(Instant::now(), NEWS_REUSE_FOR, news_view(&news.feeds))
        .await
}

#[tauri::command]
#[specta::specta]
pub async fn open_news_article(
    app: AppHandle,
    state: State<'_, AppState>,
    link: String,
) -> Result<(), CommandError> {
    if !is_listed_link(state.news.latest.last_success().await.as_ref(), &link) {
        return Err(CommandError::new(
            CommandErrorKind::NotFound,
            "the link is not in the latest news",
        ));
    }
    app.opener()
        .open_url(link, None::<&str>)
        .map_err(|_| CommandError::new(CommandErrorKind::Internal, "the link could not be opened"))
}

#[cfg(test)]
mod tests;
