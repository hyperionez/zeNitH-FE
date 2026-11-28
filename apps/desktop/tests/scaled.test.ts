import { describe, expect, it } from "vitest";
import { formatScaled, parseScaled } from "@/lib/scaled";

describe("parseScaled", () => {
  it.each([
    ["0", 3, 0],
    ["-0", 3, 0],
    ["-0.0001", 3, 0],
    ["0.001", 3, 1],
    ["0.4", 3, 400],
    ["1", 3, 1000],
    ["1.0", 3, 1000],
    [".5", 3, 500],
    ["5.", 3, 5000],
    [" 1 ", 3, 1000],
    ["0.0005", 3, 1],
    ["0.00049", 3, 0],
    ["0.9995", 3, 1000],
    ["0.99949", 3, 999],
    ["40.05", 1, 401],
    ["-0.05", 4, -500],
    ["-0.00005", 4, -1],
    ["9007199254740991", 0, 9007199254740991],
  ])("reads %j at %i digits as %i", (text, digits, expected) => {
    const parsed = parseScaled(text, digits);
    expect(parsed).toBe(expected);
    expect(Object.is(parsed, -0)).toBe(false);
  });

  it.each(["", "-", ".", "-.", "1e3", "abc", "0,4", "1.2.3", "+1", "1 000"])(
    "rejects %j",
    (text) => {
      expect(parseScaled(text, 3)).toBeNull();
    },
  );

  it("rejects values that cannot be held exactly", () => {
    expect(parseScaled("9007199254740993", 0)).toBeNull();
    expect(parseScaled("9007199254740.993", 3)).toBeNull();
  });
});

describe("formatScaled", () => {
  it.each([
    [0, 3, "0"],
    [1, 3, "0.001"],
    [5, 3, "0.005"],
    [400, 3, "0.4"],
    [1000, 3, "1"],
    [1234, 3, "1.234"],
    [455, 1, "45.5"],
    [-1, 3, "-0.001"],
    [-500, 4, "-0.05"],
    [-0, 3, "0"],
  ])("writes %i at %i digits as %j", (value, digits, expected) => {
    expect(formatScaled(value, digits)).toBe(expected);
  });

  it.each([0, 1, 9, 10, 99, 100, 101, 400, 999, 1000, -1, -250])(
    "round-trips %i at 3 digits",
    (value) => {
      expect(parseScaled(formatScaled(value, 3), 3)).toBe(value);
    },
  );
});
