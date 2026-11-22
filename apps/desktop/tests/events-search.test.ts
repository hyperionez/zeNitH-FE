import { isNotFound } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import {
  parseEventSearch,
  parseSeq,
  toEventFilter,
} from "@/features/events/search";

describe("parseEventSearch", () => {
  it("defaults an empty search", () => {
    expect(parseEventSearch({})).toEqual({
      types: [],
      page: 1,
      size: 25,
    });
  });

  it("keeps valid values", () => {
    expect(
      parseEventSearch({
        types: ["BUY", "REVERSAL", "BUY"],
        asset: " BTC ",
        from: "2026-01-01",
        to: "2026-02-01",
        q: "rebalance",
        page: 3,
        size: 100,
      }),
    ).toEqual({
      types: ["BUY", "REVERSAL"],
      asset: "BTC",
      from: "2026-01-01",
      to: "2026-02-01",
      q: "rebalance",
      page: 3,
      size: 100,
    });
  });

  it("trims and uppercases the asset like a draft", () => {
    for (const [asset, expected] of [
      [" btc ", "BTC"],
      ["Eth", "ETH"],
      ["\tsol\n", "SOL"],
      ["   ", undefined],
      ["", undefined],
      [undefined, undefined],
      [{ asset: "btc" }, undefined],
    ] as const) {
      expect(parseEventSearch({ asset }).asset).toBe(expected);
    }
    expect(toEventFilter(parseEventSearch({ asset: " eth " })).asset).toBe(
      "ETH",
    );
  });

  it("falls back on invalid values", () => {
    expect(
      parseEventSearch({
        types: ["BUY", "NOPE", 4],
        asset: "",
        from: "yesterday",
        to: "2026-13-45",
        q: { nested: true },
        page: 0,
        size: 30,
      }),
    ).toEqual({ types: ["BUY"], page: 1, size: 25 });
    expect(parseEventSearch({ page: 2.5, size: "abc" })).toMatchObject({
      page: 1,
      size: 25,
    });
    expect(parseEventSearch({ types: "SELL", page: "4", size: "10" })).toEqual({
      types: ["SELL"],
      page: 4,
      size: 10,
    });
  });
});

describe("toEventFilter", () => {
  it("turns local calendar days into RFC 3339 bounds", () => {
    const filter = toEventFilter(
      parseEventSearch({
        types: ["SELL"],
        from: "2026-03-15",
        to: "2026-03-16",
      }),
    );
    expect(filter.event_types).toEqual(["SELL"]);
    expect(filter.asset).toBeNull();
    expect(filter.note_contains).toBeNull();
    expect(Date.parse(filter.occurred_from ?? "")).toBe(
      new Date(2026, 2, 15).getTime(),
    );
    expect(Date.parse(filter.occurred_to ?? "")).toBe(
      new Date(2026, 2, 17).getTime() - 1,
    );
  });
});

describe("parseSeq", () => {
  it("accepts positive integers only", () => {
    expect(parseSeq("42")).toBe(42);
    for (const raw of [
      "0",
      "-1",
      "abc",
      "1.5",
      "007",
      "99999999999999999999",
    ]) {
      let thrown: unknown;
      try {
        parseSeq(raw);
      } catch (error) {
        thrown = error;
      }
      expect(isNotFound(thrown)).toBe(true);
    }
  });
});
