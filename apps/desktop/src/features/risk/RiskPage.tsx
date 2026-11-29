import {
  lazy,
  Suspense,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { SegmentedChoice } from "@/components/charts";
import { Skeleton } from "@/components/Skeleton";
import type { RiskWindowInput } from "./api";
import { ForwardRisk } from "./ForwardRisk";
import {
  readStoredTab,
  readStoredWindow,
  riskTabs,
  riskWindows,
  storeTab,
  storeWindow,
  type RiskTab,
} from "./prefs";

const HistoryRisk = lazy(async () => ({
  default: (await import("./HistoryRisk")).HistoryRisk,
}));

const keyMoves = new Map<string, (index: number, count: number) => number>([
  ["ArrowRight", (index, count) => (index + 1) % count],
  ["ArrowLeft", (index, count) => (index - 1 + count) % count],
  ["Home", () => 0],
  ["End", (_, count) => count - 1],
]);

export function RiskPage() {
  const { t } = useTranslation();
  const id = useId();
  const [tab, setTab] = useState<RiskTab>(readStoredTab);
  const [window, setWindow] = useState<RiskWindowInput>(readStoredWindow);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (next: RiskTab) => {
    setTab(next);
    storeTab(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const move = keyMoves.get(event.key);
    if (move === undefined) {
      return;
    }
    event.preventDefault();
    const index = move(riskTabs.indexOf(tab), riskTabs.length);
    const next = riskTabs.at(index);
    if (next !== undefined) {
      select(next);
      tabRefs.current[index]?.focus();
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label={t("risk.tabs.label")}
          className="inline-flex rounded-lg border border-input p-0.5"
        >
          {riskTabs.map((option, index) => (
            <button
              key={option}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${id}-${option}-tab`}
              aria-selected={tab === option}
              aria-controls={
                tab === option ? `${id}-${option}-panel` : undefined
              }
              tabIndex={tab === option ? 0 : -1}
              onClick={() => {
                select(option);
              }}
              onKeyDown={onKeyDown}
              className="inline-flex min-h-9 items-center rounded-md px-4 text-sm aria-selected:bg-accent aria-selected:font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {t(`risk.tabs.${option}`)}
            </button>
          ))}
        </div>
        <SegmentedChoice
          legend={t("risk.window.legend")}
          value={window}
          onChange={(next) => {
            setWindow(next);
            storeWindow(next);
          }}
          options={riskWindows.map((option) => ({
            value: option,
            label: t(`risk.window.${option}`),
          }))}
        />
      </div>
      <div
        role="tabpanel"
        id={`${id}-${tab}-panel`}
        aria-labelledby={`${id}-${tab}-tab`}
        tabIndex={0}
        className="focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        {tab === "forward" ? (
          <ForwardRisk window={window} />
        ) : (
          <Suspense fallback={<Skeleton className="h-72 w-full" />}>
            <HistoryRisk window={window} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
