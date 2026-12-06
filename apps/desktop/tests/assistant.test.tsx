import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearConversation } from "@/app/conversation";
import { clearAll } from "@/app/notifications";
import { setAmountsHidden } from "@/app/privacy";
import type { AiSettingsDto, LlmTelemetryDto } from "@/app/types";
import type { AssistantReplyDto } from "@/features/assistant/api";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 15_000 };

const demoFree: AiSettingsDto = {
  provider: "gemini",
  model: "test-model",
  fast_model: "test-fast-model",
  default_model: "test-default-model",
  default_fast_model: "test-default-fast-model",
  billing_tier: "free",
  has_api_key: true,
  rpm_saver: false,
  database_class: "demo",
  allowed_on_active_db: true,
  privacy_block_reason: null,
};

const realFree: AiSettingsDto = {
  ...demoFree,
  database_class: "real",
  allowed_on_active_db: false,
  privacy_block_reason: "free_tier_on_real_database",
};

const usage: LlmTelemetryDto = {
  days: 7,
  total_calls: 12,
  cache_hits: 3,
  cache_hit_rate: "0.25",
  rate_limited_calls: 0,
  error_calls: 0,
  total_input_tokens: 1000,
  total_output_tokens: 500,
  avg_latency_ms: 1200,
};

function reply(overrides: Partial<AssistantReplyDto> = {}): AssistantReplyDto {
  return {
    answer_markdown: "Made-up answer about **AAA**.",
    from_cache: false,
    intent: "portfolio_summary",
    tool_sources: [
      { tool_name: "get_summary", arguments_summary: "{}", head_seq: 12 },
      { tool_name: "get_positions", arguments_summary: "{}", head_seq: 12 },
    ],
    created_proposal_batch_id: null,
    model: "test-model",
    input_tokens: 100,
    output_tokens: 50,
    latency_ms: 900,
    ...overrides,
  };
}

function failure(kind: string, retryAfter: number | null = null) {
  return Object.assign(new Error(kind), {
    kind,
    message: kind,
    reason: null,
    seq: null,
    new_seq: null,
    retry_after_seconds: retryAfter,
  });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.scrollIntoView = vi.fn();
  clearAll();
  clearConversation();
  localStorage.clear();
  await i18next.changeLanguage("id");
  commands.getAiSettings.mockResolvedValue(demoFree);
  commands.getLlmTelemetry.mockResolvedValue(usage);
  commands.askAssistant.mockResolvedValue(reply());
  commands.countPendingProposalBatches.mockResolvedValue(0);
});

afterEach(() => {
  setAmountsHidden(false);
  vi.useRealTimers();
});

async function openAssistant() {
  const router = renderAppAt("/assistant");
  const user = userEvent.setup();
  const composer = await screen.findByRole("textbox", {
    name: "Tanya asisten",
  });
  return { router, user, composer };
}

async function answerArticle(n = 1) {
  const heading = await screen.findByRole("heading", {
    level: 3,
    name: `Jawaban asisten ${String(n)}`,
  });
  const article = heading.closest("article");
  if (article === null) {
    throw new Error("answer article is missing");
  }
  return within(article);
}

describe("privacy guard", () => {
  it("shows the guard instead of the assistant", slow, async () => {
    commands.getAiSettings.mockResolvedValue(realFree);
    renderAppAt("/assistant");

    expect(
      await screen.findByRole(
        "heading",
        { name: "Data asli Anda tetap di perangkat ini" },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Ringkas portofolio saya" }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "Buka Mode Demo" }),
    ).toHaveAttribute("href", "/settings?section=demo");
    expect(screen.getByRole("link", { name: "Atur tier" })).toHaveAttribute(
      "href",
      "/settings?section=ai",
    );
    expect(screen.getByRole("link", { name: "Siapkan MCP" })).toHaveAttribute(
      "href",
      "/settings?section=mcp",
    );
    expect(commands.askAssistant).not.toHaveBeenCalled();
  });

  it("asks for an API key before anything else", slow, async () => {
    commands.getAiSettings.mockResolvedValue({
      ...demoFree,
      has_api_key: false,
    });
    renderAppAt("/assistant");

    expect(
      await screen.findByText("Asisten belum disiapkan"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("switches to the guard when a question is blocked", slow, async () => {
    commands.askAssistant.mockRejectedValue(failure("privacy_blocked"));
    const { user, composer } = await openAssistant();
    commands.getAiSettings.mockResolvedValue(realFree);

    await user.type(composer, "made-up question{Enter}");

    expect(
      await screen.findByRole("heading", {
        name: "Data asli Anda tetap di perangkat ini",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("made-up question")).toBeNull();
  });
});

describe("assistant errors", () => {
  it.each([
    [
      "llm_quota_exhausted",
      "Kuota harian habis",
      [
        ["Pakai tier berbayar", "/settings?section=ai"],
        ["Tanya lewat klien MCP di komputer ini", "/settings?section=mcp"],
      ],
    ],
    [
      "llm_auth",
      "API key ditolak",
      [["Pengaturan AI", "/settings?section=ai"]],
    ],
    [
      "ai_not_configured",
      "Asisten belum disiapkan",
      [["Pengaturan AI", "/settings?section=ai"]],
    ],
    [
      "tampered",
      "Riwayat ledger gagal diverifikasi",
      [["Buka Ringkasan", "/summary"]],
    ],
  ])("explains %s with its action", slow, async (kind, title, links) => {
    commands.askAssistant.mockRejectedValue(failure(kind));
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(title);
    for (const [name, href] of links) {
      expect(within(alert).getByRole("link", { name })).toHaveAttribute(
        "href",
        href,
      );
    }
  });

  it("retries the same question after a provider failure", slow, async () => {
    commands.askAssistant.mockRejectedValueOnce(failure("llm_unavailable"));
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Asisten tidak bisa menjawab");
    await user.click(within(alert).getByRole("button", { name: "Coba lagi" }));

    await answerArticle();
    expect(commands.askAssistant).toHaveBeenCalledTimes(2);
    expect(commands.askAssistant.mock.calls[1][0].question).toBe(
      "made-up question",
    );
  });

  it("holds the retry until the rate limit passes", slow, async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    commands.askAssistant.mockRejectedValueOnce(
      failure("llm_rate_limited", 30),
    );
    renderAppAt("/assistant");
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const composer = await screen.findByRole("textbox", {
      name: "Tanya asisten",
    });

    await user.type(composer, "made-up question{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Asisten sedang dibatasi");
    expect(alert).toHaveTextContent("Coba lagi dalam 30 detik.");
    const retry = within(alert).getByRole("button", { name: /^Coba lagi/ });
    expect(retry).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(retry).toBeEnabled();
  });

  it("marks only the latest error as an alert", slow, async () => {
    commands.askAssistant.mockRejectedValue(failure("llm_unavailable"));
    const { user, composer } = await openAssistant();

    await user.type(composer, "first made-up question{Enter}");
    await screen.findByRole("alert");
    await user.type(composer, "second made-up question{Enter}");

    await waitFor(() => {
      expect(
        within(screen.getByRole("region", { name: "Percakapan" })).getAllByText(
          "Asisten tidak bisa menjawab",
        ),
      ).toHaveLength(2);
    });
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it(
    "refreshes usage telemetry after a failed assistant call",
    slow,
    async () => {
      commands.askAssistant.mockRejectedValueOnce(
        failure("llm_rate_limited", 15),
      );
      const { user, composer } = await openAssistant();
      await waitFor(() => {
        expect(commands.getLlmTelemetry).toHaveBeenCalled();
      });
      const telemetryCalls = commands.getLlmTelemetry.mock.calls.length;

      await user.type(composer, "made-up question{Enter}");
      await screen.findByRole("alert");

      await waitFor(() => {
        expect(commands.getLlmTelemetry.mock.calls.length).toBeGreaterThan(
          telemetryCalls,
        );
      });
    },
  );
});

describe("quick prompts", () => {
  it("sends the prompt id with the label text", slow, async () => {
    const answer = deferred<AssistantReplyDto>();
    commands.askAssistant.mockReturnValue(answer.promise);
    const { user } = await openAssistant();

    await user.click(
      screen.getByRole("button", { name: "Ringkas portofolio saya" }),
    );

    expect(commands.askAssistant).toHaveBeenCalledWith({
      question: "Ringkas portofolio saya",
      quick_prompt: "portfolio_summary",
      locale: "id",
      conversation_history: [],
    });
    expect(
      screen.getByRole("button", { name: "Analisis risiko 90 hari terakhir" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Menjawab…" })).toBeDisabled();

    await act(async () => {
      answer.resolve(reply());
      await answer.promise;
    });
    await answerArticle();
    expect(
      screen.getByRole("button", { name: "Analisis risiko 90 hari terakhir" }),
    ).toBeEnabled();
  });

  it("sends the label in the active language", slow, async () => {
    await i18next.changeLanguage("en");
    renderAppAt("/assistant");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", {
        name: "Analyze risk over the last 90 days",
      }),
    );

    expect(commands.askAssistant).toHaveBeenCalledWith(
      expect.objectContaining({
        question: "Analyze risk over the last 90 days",
        quick_prompt: "risk_90d",
        locale: "en",
      }),
    );
  });

  it("sends the earlier turns as history", slow, async () => {
    const { user, composer } = await openAssistant();

    await user.type(composer, "first made-up question{Enter}");
    await answerArticle(1);
    await user.type(composer, "second made-up question{Enter}");
    await answerArticle(2);

    expect(commands.askAssistant.mock.calls[1][0]).toEqual({
      question: "second made-up question",
      quick_prompt: null,
      locale: "id",
      conversation_history: [
        { role: "user", text: "first made-up question" },
        { role: "assistant", text: "Made-up answer about **AAA**." },
      ],
    });
  });
});

describe("composer", () => {
  it("sends with Enter and keeps the focus", slow, async () => {
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");

    expect(commands.askAssistant).toHaveBeenCalledTimes(1);
    expect(composer).toHaveValue("");
    expect(composer).toHaveFocus();
  });

  it("adds a line with Shift+Enter", slow, async () => {
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up{Shift>}{Enter}{/Shift}question");

    expect(commands.askAssistant).not.toHaveBeenCalled();
    expect(composer).toHaveValue("made-up\nquestion");
  });

  it("does not send while an IME is composing", slow, async () => {
    const { user, composer } = await openAssistant();
    await user.type(composer, "made-up question");

    fireEvent.keyDown(composer, { key: "Enter", isComposing: true });
    fireEvent.keyDown(composer, { key: "Enter", keyCode: 229 });

    expect(commands.askAssistant).not.toHaveBeenCalled();
  });

  it("sends with Ctrl+Enter", slow, async () => {
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Control>}{Enter}{/Control}");

    expect(commands.askAssistant).toHaveBeenCalledTimes(1);
  });

  it("ignores a blank question", slow, async () => {
    const { user, composer } = await openAssistant();

    await user.type(composer, "   {Enter}");

    expect(commands.askAssistant).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Kirim" })).toBeDisabled();
  });
});

describe("answer meta", () => {
  it("names the data sources and links the ledger head", slow, async () => {
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");
    const answer = await answerArticle();

    expect(answer.getByText(/Sumber data:/)).toHaveTextContent(
      "Sumber data: Ringkasan · Posisi",
    );
    expect(answer.getByRole("link", { name: "s/d event #12" })).toHaveAttribute(
      "href",
      "/events/12",
    );
    expect(answer.queryByText("Dari cache · tidak memakai kuota")).toBeNull();
  });

  it("says when an answer came from the cache", slow, async () => {
    commands.askAssistant.mockResolvedValue(reply({ from_cache: true }));
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");
    const answer = await answerArticle();

    expect(
      answer.getByText("Dari cache · tidak memakai kuota"),
    ).toBeInTheDocument();
  });

  it("says when no portfolio data was used", slow, async () => {
    commands.askAssistant.mockResolvedValue(reply({ tool_sources: [] }));
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");
    const answer = await answerArticle();

    expect(
      answer.getByText("Tanpa data portofolio — jawaban umum."),
    ).toBeInTheDocument();
  });

  it(
    "links a created proposal and refreshes the pending count",
    slow,
    async () => {
      const batchId = "0b5f3c1e-0000-4000-8000-0000000000d1";
      commands.askAssistant.mockResolvedValue(
        reply({ created_proposal_batch_id: batchId }),
      );
      const { user, composer } = await openAssistant();
      const pendingCalls =
        commands.countPendingProposalBatches.mock.calls.length;

      await user.type(composer, "made-up question{Enter}");
      const answer = await answerArticle();

      expect(
        answer.getByText(
          "Asisten menyiapkan draft transaksi. Belum ada yang dicatat ke ledger.",
        ),
      ).toBeInTheDocument();
      expect(
        answer.getByRole("link", { name: "Tinjau usulan" }),
      ).toHaveAttribute("href", `/proposals/${batchId}`);
      await waitFor(() => {
        expect(
          commands.countPendingProposalBatches.mock.calls.length,
        ).toBeGreaterThan(pendingCalls);
      });
    },
  );

  it("hides the answer text while amounts are hidden", slow, async () => {
    setAmountsHidden(true);
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");
    const answer = await answerArticle();

    expect(answer.queryByText(/Made-up answer/)).toBeNull();
    expect(
      answer.getByText(
        "Jawaban ini bisa memuat nominal dan sedang disembunyikan.",
      ),
    ).toBeInTheDocument();
    await user.click(answer.getByRole("button", { name: "Tampilkan nominal" }));
    expect(answer.getByText(/Made-up answer/)).toBeInTheDocument();
  });

  it(
    "tracks scroll on the main container and offers jump-to-latest when scrolled up",
    slow,
    async () => {
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      const answer = deferred<AssistantReplyDto>();
      commands.askAssistant.mockReturnValueOnce(answer.promise);
      const { user, composer } = await openAssistant();
      const main = screen.getByRole("main");
      Object.defineProperty(main, "scrollHeight", {
        configurable: true,
        value: 1200,
      });
      Object.defineProperty(main, "clientHeight", {
        configurable: true,
        value: 400,
      });
      Object.defineProperty(main, "scrollTop", {
        configurable: true,
        writable: true,
        value: 100,
      });
      fireEvent.scroll(main);

      await user.type(composer, "made-up question{Enter}");
      await act(async () => {
        answer.resolve(reply());
        await answer.promise;
      });
      await answerArticle();

      expect(
        await screen.findByRole("button", { name: "Ke jawaban terbaru" }),
      ).toBeInTheDocument();
      expect(scrollIntoView).not.toHaveBeenCalled();
    },
  );
});

describe("safe markdown", () => {
  it("drops raw HTML and never renders a clickable link", slow, async () => {
    commands.askAssistant.mockResolvedValue(
      reply({
        answer_markdown: [
          "Intro text.",
          "",
          "<script>alert(1)</script>",
          "",
          '<img src="x" onerror="alert(1)">',
          "",
          "<b>raw bold</b>",
          "",
          "[made-up link](javascript:alert(1)) and [docs](https://example.com/docs)",
          "",
          "![made-up image](https://example.com/x.png)",
          "",
          "# Big heading",
          "",
          "| Asset | Share |",
          "| --- | --- |",
          "| AAA | 10% |",
        ].join("\n"),
      }),
    );
    const { user, composer } = await openAssistant();

    await user.type(composer, "made-up question{Enter}");
    const answer = await answerArticle();
    const article = answer
      .getByRole("heading", { level: 3 })
      .closest("article");
    if (article === null) {
      throw new Error("answer article is missing");
    }

    expect(
      article.querySelector("script, img, a[href^='javascript'], b, iframe"),
    ).toBeNull();
    expect(article.querySelectorAll("[onerror], [onclick]")).toHaveLength(0);
    expect(article.textContent).not.toContain("alert(1)");
    expect(
      answer.queryByRole("link", { name: /made-up link|docs/ }),
    ).toBeNull();
    expect(
      answer.getByText(/docs \(https:\/\/example\.com\/docs\)/),
    ).toBeInTheDocument();
    expect(answer.queryByRole("heading", { level: 1 })).toBeNull();
    expect(
      answer.getByRole("heading", { level: 4, name: "Big heading" }),
    ).toBeInTheDocument();
    const table = answer.getByRole("table");
    expect(table.closest("[role=region]")).not.toBeNull();
  });
});

describe("switching the data source", () => {
  it("forgets the conversation and reloads the AI settings", slow, async () => {
    commands.getDemoStatus.mockResolvedValue({
      enabled: false,
      has_password: true,
    });
    commands.setDemoMode.mockResolvedValue({
      status: "connected",
      detail: null,
    });
    const { router, user, composer } = await openAssistant();
    await user.type(composer, "made-up question{Enter}");
    await answerArticle();
    const settingsCalls = commands.getAiSettings.mock.calls.length;

    await act(async () => {
      await router.navigate({ to: "/settings" });
    });
    await user.click(await screen.findByRole("switch", { name: "Mode demo" }));
    await waitFor(() => {
      expect(commands.setDemoMode).toHaveBeenCalled();
    });
    await act(async () => {
      await router.navigate({ to: "/assistant" });
    });

    await screen.findByRole("textbox", { name: "Tanya asisten" });
    expect(screen.queryByText("made-up question")).toBeNull();
    expect(commands.getAiSettings.mock.calls.length).toBeGreaterThan(
      settingsCalls,
    );
  });
});
