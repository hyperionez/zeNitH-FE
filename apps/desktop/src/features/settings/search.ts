import type { SearchSchemaInput } from "@tanstack/react-router";

export const settingsSections = [
  "ai",
  "mcp",
  "exchange",
  "demo",
  "anchor",
] as const;

export type SettingsSectionKey = (typeof settingsSections)[number];

export interface SettingsSearch {
  section?: SettingsSectionKey;
}

export function validateSettingsSearch(
  search: SettingsSearch & SearchSchemaInput,
): SettingsSearch {
  const section = settingsSections.find((known) => known === search.section);
  return section === undefined ? {} : { section };
}
