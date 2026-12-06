import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { commands } from "./commands";
import { renderAppAt } from "./render";

vi.mock("@/bindings", () => import("./commands"));

const slow = { timeout: 10_000 };
const clientBrands =
  /claude|anthropic|openai|chatgpt|codex|cursor|copilot|antigravity|windsurf/i;
const madeUpPath = "C:\\Made Up\\zeNitH\\ledger-mcp.exe";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  writeText.mockResolvedValue(undefined);
  commands.getMcpLaunchInfo.mockResolvedValue({ executable_path: null });
  await i18next.changeLanguage("id");
});

function setupUser() {
  const user = userEvent.setup();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  return user;
}

async function mcpSection() {
  const heading = await screen.findByRole("heading", {
    level: 2,
    name: "Akses klien MCP lokal",
  });
  const section = heading.closest("section");
  if (section === null) {
    throw new Error("MCP section is missing");
  }
  return within(section);
}

function snippetOf() {
  const code = screen.getByRole("code");
  return JSON.parse(code.textContent) as {
    mcpServers: Record<string, { command: string; args: string[] }>;
  };
}

describe("local MCP client access", () => {
  it("stays generic and names no AI client brand", slow, async () => {
    renderAppAt("/settings");
    const section = await mcpSection();
    await section.findByRole("code");

    const text = section.getByRole("heading", {
      level: 2,
      name: "Akses klien MCP lokal",
    }).parentElement?.parentElement?.textContent;
    expect(text).not.toMatch(clientBrands);
    expect(
      section.getByText(
        "Klien MCP hanya bisa membuat usulan. Tidak ada yang dicatat sebelum Anda menyetujuinya di halaman Usulan.",
      ),
    ).toBeInTheDocument();
  });

  it("launches the bundled server from its installed path", slow, async () => {
    commands.getMcpLaunchInfo.mockResolvedValue({
      executable_path: madeUpPath,
    });
    renderAppAt("/settings");
    await mcpSection();

    await waitFor(() => {
      expect(snippetOf().mcpServers["zenith-ledger"].command).toBe(madeUpPath);
    });
    expect(snippetOf().mcpServers["zenith-ledger"].args).toEqual([
      "--read-only",
    ]);
  });

  it(
    "shows a placeholder and a build hint without a bundled server",
    slow,
    async () => {
      renderAppAt("/settings");
      const section = await mcpSection();

      await waitFor(() => {
        expect(snippetOf().mcpServers["zenith-ledger"].command).toBe(
          "‹path ledger-mcp.exe›",
        );
      });
      expect(
        section.getByText("cargo build --release -p ledger-mcp", {
          exact: false,
        }),
      ).toBeInTheDocument();
    },
  );

  it("changes the arguments from the options", slow, async () => {
    renderAppAt("/settings");
    const user = setupUser();
    const section = await mcpSection();
    await section.findByRole("code");

    await user.click(
      section.getByRole("checkbox", {
        name: "Hanya baca (nonaktifkan pembuatan usulan)",
      }),
    );
    await user.click(
      section.getByRole("checkbox", { name: "Pakai data demo" }),
    );

    expect(snippetOf().mcpServers["zenith-ledger"].args).toEqual(["--demo"]);
  });

  it(
    "copies the configuration and reports it in a status bubble",
    slow,
    async () => {
      commands.getMcpLaunchInfo.mockResolvedValue({
        executable_path: madeUpPath,
      });
      renderAppAt("/settings");
      const user = setupUser();
      const section = await mcpSection();
      await waitFor(() => {
        expect(snippetOf().mcpServers["zenith-ledger"].command).toBe(
          madeUpPath,
        );
      });
      const copy = section.getByRole("button", { name: "Salin konfigurasi" });

      await user.click(copy);

      expect(writeText).toHaveBeenCalledWith(
        section.getByRole("code").textContent,
      );
      const bubble = section.getByRole("status");
      await waitFor(() => {
        expect(bubble).toHaveTextContent("Tersalin");
      });
      expect(copy).toBeEnabled();
      expect(copy.contains(bubble)).toBe(false);
    },
  );

  it("says so when the copy fails", slow, async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderAppAt("/settings");
    const user = setupUser();
    const section = await mcpSection();
    await section.findByRole("code");

    await user.click(
      section.getByRole("button", { name: "Salin konfigurasi" }),
    );

    await waitFor(() => {
      expect(section.getByRole("status")).toHaveTextContent("Gagal menyalin");
    });
  });

  it("never puts a secret in the snippet", slow, async () => {
    commands.getMcpLaunchInfo.mockResolvedValue({
      executable_path: madeUpPath,
    });
    renderAppAt("/settings");
    const section = await mcpSection();
    await section.findByRole("code");

    expect(section.getByRole("code").textContent).not.toMatch(
      /password|token|secret|api.?key/i,
    );
  });
});
