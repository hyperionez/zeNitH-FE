import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll } from "@/app/notifications";
import { createQueryClient } from "@/app/router";
import type { AiSettingsDto, LlmTelemetryDto } from "@/app/types";
import type { ProposalBatchDto } from "@/features/proposals/api";
import { commands } from "./commands";
import "./dialog";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 15_000 };
const batchId = "0b5f3c1e-0000-4000-8000-0000000000c1";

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

const realPaid: AiSettingsDto = {
  ...demoFree,
  billing_tier: "paid",
  database_class: "real",
};

const realFree: AiSettingsDto = {
  ...demoFree,
  database_class: "real",
  allowed_on_active_db: false,
  privacy_block_reason: "free_tier_on_real_database",
};

const importedBatch: ProposalBatchDto = {
  batch_id: batchId,
  source: "import:csv",
  status: "pending",
  created_at: "2026-03-15T12:00:00Z",
  updated_at: "2026-03-15T12:00:00Z",
  decided_at: null,
  rationale: "",
  item_count: 2,
  warning_count: 0,
  items: [],
};

const toast = (text: string) =>
  within(screen.getByRole("region", { name: "Notifikasi" })).findByText(text);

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
  commands.getAiSettings.mockResolvedValue(realPaid);
  commands.countPendingProposalBatches.mockResolvedValue(0);
  commands.listProposals.mockResolvedValue({ batches: [], next_cursor: null });
  commands.chooseImportFile.mockResolvedValue("made-up-trades.csv");
  commands.getProposalBatch.mockReturnValue(new Promise(() => undefined));
  commands.previewProposalBatch.mockReturnValue(new Promise(() => undefined));
});

async function openCsvFromProposals() {
  const router = renderAppAt("/proposals");
  const user = userEvent.setup();
  await screen.findByText("Tidak ada usulan yang menunggu");
  await user.click(
    within(screen.getByRole("main")).getAllByRole("button", {
      name: "Impor CSV",
    })[0],
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Impor transaksi dari CSV",
  });
  return { router, user, dialog: within(dialog), element: dialog };
}

async function openScreenshotFromProposals() {
  renderAppAt("/proposals");
  const user = userEvent.setup();
  await screen.findByText("Tidak ada usulan yang menunggu");
  await user.click(
    within(screen.getByRole("main")).getAllByRole("button", {
      name: "Impor Screenshot",
    })[0],
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Impor transaksi dari screenshot",
  });
  return { user, dialog: within(dialog) };
}

describe("import entry points", () => {
  it("opens the CSV import from the corner dock", slow, async () => {
    renderAppAt("/risk");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Menu helper dan aksi cepat" }),
    );

    await user.click(screen.getByRole("button", { name: "Impor CSV" }));

    expect(
      await screen.findByRole("dialog", { name: "Impor transaksi dari CSV" }),
    ).toHaveAttribute("open");
  });

  it("opens the screenshot import from the corner dock", slow, async () => {
    renderAppAt("/risk");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Menu helper dan aksi cepat" }),
    );

    await user.click(screen.getByRole("button", { name: "Impor Screenshot" }));

    expect(
      await screen.findByRole("dialog", {
        name: "Impor transaksi dari screenshot",
      }),
    ).toHaveAttribute("open");
  });

  it("opens the CSV import from the proposals page", slow, async () => {
    const { element } = await openCsvFromProposals();

    expect(element).toHaveAttribute("open");
  });
});

describe("CSV import", () => {
  it("does nothing when the file picker is cancelled", slow, async () => {
    commands.chooseImportFile.mockResolvedValue(null);
    const { user, dialog, element } = await openCsvFromProposals();

    await user.click(dialog.getByRole("button", { name: "Pilih file CSV…" }));

    await waitFor(() => {
      expect(commands.chooseImportFile).toHaveBeenCalledWith("csv");
    });
    expect(commands.importCsvFile).not.toHaveBeenCalled();
    expect(element).toHaveAttribute("open");
  });

  it("detects the format by default", slow, async () => {
    commands.importCsvFile.mockResolvedValue({
      outcome: "imported",
      batch: importedBatch,
    });
    const { user, dialog } = await openCsvFromProposals();

    expect(
      dialog.getByRole("radio", { name: "Deteksi otomatis" }),
    ).toBeChecked();
    await user.click(dialog.getByRole("button", { name: "Pilih file CSV…" }));

    await waitFor(() => {
      expect(commands.importCsvFile).toHaveBeenCalledWith({
        preset: "auto",
        allow_llm_mapping: false,
      });
    });
  });

  it.each([
    ["zeNitH", "zenith"],
    ["Bybit", "bybit"],
    ["Binance", "binance"],
  ])("sends the forced %s preset", slow, async (label, preset) => {
    commands.importCsvFile.mockResolvedValue({
      outcome: "imported",
      batch: importedBatch,
    });
    const { user, dialog } = await openCsvFromProposals();

    await user.click(dialog.getByRole("radio", { name: label }));
    await user.click(dialog.getByRole("button", { name: "Pilih file CSV…" }));

    await waitFor(() => {
      expect(commands.importCsvFile).toHaveBeenCalledWith({
        preset,
        allow_llm_mapping: false,
      });
    });
  });

  it(
    "needs the not-real-data confirmation for AI mapping on the free tier",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(demoFree);
      commands.importCsvFile.mockResolvedValue({
        outcome: "imported",
        batch: importedBatch,
      });
      const { user, dialog } = await openCsvFromProposals();
      const choose = dialog.getByRole("button", { name: "Pilih file CSV…" });

      await user.click(
        await dialog.findByRole("checkbox", {
          name: "Izinkan AI memetakan kolom bila format tidak dikenali",
        }),
      );

      expect(choose).toBeDisabled();
      await user.click(
        dialog.getByRole("checkbox", {
          name: "File ini tidak berisi data akun asli saya",
        }),
      );
      expect(choose).toBeEnabled();
      await user.click(choose);

      await waitFor(() => {
        expect(commands.importCsvFile).toHaveBeenCalledWith({
          preset: "auto",
          allow_llm_mapping: true,
          not_personal_data_confirmed: true,
        });
      });
    },
  );

  it(
    "asks for the confirmation again after a failed AI mapping",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(demoFree);
      commands.importCsvFile.mockRejectedValue({
        kind: "llm_unavailable",
        message: "made-up failure",
      });
      const { user, dialog } = await openCsvFromProposals();
      await user.click(
        await dialog.findByRole("checkbox", {
          name: "Izinkan AI memetakan kolom bila format tidak dikenali",
        }),
      );
      const confirmation = dialog.getByRole("checkbox", {
        name: "File ini tidak berisi data akun asli saya",
      });

      await user.click(confirmation);
      await user.click(dialog.getByRole("button", { name: "Pilih file CSV…" }));

      expect(
        await dialog.findByRole("button", { name: "Pilih file lain" }),
      ).toBeDisabled();
      expect(confirmation).not.toBeChecked();
    },
  );

  it(
    "does not offer AI mapping when the privacy guard blocks it",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(realFree);
      const { dialog } = await openCsvFromProposals();

      const mapping = await dialog.findByRole("checkbox", {
        name: "Izinkan AI memetakan kolom bila format tidak dikenali",
      });
      await waitFor(() => {
        expect(mapping).toBeDisabled();
      });
      expect(
        dialog.getByText(
          "Tidak tersedia: zeNitH tidak mengirim data asli ke AI di kuota gratis.",
        ),
      ).toBeInTheDocument();
    },
  );

  it("lists failing rows without amounts", slow, async () => {
    commands.importCsvFile.mockResolvedValue({
      outcome: "rejected",
      code: "csv_row_validation_failed",
      row_errors: [
        { row: 3, column: "quantity", code: "invalid_number" },
        { row: 7, column: null, code: "invalid_type" },
      ],
    });
    const { user, dialog, element } = await openCsvFromProposals();

    await user.click(dialog.getByRole("button", { name: "Pilih file CSV…" }));

    expect(await dialog.findByText("File tidak diimpor")).toBeInTheDocument();
    expect(
      dialog.getByText(
        "Tidak ada draft yang disimpan karena 2 baris bermasalah.",
      ),
    ).toBeInTheDocument();
    const table = dialog.getByRole("table", { name: "Baris bermasalah" });
    const rows = within(table).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "BarisKolomMasalah",
      "3quantityAngka tidak valid",
      "7—Jenis event tidak dikenal",
    ]);
    expect(element).toHaveAttribute("open");
    expect(
      dialog.getByRole("button", { name: "Pilih file lain" }),
    ).toBeInTheDocument();
  });

  it("explains a file it cannot read", slow, async () => {
    commands.importCsvFile.mockResolvedValue({
      outcome: "rejected",
      code: "csv_unknown_format",
      row_errors: [],
    });
    const { user, dialog } = await openCsvFromProposals();

    await user.click(dialog.getByRole("button", { name: "Pilih file CSV…" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "Format kolom tidak dikenali.",
    );
  });

  it("opens the new batch after a successful import", slow, async () => {
    commands.importCsvFile.mockResolvedValue({
      outcome: "imported",
      batch: importedBatch,
    });
    const { router, user, dialog, element } = await openCsvFromProposals();
    const pendingCalls = commands.countPendingProposalBatches.mock.calls.length;

    await user.click(dialog.getByRole("button", { name: "Pilih file CSV…" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/proposals/${batchId}`);
    });
    expect(await toast("2 draft siap ditinjau")).toBeInTheDocument();
    expect(element).not.toHaveAttribute("open");
    await waitFor(() => {
      expect(
        commands.countPendingProposalBatches.mock.calls.length,
      ).toBeGreaterThan(pendingCalls);
    });
  });
});

describe("screenshot import", () => {
  it(
    "needs the not-real-data confirmation on the free tier",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(demoFree);
      commands.chooseImportFile.mockResolvedValue("made-up-shot.png");
      commands.importScreenshotFile.mockResolvedValue({
        outcome: "imported",
        batch: { ...importedBatch, source: "import:screenshot" },
      });
      const { user, dialog } = await openScreenshotFromProposals();
      const choose = await dialog.findByRole("button", {
        name: "Pilih gambar…",
      });

      expect(choose).toBeDisabled();
      await user.click(
        dialog.getByRole("checkbox", {
          name: "Gambar ini tidak berisi data akun asli saya",
        }),
      );
      await user.click(choose);

      await waitFor(() => {
        expect(commands.importScreenshotFile).toHaveBeenCalledWith({
          not_personal_data_confirmed: true,
        });
      });
      expect(commands.chooseImportFile).toHaveBeenCalledWith("screenshot");
    },
  );

  it("asks for the confirmation again before another image", slow, async () => {
    commands.getAiSettings.mockResolvedValue(demoFree);
    commands.chooseImportFile.mockResolvedValue("made-up-shot.png");
    commands.importScreenshotFile.mockResolvedValue({
      outcome: "rejected",
      code: "image_no_transactions",
      row_errors: [],
    });
    const { user, dialog } = await openScreenshotFromProposals();
    const confirmation = await dialog.findByRole("checkbox", {
      name: "Gambar ini tidak berisi data akun asli saya",
    });

    await user.click(confirmation);
    await user.click(dialog.getByRole("button", { name: "Pilih gambar…" }));

    expect(
      await dialog.findByRole("button", { name: "Pilih file lain" }),
    ).toBeDisabled();
    expect(confirmation).not.toBeChecked();
  });

  it("disables the choice while the file picker is open", slow, async () => {
    commands.chooseImportFile.mockReturnValue(new Promise(() => undefined));
    const { user, dialog } = await openScreenshotFromProposals();
    const choose = await dialog.findByRole("button", {
      name: "Pilih gambar…",
    });

    await user.click(choose);

    await waitFor(() => {
      expect(choose).toBeDisabled();
    });
    await user.click(choose);
    expect(commands.chooseImportFile).toHaveBeenCalledTimes(1);
  });

  it("skips the confirmation on the paid tier", slow, async () => {
    const { dialog } = await openScreenshotFromProposals();

    expect(
      await dialog.findByRole("button", { name: "Pilih gambar…" }),
    ).toBeEnabled();
    expect(dialog.queryByRole("checkbox")).toBeNull();
  });

  it(
    "explains the privacy guard instead of offering a file",
    slow,
    async () => {
      commands.getAiSettings.mockResolvedValue(realFree);
      const { dialog } = await openScreenshotFromProposals();

      expect(
        await dialog.findByText("Data asli Anda tetap di perangkat ini"),
      ).toBeInTheDocument();
      expect(
        dialog.queryByRole("button", { name: "Pilih gambar…" }),
      ).toBeNull();
      expect(
        dialog.getByRole("link", { name: "Buka Mode Demo" }),
      ).toHaveAttribute("href", "/settings?section=demo");
      expect(dialog.getByRole("link", { name: "Atur tier" })).toHaveAttribute(
        "href",
        "/settings?section=ai",
      );
      expect(dialog.getByRole("link", { name: "Siapkan MCP" })).toHaveAttribute(
        "href",
        "/settings?section=mcp",
      );
    },
  );

  it("asks for an API key first", slow, async () => {
    commands.getAiSettings.mockResolvedValue({
      ...realPaid,
      has_api_key: false,
    });
    const { dialog } = await openScreenshotFromProposals();

    expect(
      await dialog.findByText("Asisten belum disiapkan"),
    ).toBeInTheDocument();
    expect(
      dialog.getByRole("link", { name: "Buka Pengaturan AI" }),
    ).toHaveAttribute("href", "/settings?section=ai");
  });

  it("explains an unreadable image", slow, async () => {
    commands.chooseImportFile.mockResolvedValue("made-up-shot.png");
    commands.importScreenshotFile.mockResolvedValue({
      outcome: "rejected",
      code: "image_no_transactions",
      row_errors: [],
    });
    const { user, dialog } = await openScreenshotFromProposals();

    await user.click(
      await dialog.findByRole("button", { name: "Pilih gambar…" }),
    );

    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "Tidak ada transaksi yang bisa dibaca dari gambar ini.",
    );
  });

  it(
    "invalidates usage telemetry after a screenshot import",
    slow,
    async () => {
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
      const queryClient = createQueryClient();
      queryClient.setQueryData(["llm-telemetry", 7], emptyUsage);
      commands.chooseImportFile.mockResolvedValue("made-up-shot.png");
      commands.importScreenshotFile.mockResolvedValue({
        outcome: "imported",
        batch: { ...importedBatch, source: "import:screenshot" },
      });
      renderAppAt("/proposals", queryClient);
      const user = userEvent.setup();
      await screen.findByText("Tidak ada usulan yang menunggu");
      await user.click(
        within(screen.getByRole("main")).getAllByRole("button", {
          name: "Impor Screenshot",
        })[0],
      );
      const dialog = within(
        await screen.findByRole("dialog", {
          name: "Impor transaksi dari screenshot",
        }),
      );

      await user.click(
        await dialog.findByRole("button", { name: "Pilih gambar…" }),
      );

      await waitFor(() => {
        expect(commands.importScreenshotFile).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(
          queryClient.getQueryState(["llm-telemetry", 7])?.isInvalidated,
        ).toBe(true);
      });
    },
  );
});
