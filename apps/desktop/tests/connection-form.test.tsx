import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionForm } from "@/features/settings/ConnectionForm";

beforeEach(async () => {
  await i18next.changeLanguage("id");
});

const storedSettings = {
  host: "db.example.test",
  port: 6543,
  database: "ledger_demo",
  user: "reader",
  allow_remote: true,
  has_password: true,
};

describe("ConnectionForm", () => {
  it("shows defaults and no error before interaction", () => {
    render(<ConnectionForm onSubmit={vi.fn()} />);

    const host = screen.getByRole("textbox", { name: /Host/ });
    expect(host).toHaveValue("127.0.0.1");
    expect(screen.getByRole("spinbutton", { name: /Port/ })).toHaveValue(5432);
    expect(screen.getByRole("textbox", { name: /Database/ })).toHaveValue(
      "ledger",
    );
    expect(screen.getByRole("textbox", { name: /Pengguna/ })).toHaveValue(
      "ledger_runtime",
    );
    expect(host).toHaveAttribute("aria-invalid", "false");
    expect(host).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText("Isi alamat host database.")).not.toBeVisible();
    expect(
      screen.queryByText("Kosongkan untuk mempertahankan password tersimpan."),
    ).toBeNull();
  });

  it("flags a field after it is edited and left, and clears it once fixed", async () => {
    const user = userEvent.setup();
    render(<ConnectionForm onSubmit={vi.fn()} />);
    const host = screen.getByRole("textbox", { name: /Host/ });

    await user.clear(host);
    expect(host).toHaveAttribute("aria-invalid", "false");

    await user.tab();

    expect(host).toHaveAttribute("aria-invalid", "true");
    const error = screen.getByText("Isi alamat host database.");
    expect(error).toBeVisible();
    expect(host.getAttribute("aria-describedby")).toBe(error.id);

    await user.type(host, "db.example.test");

    expect(host).toHaveAttribute("aria-invalid", "false");
    expect(host).not.toHaveAttribute("aria-describedby");
    expect(error).not.toBeVisible();
  });

  it("keeps the stored password when the field is left empty", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<ConnectionForm settings={storedSettings} onSubmit={onSubmit} />);

    const password = screen.getByLabelText("Password");
    const hint = screen.getByText(
      "Kosongkan untuk mempertahankan password tersimpan.",
    );
    expect(password).toHaveAttribute("aria-describedby", hint.id);
    expect(password).toHaveAttribute("autocomplete", "current-password");

    await user.click(
      screen.getByRole("button", { name: "Simpan & sambungkan" }),
    );

    expect(onSubmit).toHaveBeenCalledWith(
      {
        host: "db.example.test",
        port: 6543,
        database: "ledger_demo",
        user: "reader",
        allow_remote: true,
      },
      null,
    );
  });

  it("requires the password again while the connection target differs", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<ConnectionForm settings={storedSettings} onSubmit={onSubmit} />);
    const password = screen.getByLabelText(/^Password/);
    const host = screen.getByRole("textbox", { name: /Host/ });
    const port = screen.getByRole("spinbutton", { name: /Port/ });
    const submit = screen.getByRole("button", { name: "Simpan & sambungkan" });
    const reenter = "Target koneksi berubah. Masukkan password lagi.";

    expect(password).not.toBeRequired();
    expect(screen.queryByText(reenter)).toBeNull();

    await user.clear(host);
    await user.type(host, "db2.example.test");

    expect(password).toBeRequired();
    const hint = screen.getByText(reenter);
    expect(password).toHaveAttribute("aria-describedby", hint.id);
    expect(
      screen.queryByText("Kosongkan untuk mempertahankan password tersimpan."),
    ).toBeNull();

    await user.click(submit);
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(host);
    await user.type(host, "db.example.test");
    expect(password).not.toBeRequired();

    await user.clear(port);
    await user.type(port, "6544");
    expect(password).toBeRequired();

    await user.type(password, "made-up-secret");
    await user.click(submit);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ host: "db.example.test", port: 6544 }),
      "made-up-secret",
    );
  });

  it("offers remote servers only by opt-in and explains the encryption", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<ConnectionForm onSubmit={onSubmit} />);
    const remote = screen.getByRole("checkbox", {
      name: "Izinkan server remote (wajib TLS)",
    });
    const hint = screen.getByText(/disambungkan tanpa enkripsi/);

    expect(remote).not.toBeChecked();
    expect(remote).toHaveAttribute("aria-describedby", hint.id);
    expect(hint).toHaveTextContent("selalu dienkripsi TLS");

    await user.click(remote);
    await user.type(screen.getByLabelText(/^Password/), "made-up-secret");
    await user.click(
      screen.getByRole("button", { name: "Simpan & sambungkan" }),
    );

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ host: "127.0.0.1", allow_remote: true }),
      "made-up-secret",
    );
  });

  it("treats toggling remote access as a target change", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<ConnectionForm settings={storedSettings} onSubmit={onSubmit} />);
    const remote = screen.getByRole("checkbox", {
      name: "Izinkan server remote (wajib TLS)",
    });
    const password = screen.getByLabelText(/^Password/);

    expect(remote).toBeChecked();
    expect(password).not.toBeRequired();

    await user.click(remote);
    expect(password).toBeRequired();
    expect(
      screen.getByText("Target koneksi berubah. Masukkan password lagi."),
    ).toBeInTheDocument();

    await user.click(remote);
    expect(password).not.toBeRequired();
  });

  it("names the remote opt-in when the backend rejects a remote host", () => {
    render(
      <ConnectionForm
        onSubmit={vi.fn()}
        error={{
          kind: "invalid_settings",
          message: "remote host requires allow_remote",
        }}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Host ini bukan server lokal.",
    );
  });

  it("names the missing password when the backend rejects a changed target", () => {
    render(
      <ConnectionForm
        onSubmit={vi.fn()}
        error={{
          kind: "invalid_settings",
          message: "password required when connection target changes",
        }}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Masukkan password karena target koneksi berubah.",
    );
    const password = screen.getByLabelText("Password");
    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(password).toHaveAttribute("aria-describedby", alert.id);
  });

  it("submits a typed password and toggles its visibility", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<ConnectionForm onSubmit={onSubmit} />);
    const password = screen.getByLabelText("Password");
    const toggle = screen.getByRole("button", { name: "Tampilkan password" });

    await user.type(password, "made-up-secret");
    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(password).toHaveAttribute("type", "text");

    await user.click(
      screen.getByRole("button", { name: "Simpan & sambungkan" }),
    );

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ host: "127.0.0.1" }),
      "made-up-secret",
    );
  });

  it("shows the health result without a second live region and leaves unmapped errors to the page", () => {
    const { rerender } = render(
      <ConnectionForm
        onSubmit={vi.fn()}
        health={{ status: "unreachable", detail: "connection refused" }}
      />,
    );

    const result = screen.getByText("Status koneksi: Tidak terjangkau");
    expect(result).toBeVisible();
    expect(result).toHaveTextContent("connection refused");
    expect(screen.queryByRole("status")).toBeNull();
    expect(result.closest("[aria-live]")).toBeNull();

    rerender(
      <ConnectionForm
        onSubmit={vi.fn()}
        error={{ kind: "invalid_settings", message: "bad port" }}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(<ConnectionForm onSubmit={vi.fn()} pending />);
    expect(
      screen.getByRole("button", { name: "Menyambungkan…" }),
    ).toBeDisabled();
  });
});
