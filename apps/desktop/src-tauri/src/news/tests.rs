use chrono::{DateTime, Utc};
use ledger_app::{AppError, NewsArticle};
use tauri::async_runtime::block_on;

use super::*;

struct FakeFeed {
    name: &'static str,
    articles: Option<Vec<NewsArticle>>,
}

impl NewsSource for FakeFeed {
    fn name(&self) -> &str {
        self.name
    }

    async fn articles(&self) -> Result<Vec<NewsArticle>, AppError> {
        self.articles
            .clone()
            .ok_or_else(|| AppError::NewsSource(format!("{}: secret detail", self.name)))
    }
}

fn article(source: &str, title: &str, link: &str, published_at: &str) -> NewsArticle {
    NewsArticle {
        source: source.to_string(),
        title: title.to_string(),
        link: link.to_string(),
        published_at: published_at.parse::<DateTime<Utc>>().unwrap_or_default(),
        summary: Some(format!("{title} summary")),
    }
}

fn digest_with(link: &str) -> NewsDigestDto {
    NewsDigestDto {
        articles: vec![NewsArticleDto {
            source: "Alpha".into(),
            title: "Headline".into(),
            link: link.into(),
            published_at: "2026-11-20T03:00:00.000000Z".into(),
            summary: None,
        }],
        failed_sources: vec![],
    }
}

#[test]
fn news_view_sends_newest_first_with_text_timestamps_and_failed_sources() {
    let feeds = [
        FakeFeed {
            name: "Alpha",
            articles: Some(vec![
                article(
                    "Alpha",
                    "Older",
                    "https://alpha.test/older",
                    "2026-11-19T08:00:00Z",
                ),
                article(
                    "Alpha",
                    "Newer",
                    "https://alpha.test/newer",
                    "2026-11-20T09:30:00Z",
                ),
            ]),
        },
        FakeFeed {
            name: "Beta",
            articles: None,
        },
    ];

    let view = block_on(news_view(&feeds));

    assert_eq!(
        view,
        Ok(NewsDigestDto {
            articles: vec![
                NewsArticleDto {
                    source: "Alpha".into(),
                    title: "Newer".into(),
                    link: "https://alpha.test/newer".into(),
                    published_at: "2026-11-20T09:30:00.000000Z".into(),
                    summary: Some("Newer summary".into()),
                },
                NewsArticleDto {
                    source: "Alpha".into(),
                    title: "Older".into(),
                    link: "https://alpha.test/older".into(),
                    published_at: "2026-11-19T08:00:00.000000Z".into(),
                    summary: Some("Older summary".into()),
                },
            ],
            failed_sources: vec!["Beta".into()],
        })
    );
}

#[test]
fn news_view_fails_without_detail_when_every_source_fails() {
    let feeds = [
        FakeFeed {
            name: "Alpha",
            articles: None,
        },
        FakeFeed {
            name: "Beta",
            articles: None,
        },
    ];

    let error = block_on(news_view(&feeds)).err();

    assert_eq!(
        error.as_ref().map(|error| error.kind),
        Some(CommandErrorKind::NewsSource)
    );
    assert!(error.is_some_and(|error| !error.message.contains("secret")));
}

#[test]
fn news_view_fails_when_no_feed_client_exists() {
    let error = block_on(news_view(&[] as &[FakeFeed])).err();

    assert_eq!(
        error.map(|error| error.kind),
        Some(CommandErrorKind::Internal)
    );
}

#[test]
fn only_links_from_the_latest_successful_digest_can_be_opened() {
    let flight = SingleFlight::<NewsDigestDto, CommandError>::new();
    let listed = "https://alpha.test/listed";

    block_on(async {
        assert!(!is_listed_link(
            flight.last_success().await.as_ref(),
            listed
        ));

        let _ = flight
            .run(Instant::now(), Duration::ZERO, async {
                Ok(digest_with(listed))
            })
            .await;
        let latest = flight.last_success().await;
        assert!(is_listed_link(latest.as_ref(), listed));
        assert!(!is_listed_link(latest.as_ref(), "https://evil.test/listed"));
        assert!(!is_listed_link(
            latest.as_ref(),
            "file:///C:/Windows/System32/calc.exe"
        ));

        let _ = flight
            .run(
                Instant::now() + Duration::from_millis(1),
                Duration::ZERO,
                async { Err(CommandError::new(CommandErrorKind::NewsSource, "down")) },
            )
            .await;
        assert!(!is_listed_link(
            flight.last_success().await.as_ref(),
            listed
        ));
    });
}
