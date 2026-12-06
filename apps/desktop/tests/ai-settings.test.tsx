import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import type { AiSettingsDto, LlmTelemetryDto } from "@/app/types";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };

const demoFree: AiSettingsDto = {
  provider: "gemini",
  model: "test-model",
  fast_model: "test-fast-model",
  default_model: "test-default-model",
  default_fast_model: "test-default-fast-model",
  billing_tier: "free",
  has_api_key: false,
  rpm_saver: false,
  database_class: "demo",
  allowed_on_active_db: true,
  privacy_block_reason: null,
};

const realFree: AiSettingsDto = {
  ...demoFree,
  has_api_key: true,
  database_class: "real",
  allowed_on_active_db: false,
  privacy_block_reason: "free_tier_on_real_database",
};

const emptyUsage: LlmTelemetryDto = {
  days: 7,
  total_calls: 0,
  cache_hits: 0,
  cache_hit_rate: null,
  rate_limited_calls: 0,
  error_calls: 0,
  total_input_tokens: 0,
  total_output_tokens: 0,
  avg_latency_ms: null,
};

const toast = (text: string) =>
  within(screen.getByRole("region", { name: "Notifikasi" })).findByText(text);

async function aiSection() {
  const heading = await screen.findByRole("heading", {
    level: 2,
    name: "Asisten AI",
  });
  const section = heading.closest("section");
  if (section === null) {
    throw new Error("AI section is missing");
  }
  return within(section);
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  clearAll();
  localStorage.clear();
  await i18next.changeLanguage("id");
  commands.getAiSettings.mockResolvedValue(demoFree);
  commands.getLlmTelemetry.mockResolvedValue(emptyUsage);
});

describe("AI privacy status", () => {
  it("says the assistant is active on demo data with the free tier", async () => {
    renderAppAt("/settings");
    const section = await aiSection();

    expect(
      await section.findByText(
        "Data aktif: demo · kuota gratis — asisten aktif.",
      ),
    ).toBeInTheDocument();
  });

  it("explains the block on real data with the free tier", async () => {
    commands.getAiSettings.mockResolvedValue(realFree);
    renderAppAt("/settings");
    const section = await aiSection();

    expect(
      await section.findByText(
        "Data aktif: asli · kuota gratis — asisten tidak mengirim data asli.",
      ),
    ).toBeInTheDocument();
    const classify = section.getByRole("button", {
      name: "Klasifikasikan dengan AI",
    });
    expect(classify).toBeDisabled();
    expect(
      section.getByText(
        "Daftar aset yang Anda pegang tetap data pribadi; di data asli butuh tier berbayar.",
      ),
    ).toBeInTheDocument();
  });
});

describe("Gemini API key", () => {
  it("sends the key once and never keeps it in the page", slow, async () => {
    commands.saveAiSettings.mockResolvedValue({
      ...demoFree,
      has_api_key: true,
    });
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();
    const input = await section.findByLabelText("API key Gemini");

    await user.type(input, "made-up-key-123");
    await user.click(section.getByRole("button", { name: "Simpan key" }));

    expect(commands.saveAiSettings).toHaveBeenCalledExactlyOnceWith({
      api_key: "made-up-key-123",
    });
    expect(await section.findByText("API key tersimpan")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("made-up-key-123");
    expect(await toast("API key disimpan")).toBeInTheDocument();
  });

  it("asks before deleting the key with Cancel focused", slow, async () => {
    commands.getAiSettings.mockResolvedValue({
      ...demoFree,
      has_api_key: true,
    });
    commands.deleteAiApiKey.mockResolvedValue(demoFree);
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();

    await user.click(await section.findByRole("button", { name: "Hapus key" }));

    const dialog = screen.getByRole("dialog", { name: "Hapus API key?" });
    expect(within(dialog).getByRole("button", { name: "Batal" })).toHaveFocus();
    await user.click(within(dialog).getByRole("button", { name: "Hapus key" }));

    expect(commands.deleteAiApiKey).toHaveBeenCalledOnce();
    expect(await toast("API key dihapus")).toBeInTheDocument();
  });

  it(
    "rejects a whitespace-only API key without claiming it was saved",
    slow,
    async () => {
      commands.saveAiSettings.mockResolvedValue(demoFree);
      renderAppAt("/settings");
      const user = userEvent.setup();
      const section = await aiSection();
      const input = await section.findByLabelText("API key Gemini");

      await user.type(input, "   ");
      await user.click(section.getByRole("button", { name: "Simpan key" }));

      expect(commands.saveAiSettings).not.toHaveBeenCalled();
      expect(
        within(screen.getByRole("region", { name: "Notifikasi" })).queryByText(
          "API key disimpan",
        ),
      ).toBeNull();
    },
  );
});

describe("Gemini billing tier", () => {
  it(
    "needs the billing checkbox before moving to the paid tier",
    slow,
    async () => {
      commands.saveAiSettings.mockResolvedValue({
        ...demoFree,
        billing_tier: "paid",
      });
      renderAppAt("/settings");
      const user = userEvent.setup();
      const section = await aiSection();

      await user.click(await section.findByRole("radio", { name: /Berbayar/ }));

      const dialog = screen.getByRole("dialog", {
        name: "Pakai tier berbayar?",
      });
      const confirm = within(dialog).getByRole("button", {
        name: "Pakai tier berbayar",
      });
      const checkbox = within(dialog).getByRole("checkbox", {
        name: "Key ini berasal dari proyek Google Cloud dengan billing aktif",
      });
      expect(checkbox).toHaveFocus();
      expect(confirm).toBeDisabled();

      await user.click(checkbox);
      await user.click(confirm);

      expect(commands.saveAiSettings).toHaveBeenCalledExactlyOnceWith({
        billing_tier: "paid",
        paid_tier_confirmed: true,
      });
    },
  );

  it(
    "returns to the free tier when the paid dialog is cancelled",
    slow,
    async () => {
      renderAppAt("/settings");
      const user = userEvent.setup();
      const section = await aiSection();

      await user.click(await section.findByRole("radio", { name: /Berbayar/ }));
      const dialog = screen.getByRole("dialog", {
        name: "Pakai tier berbayar?",
      });
      await user.click(within(dialog).getByRole("button", { name: "Batal" }));

      expect(
        section.getByRole("radio", { name: /Kuota gratis/ }),
      ).toBeChecked();
      expect(commands.saveAiSettings).not.toHaveBeenCalled();
    },
  );

  it("saves the free tier straight away", slow, async () => {
    commands.getAiSettings.mockResolvedValue({
      ...demoFree,
      billing_tier: "paid",
    });
    commands.saveAiSettings.mockResolvedValue(demoFree);
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();

    await user.click(
      await section.findByRole("radio", { name: /Kuota gratis/ }),
    );

    expect(commands.saveAiSettings).toHaveBeenCalledExactlyOnceWith({
      billing_tier: "free",
    });
  });
});

describe("Gemini models", () => {
  it(
    "flags an invalid model name only after leaving the field",
    slow,
    async () => {
      renderAppAt("/settings");
      const user = userEvent.setup();
      const section = await aiSection();
      const model = await section.findByLabelText("Model utama");
      const message =
        "Hanya huruf, angka, titik, garis bawah, dan tanda hubung (maks 128).";

      await user.clear(model);
      await user.type(model, "bad name!");
      expect(model).toHaveAttribute("aria-invalid", "false");

      await user.tab();

      await waitFor(() => {
        expect(model).toHaveAttribute("aria-invalid", "true");
      });
      const error = document.getElementById(`${model.id}-error`);
      expect(error).toBeVisible();
      expect(error).toHaveTextContent(message);
      expect(model.getAttribute("aria-describedby")).toContain(
        `${model.id}-error`,
      );
    },
  );

  it("saves both model names", slow, async () => {
    commands.saveAiSettings.mockResolvedValue(demoFree);
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();
    const model = await section.findByLabelText("Model utama");

    await user.clear(model);
    await user.type(model, "made-up-model-2");
    await user.click(section.getByRole("button", { name: "Simpan model" }));

    expect(commands.saveAiSettings).toHaveBeenCalledExactlyOnceWith({
      model: "made-up-model-2",
      fast_model: "test-fast-model",
    });
  });

  it("rejects model names starting with a dot or hyphen", slow, async () => {
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();
    const model = await section.findByLabelText("Model utama");

    for (const bad of ["..", "-bad"]) {
      await user.clear(model);
      await user.type(model, bad);
      await user.click(section.getByRole("button", { name: "Simpan model" }));

      await waitFor(() => {
        expect(model).toHaveAttribute("aria-invalid", "true");
      });
    }
    expect(commands.saveAiSettings).not.toHaveBeenCalled();
  });
});

describe("Gemini model defaults", () => {
  it("fills in the default names without saving", slow, async () => {
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();
    const model = await section.findByLabelText("Model utama");

    await user.click(
      section.getByRole("button", { name: "Kembalikan default" }),
    );

    expect(model).toHaveValue("test-default-model");
    expect(section.getByLabelText("Model cepat")).toHaveValue(
      "test-default-fast-model",
    );
    expect(commands.saveAiSettings).not.toHaveBeenCalled();
  });
});

describe("RPM saver", () => {
  it("is a switch that saves at once", slow, async () => {
    commands.saveAiSettings.mockResolvedValue({ ...demoFree, rpm_saver: true });
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();
    const saver = await section.findByRole("switch", {
      name: "Mode Hemat RPM",
    });

    expect(saver).toHaveAttribute("aria-checked", "false");
    await user.click(saver);

    expect(commands.saveAiSettings).toHaveBeenCalledExactlyOnceWith({
      rpm_saver: true,
    });
    await waitFor(() => {
      expect(saver).toHaveAttribute("aria-checked", "true");
    });
  });
});

describe("AI usage", () => {
  it("says when nothing was used", slow, async () => {
    renderAppAt("/settings");
    const section = await aiSection();

    expect(
      await section.findByText("Belum ada pemakaian dalam 7 hari terakhir."),
    ).toBeInTheDocument();
  });

  it("lists usage figures for the chosen period", slow, async () => {
    commands.getLlmTelemetry.mockImplementation((days) =>
      Promise.resolve({
        days,
        total_calls: 12,
        cache_hits: 3,
        cache_hit_rate: "0.25",
        rate_limited_calls: 1,
        error_calls: 2,
        total_input_tokens: 3456,
        total_output_tokens: 789,
        avg_latency_ms: 1500,
      }),
    );
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();

    const usage = await section.findByRole("definition", { name: "Panggilan" });
    expect(usage).toHaveTextContent("12");
    expect(section.getByRole("meter", { name: "Dari cache" })).toHaveAttribute(
      "value",
      "0.25",
    );

    await user.click(section.getByRole("radio", { name: "30 hari" }));

    await waitFor(() => {
      expect(commands.getLlmTelemetry).toHaveBeenLastCalledWith(30);
    });
    expect(localStorage.getItem("ai-usage-days")).toBe("30");
  });

  it("clears the answer cache after confirming", slow, async () => {
    commands.clearLlmCache.mockResolvedValue(3);
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();

    await user.click(
      await section.findByRole("button", { name: "Kosongkan cache jawaban" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Kosongkan cache jawaban?",
    });
    expect(within(dialog).getByRole("button", { name: "Batal" })).toHaveFocus();
    await user.click(
      within(dialog).getByRole("button", { name: "Kosongkan cache" }),
    );

    expect(commands.clearLlmCache).toHaveBeenCalledOnce();
    expect(await toast("3 jawaban tersimpan dihapus")).toBeInTheDocument();
  });
});

describe("other category fallback", () => {
  it("reports the classified assets", slow, async () => {
    commands.classifyOtherCategories.mockResolvedValue({
      classified: [
        { asset: "AAA", category: "defi" },
        { asset: "BBB", category: "layer1" },
      ],
      still_other: ["CCC"],
    });
    renderAppAt("/settings");
    const user = userEvent.setup();
    const section = await aiSection();

    await user.click(
      await section.findByRole("button", { name: "Klasifikasikan dengan AI" }),
    );

    const status = await section.findByRole("status");
    await waitFor(() => {
      expect(status).toHaveTextContent("2 aset diklasifikasikan");
    });
    expect(status).toHaveTextContent("AAA → DeFi");
    expect(status).toHaveTextContent("1 tetap Lainnya");
  });

  it(
    "shows the error when a second classification fails after a prior success",
    slow,
    async () => {
      commands.classifyOtherCategories
        .mockResolvedValueOnce({
          classified: [{ asset: "AAA", category: "defi" }],
          still_other: [],
        })
        .mockRejectedValueOnce({
          kind: "llm_unavailable",
          message: "made-up failure",
        });
      renderAppAt("/settings");
      const user = userEvent.setup();
      const section = await aiSection();
      const button = await section.findByRole("button", {
        name: "Klasifikasikan dengan AI",
      });

      await user.click(button);
      const status = await section.findByRole("status");
      await waitFor(() => {
        expect(status).toHaveTextContent("1 aset diklasifikasikan");
      });

      await user.click(button);
      await waitFor(() => {
        expect(status).toHaveTextContent("Klasifikasi gagal.");
      });
    },
  );

  it(
    "refreshes usage telemetry after classifying categories",
    slow,
    async () => {
      commands.classifyOtherCategories.mockResolvedValue({
        classified: [],
        still_other: [],
      });
      renderAppAt("/settings");
      const user = userEvent.setup();
      const section = await aiSection();
      await waitFor(() => {
        expect(commands.getLlmTelemetry).toHaveBeenCalled();
      });
      const telemetryCalls = commands.getLlmTelemetry.mock.calls.length;

      await user.click(
        await section.findByRole("button", {
          name: "Klasifikasikan dengan AI",
        }),
      );

      await waitFor(() => {
        expect(commands.getLlmTelemetry.mock.calls.length).toBeGreaterThan(
          telemetryCalls,
        );
      });
    },
  );
});
