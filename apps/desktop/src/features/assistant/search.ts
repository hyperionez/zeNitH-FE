import type { SearchSchemaInput } from "@tanstack/react-router";

export const assistantPrefills = ["reconciliation"] as const;

export type AssistantPrefill = (typeof assistantPrefills)[number];

export interface AssistantSearch {
  ask?: AssistantPrefill;
}

export function validateAssistantSearch(
  search: AssistantSearch & SearchSchemaInput,
): AssistantSearch {
  const ask = assistantPrefills.find((known) => known === search.ask);
  return ask === undefined ? {} : { ask };
}
