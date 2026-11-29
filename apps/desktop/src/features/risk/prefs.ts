import { readStorage, writeStorage } from "@/lib/storage";
import type { RiskWindowInput } from "./api";

export type RiskTab = "forward" | "history";

export const riskTabs: RiskTab[] = ["forward", "history"];

export const riskWindows: RiskWindowInput[] = [
  "days30",
  "days90",
  "days365",
  "since_inception",
];

const defaultTab: RiskTab = "forward";
const defaultWindow: RiskWindowInput = "days90";
const tabKey = "risk-tab";
const windowKey = "risk-window";

export function readStoredTab(): RiskTab {
  const stored = readStorage(tabKey);
  return riskTabs.find((tab) => tab === stored) ?? defaultTab;
}

export function storeTab(tab: RiskTab) {
  writeStorage(tabKey, tab === defaultTab ? null : tab);
}

export function readStoredWindow(): RiskWindowInput {
  const stored = readStorage(windowKey);
  return riskWindows.find((window) => window === stored) ?? defaultWindow;
}

export function storeWindow(window: RiskWindowInput) {
  writeStorage(windowKey, window === defaultWindow ? null : window);
}
