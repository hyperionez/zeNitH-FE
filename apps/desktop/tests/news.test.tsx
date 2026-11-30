import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import type { NewsArticleDto } from "@/app/types";
import { commands } from "./commands";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

function article(index: number, source = "Alpha"): NewsArticleDto {
  return {
    source,
    title: `Headline ${String(index)}`,
    link: `https://news.test/${String(index)}`,
    published_at: `2026-11-2${String(index)}T08:00:00.000000Z`,
    summary: `Summary ${String(index)}`,
  };
}

beforeEach(async () => {
  vi.resetAllMocks();
  await i18next.changeLanguage("en");
  clearAll();
  commands.getNews.mockResolvedValue({
    articles: [article(4), article(3, "Beta"), article(2), article(1)],
    failed_sources: ["Gamma", "Delta"],
  });
  commands.openNewsArticle.mockResolvedValue(null);
});

describe("news", () => {
  it("lists articles with source and summary and opens a headline outside the app", async () => {
    const user = userEvent.setup();
    renderAppAt("/news");

    const list = await screen.findByRole("list", {}, slow);
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[1]).toHaveTextContent("Headline 3");
    expect(items[1]).toHaveTextContent("Beta");
    expect(items[1]).toHaveTextContent("Summary 3");
    expect(
      screen.getByText(
        "Could not reach Gamma and Delta. Showing the other sources.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "News" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    const headline = within(items[0]).getByRole("link", {
      name: "Headline 4 (opens in your browser)",
    });
    expect(headline).toHaveAttribute("href", "https://news.test/4");
    await user.click(headline);

    expect(commands.openNewsArticle).toHaveBeenCalledWith(
      "https://news.test/4",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("News");
  });

  it("reports a refused link instead of failing silently", async () => {
    const user = userEvent.setup();
    commands.openNewsArticle.mockRejectedValue({
      kind: "not_found",
      message: "the link is not in the latest news",
    });
    renderAppAt("/news");

    await user.click(
      await screen.findByRole("link", { name: /Headline 4/ }, slow),
    );

    expect(
      await screen.findAllByText("The article could not be opened.", {}, slow),
    ).not.toHaveLength(0);
  });

  it("shows why the page is empty when no source answers", async () => {
    commands.getNews.mockRejectedValue({
      kind: "news_source",
      message: "no news source could be reached",
    });
    renderAppAt("/news");

    expect(
      await screen.findByText(
        /No news source could be reached\. Try again later\./,
        {},
        slow,
      ),
    ).toBeInTheDocument();
  });
});
