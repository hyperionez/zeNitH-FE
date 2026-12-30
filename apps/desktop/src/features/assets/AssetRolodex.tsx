import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUp, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { Amount } from "@/components/Amount";
import { CategoryBadge } from "@/components/CategoryBadge";
import { ChangeCue } from "@/components/ChangeCue";
import { Skeleton } from "@/components/Skeleton";
import { formatPrice, formatSignedPercent, signOf } from "@/lib/format";
import "./rolodex.css";

const seriesColorCount = 4;
const edgeLimit = 2;

function seriesColor(index: number) {
  return `var(--series-${String((index % seriesColorCount) + 1)})`;
}

function monogramStyle(index: number) {
  return { "--monogram": seriesColor(index) } as CSSProperties;
}

export function changeClass(value: string | null) {
  const sign = value === null ? "zero" : signOf(value);
  return cn(
    "tabular-nums",
    sign === "positive" && "text-gain",
    sign === "negative" && "text-loss",
  );
}

function useStuckFallback() {
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const element = sentinel.current;
    const supported =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("container-type", "scroll-state");
    if (
      element === null ||
      supported ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(!entry.isIntersecting);
      },
      { root: element.closest("main") },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return { sentinel, stuck };
}

export interface RolodexAsset {
  symbol: string;
  change: string | null;
}

export function AssetRolodex({
  symbol,
  assets,
  category,
  price,
  pricePending,
  change,
  quantity,
  averageCost,
  children,
}: {
  symbol: string;
  assets: RolodexAsset[];
  category: string | null;
  price: string | null;
  pricePending: boolean;
  change: string | null;
  quantity: string | null;
  averageCost: string | null;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { sentinel, stuck } = useStuckFallback();
  const index = assets.findIndex((asset) => asset.symbol === symbol);
  const total = assets.length;
  const at = (offset: number) => {
    const position = (index + offset + total) % total;
    return { ...assets[position], position };
  };
  const upcoming = Array.from(
    { length: Math.min(edgeLimit, total - 1) },
    (_, slot) => at(slot + 1),
  );
  const open = (next: string) => {
    void navigate({ to: "/assets/$symbol", params: { symbol: next } });
  };
  return (
    <div className="asset-rolodex">
      {[...upcoming].reverse().map((asset, slot) => (
        <button
          key={slot}
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          data-depth={upcoming.length - slot}
          className="asset-edge"
          onClick={() => {
            open(asset.symbol);
          }}
        >
          <span className="asset-edge-dot" />
          <span className="asset-edge-bar" />
          <span className="asset-edge-bar" />
        </button>
      ))}
      <div className="asset-card zenith-card">
        <div ref={sentinel} aria-hidden="true" />
        <div
          className="asset-rolodex-sticky"
          data-stuck={stuck ? "" : undefined}
        >
          <div className="asset-rolodex-bar">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <span
                aria-hidden="true"
                className="asset-monogram"
                style={monogramStyle(index)}
              >
                {symbol.slice(0, 1)}
              </span>
              <h2 className="sr-only">{symbol}</h2>
              <span className="asset-picker">
                <select
                  key={symbol}
                  aria-label={t("assets.deck.picker")}
                  defaultValue={symbol}
                  className="asset-select"
                  onChange={(event) => {
                    open(event.target.value);
                  }}
                >
                  {assets.map((asset) => (
                    <option key={asset.symbol} value={asset.symbol}>
                      {asset.symbol}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" className="size-4" />
              </span>
              {category === null ? null : <CategoryBadge code={category} />}
              <span className="text-xl tabular-nums">
                {pricePending ? (
                  <Skeleton className="h-6 w-28" />
                ) : price === null ? (
                  t("summary.holdings.unpriced")
                ) : (
                  <ChangeCue value={price}>{formatPrice(price)}</ChangeCue>
                )}
              </span>
              {change === null ? null : (
                <span className="text-sm">
                  <span className={changeClass(change)}>
                    {formatSignedPercent(change)}
                  </span>{" "}
                  {t("assets.market.change24h")}
                </span>
              )}
            </div>
            <dl className="asset-compact">
              <div>
                <dt>{t("summary.holdings.averageCost")}</dt>
                <dd>
                  <Amount value={averageCost} kind="usd" />
                </dd>
              </div>
              <div>
                <dt>{t("summary.holdings.quantity")}</dt>
                <dd>
                  <Amount value={quantity} kind="quantity" />
                </dd>
              </div>
            </dl>
            {upcoming.length === 0 ? null : (
              <div className="asset-upcoming">
                <span className="text-xs text-muted-foreground">
                  {t("assets.deck.upcoming")}
                </span>
                {upcoming.map((asset, slot) => (
                  <Link
                    key={slot}
                    to="/assets/$symbol"
                    params={{ symbol: asset.symbol }}
                    viewTransition={{ types: ["forward"] }}
                    className="asset-chip"
                  >
                    <span
                      aria-hidden="true"
                      className="asset-chip-dot"
                      style={monogramStyle(asset.position)}
                    />
                    <span className="font-semibold">{asset.symbol}</span>
                    {asset.change === null ? null : (
                      <span className={changeClass(asset.change)}>
                        {formatSignedPercent(asset.change)}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            )}
            <div className="asset-steps">
              {total < 2 ? null : (
                <nav
                  aria-label={t("assets.deck.label")}
                  className="flex items-center gap-1"
                >
                  <span className="me-1 text-xs text-muted-foreground tabular-nums">
                    {index + 1} / {total}
                  </span>
                  <Link
                    to="/assets/$symbol"
                    params={{ symbol: at(-1).symbol }}
                    viewTransition={{ types: ["backward"] }}
                    aria-label={t("assets.deck.previous", {
                      asset: at(-1).symbol,
                    })}
                    className="asset-step"
                  >
                    <ChevronLeft aria-hidden="true" className="size-4" />
                  </Link>
                  <Link
                    to="/assets/$symbol"
                    params={{ symbol: at(1).symbol }}
                    viewTransition={{ types: ["forward"] }}
                    aria-label={t("assets.deck.next", { asset: at(1).symbol })}
                    className="asset-step"
                  >
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </Link>
                </nav>
              )}
              <button
                type="button"
                aria-label={t("assets.deck.backToTop")}
                className="asset-step asset-top"
                onClick={(event) => {
                  event.currentTarget.closest("main")?.scrollTo({ top: 0 });
                }}
              >
                <ArrowUp aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>
        </div>
        <div key={symbol} className="asset-card-body">
          {children}
        </div>
      </div>
    </div>
  );
}
