import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setAmountsHidden } from "@/app/privacy";
import { Amount } from "@/components/Amount";
import { HideAmountsToggle } from "@/components/HideAmountsToggle";

beforeEach(async () => {
  await i18next.changeLanguage("en");
});

afterEach(() => {
  setAmountsHidden(false);
  localStorage.clear();
});

describe("Amount", () => {
  it("shows a loss with an explicit minus sign and the loss colour", () => {
    render(<Amount value="-5" kind="signedUsd" />);
    const amount = screen.getByText("−$5.00");
    expect(amount).toHaveClass("text-loss");
  });

  it("shows a gain with an explicit plus sign and the gain colour", () => {
    render(<Amount value="5" kind="signedUsd" />);
    expect(screen.getByText("+$5.00")).toHaveClass("text-gain");
  });

  it("leaves zero and plain amounts uncoloured", () => {
    render(
      <>
        <Amount value="0" kind="signedUsd" />
        <Amount value="-7" kind="usd" />
      </>,
    );
    expect(screen.getByText("$0.00")).not.toHaveClass("text-gain", "text-loss");
    expect(screen.getByText("−$7.00")).not.toHaveClass("text-loss");
  });

  it("renders a dash for a missing value", () => {
    render(<Amount value={null} kind="usd" />);
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("keeps the real value out of the DOM when hidden", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <>
        <HideAmountsToggle />
        <Amount value="1234.5" kind="usd" />
      </>,
    );
    const toggle = screen.getByRole("button", { name: "Hide amounts" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(container).not.toHaveTextContent("1,234.50");
    expect(screen.getByText("Amount hidden")).toHaveClass("sr-only");
    expect(localStorage.getItem("hide-amounts")).toBe("true");

    await user.click(toggle);

    expect(screen.getByText("$1,234.50")).toBeInTheDocument();
    expect(localStorage.getItem("hide-amounts")).toBeNull();
  });
});
