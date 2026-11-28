import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChangeCue } from "@/components/ChangeCue";

function cue() {
  return screen.getByText(/^value /);
}

describe("ChangeCue", () => {
  it("stays quiet on first mount and on an unchanged value", () => {
    const { rerender } = render(<ChangeCue value="1">value 1</ChangeCue>);
    expect(cue()).not.toHaveClass("value-changed");

    rerender(<ChangeCue value="1">value 1</ChangeCue>);
    expect(cue()).not.toHaveClass("value-changed");
  });

  it("marks a changed value and clears the mark once the tint ends", () => {
    const { rerender } = render(<ChangeCue value="1">value 1</ChangeCue>);

    rerender(<ChangeCue value="2">value 2</ChangeCue>);
    expect(cue()).toHaveClass("value-changed");

    fireEvent.animationEnd(cue());
    expect(cue()).not.toHaveClass("value-changed");

    rerender(<ChangeCue value="2">value 2</ChangeCue>);
    expect(cue()).not.toHaveClass("value-changed");

    rerender(<ChangeCue value="3">value 3</ChangeCue>);
    expect(cue()).toHaveClass("value-changed");
  });

  it("never marks a quiet value, even after it stops being quiet", () => {
    const { rerender } = render(
      <ChangeCue value="1" quiet>
        value 1
      </ChangeCue>,
    );

    rerender(
      <ChangeCue value="2" quiet>
        value 2
      </ChangeCue>,
    );
    expect(cue()).not.toHaveClass("value-changed");

    rerender(<ChangeCue value="2">value 2</ChangeCue>);
    expect(cue()).not.toHaveClass("value-changed");
  });
});
