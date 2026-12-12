import { describe, expect, it } from "vitest";
import {
  errorKind,
  errorMessageKey,
  exchangeReasonKey,
  retryAfterSeconds,
} from "@/app/errors";
import {
  hasActiveFilters,
  parseReconcileSearch,
  toFindingFilters,
} from "@/features/reconcile/search";
import { streamLabelKey } from "@/features/reconcile/SourcesCard";
import {
  customRange,
  customRangeProblem,
  localDay,
  maxSyncDays,
  presetRange,
  syncDayBounds,
} from "@/features/reconcile/sync-range";
import { cleanProgress } from "@/features/reconcile/useBybitSync";
import type { SyncProgressDto, SyncStreamDto } from "@/features/reconcile/api";

describe("sync-range", () => {
  const now = new Date(2026, 11, 8, 15, 30, 0);

  it("builds RFC 3339 preset ranges for 30, 90, and 365 days", () => {
    for (const days of [30, 90, 365] as const) {
      const range = presetRange(days, now);
      expect(range.to).toBe(now.toISOString());
      const expectedFrom = new Date(2026, 11, 8 - days);
      expect(range.from).toBe(expectedFrom.toISOString());
      expect(Date.parse(range.from)).toBeLessThan(Date.parse(range.to));
    }
  });

  it("computes min/max date bounds spanning 730 days", () => {
    const bounds = syncDayBounds(now);
    expect(bounds.max).toBe("2026-12-08");
    expect(bounds.min).toBe(localDay(new Date(2026, 11, 8 - maxSyncDays)));
  });

  it("validates missing, reversed, too-long, and out-of-bounds custom ranges", () => {
    expect(customRangeProblem("", "2026-12-01", now)).toBe("missing");
    expect(customRangeProblem("2026-12-01", "", now)).toBe("missing");
    expect(customRangeProblem("2026-02-30", "2026-12-01", now)).toBe("missing");
    expect(customRangeProblem("2026-12-05", "2026-12-01", now)).toBe("order");
    expect(customRangeProblem("2024-12-07", "2026-12-08", now)).toBe("tooLong");
    expect(customRangeProblem("2024-11-01", "2025-11-01", now)).toBe("outside");
    expect(customRangeProblem("2026-12-01", "2026-12-09", now)).toBe("outside");
    expect(customRangeProblem("2026-11-01", "2026-12-01", now)).toBeNull();
    expect(customRangeProblem("2026-12-08", "2026-12-08", now)).toBeNull();
  });

  it("converts custom day range to RFC 3339 and clamps end time to now", () => {
    const past = customRange("2026-11-01", "2026-11-15", now);
    expect(past).toEqual({
      from: new Date(2026, 10, 1, 0, 0, 0).toISOString(),
      to: new Date(2026, 10, 15, 23, 59, 59).toISOString(),
    });

    const today = customRange("2026-12-01", "2026-12-08", now);
    expect(today).toEqual({
      from: new Date(2026, 11, 1, 0, 0, 0).toISOString(),
      to: now.toISOString(),
    });

    expect(customRange("invalid", "2026-12-01", now)).toBeNull();
  });

  it("keeps any accepted custom range within the 730-day backend duration limit", () => {
    const bounds = syncDayBounds(now);
    const problem = customRangeProblem(bounds.min, bounds.max, now);
    const range = customRange(bounds.min, bounds.max, now);
    if (problem === null && range !== null) {
      const spanMs = Date.parse(range.to) - Date.parse(range.from);
      expect(spanMs).toBeLessThanOrEqual(maxSyncDays * 86_400_000);
    }
  });
});

describe("reconcile search params", () => {
  it("parses valid params, normalizes asset, and drops unknown values", () => {
    expect(
      parseReconcileSearch({
        kind: [
          "fee_mismatch",
          "fee_mismatch",
          "bogus_kind",
          "duplicate_ledger_event",
        ],
        asset: "  sol  ",
        exchange: "bybit",
        resolved: "true",
      }),
    ).toEqual({
      kind: ["fee_mismatch", "duplicate_ledger_event"],
      asset: "SOL",
      exchange: "bybit",
      resolved: true,
    });

    expect(
      parseReconcileSearch({
        kind: "unmatched_exchange_fill",
        asset: "BAD ASSET!",
        exchange: "kraken",
        resolved: false,
      }),
    ).toEqual({
      kind: ["unmatched_exchange_fill"],
    });
  });

  it("maps parsed search to finding filters and tracks active state", () => {
    expect(hasActiveFilters({})).toBe(false);
    expect(toFindingFilters({})).toEqual({
      kinds: [],
      asset: null,
      exchange: null,
      includeResolved: false,
    });

    const active = {
      kind: ["wallet_balance_gap" as const],
      asset: "USDT",
      exchange: "binance" as const,
      resolved: true as const,
    };
    expect(hasActiveFilters(active)).toBe(true);
    expect(toFindingFilters(active)).toEqual({
      kinds: ["wallet_balance_gap"],
      asset: "USDT",
      exchange: "binance",
      includeResolved: true,
    });
  });
});

describe("exchange error mapping", () => {
  it("maps every exchange command error kind and exchange_reason", () => {
    expect(errorKind({ kind: "exchange_not_configured" })).toBe(
      "exchange_not_configured",
    );
    expect(errorMessageKey({ kind: "exchange_not_configured" })).toBe(
      "errors.kind.exchangeNotConfigured",
    );
    expect(errorMessageKey({ kind: "exchange_key_rejected" })).toBe(
      "errors.kind.exchangeKeyRejected",
    );
    expect(errorMessageKey({ kind: "exchange_rate_limited" })).toBe(
      "errors.kind.exchangeRateLimited",
    );
    expect(errorMessageKey({ kind: "exchange_unavailable" })).toBe(
      "errors.kind.exchangeUnavailable",
    );
    expect(errorMessageKey({ kind: "sync_in_progress" })).toBe(
      "errors.kind.syncInProgress",
    );

    expect(
      errorMessageKey({ kind: "exchange_auth", exchange_reason: "clock_skew" }),
    ).toBe("errors.exchangeReason.clockSkew");
    expect(
      errorMessageKey({ kind: "exchange_auth", exchange_reason: "rejected" }),
    ).toBe("errors.exchangeReason.rejected");
    expect(
      errorMessageKey({ kind: "exchange_auth", exchange_reason: null }),
    ).toBe("errors.exchangeReason.rejected");

    const keyReasons = [
      ["not_read_only", "errors.exchangeReason.notReadOnly"],
      ["withdraw_permission", "errors.exchangeReason.withdrawPermission"],
      ["expired", "errors.exchangeReason.expired"],
      ["not_unified", "errors.exchangeReason.notUnified"],
      ["unexpected", "errors.exchangeReason.unknown"],
      [null, "errors.exchangeReason.unknown"],
    ] as const;
    for (const [reason, expected] of keyReasons) {
      expect(
        exchangeReasonKey({
          kind: "exchange_key_rejected",
          exchange_reason: reason,
        }),
      ).toBe(expected);
    }
    expect(
      exchangeReasonKey({
        kind: "exchange_auth",
        exchange_reason: "clock_skew",
      }),
    ).toBeNull();
  });

  it("extracts positive finite retry_after_seconds", () => {
    expect(retryAfterSeconds({ retry_after_seconds: 12 })).toBe(12);
    expect(retryAfterSeconds({ retry_after_seconds: 2.1 })).toBe(3);
    expect(retryAfterSeconds({ retry_after_seconds: 0 })).toBeNull();
    expect(retryAfterSeconds({ retry_after_seconds: -5 })).toBeNull();
    expect(retryAfterSeconds({ retry_after_seconds: null })).toBeNull();
    expect(retryAfterSeconds(null)).toBeNull();
  });
});

describe("sync progress sanitizing and stream labels", () => {
  it("keeps valid progress fields and rejects out-of-range payloads", () => {
    const dirty = {
      stream: "spot_executions",
      slice_index: 2,
      slice_total: 5,
      extra_amount: "99999.99",
    } as SyncProgressDto;
    expect(cleanProgress(dirty)).toEqual({
      stream: "spot_executions",
      slice_index: 2,
      slice_total: 5,
    });

    expect(
      cleanProgress({ stream: "deposits", slice_index: 0, slice_total: 3 }),
    ).toBeNull();
    expect(
      cleanProgress({ stream: "deposits", slice_index: 4, slice_total: 3 }),
    ).toBeNull();
    expect(
      cleanProgress({ stream: "deposits", slice_index: 1, slice_total: 0 }),
    ).toBeNull();
    expect(
      cleanProgress({ stream: "deposits", slice_index: 1.5, slice_total: 3 }),
    ).toBeNull();
  });

  it("maps known sync streams and falls back to unknown label", () => {
    const known: SyncStreamDto[] = [
      "spot_executions",
      "uta_tx_log",
      "deposits",
      "internal_deposits",
      "withdrawals",
      "convert",
      "wallet_balances",
    ];
    for (const stream of known) {
      expect(streamLabelKey(stream)).toBe(`reconcile.sync.streams.${stream}`);
    }
    expect(streamLabelKey("csv_import")).toBe("reconcile.sync.streams.unknown");
    expect(streamLabelKey("future_stream")).toBe(
      "reconcile.sync.streams.unknown",
    );
  });
});
