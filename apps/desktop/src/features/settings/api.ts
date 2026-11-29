import { useRef } from "react";
import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import type { HealthDto } from "@/app/types";
import { commands, type ConnectionSettingsInput } from "@/bindings";

export type {
  ConnectionSettingsDto,
  ConnectionSettingsInput,
} from "@/bindings";

export const connectionSettingsQueryOptions = queryOptions({
  queryKey: ["connection-settings"],
  queryFn: () => commands.getConnectionSettings(),
});

export function useSaveConnectionSettings({
  onSaved,
  onFailed,
}: {
  onSaved: (health: HealthDto) => void;
  onFailed: (error: unknown) => void;
}) {
  const queryClient = useQueryClient();
  const password = useRef<string | null>(null);
  const { mutate, ...mutation } = useMutation({
    mutationFn: (input: ConnectionSettingsInput) => {
      const secret = password.current;
      password.current = null;
      return commands.saveConnectionSettings(input, secret);
    },
    onSuccess: (health) => {
      void queryClient.invalidateQueries();
      onSaved(health);
    },
    onError: onFailed,
  });
  return {
    ...mutation,
    save: (input: ConnectionSettingsInput, secret: string | null) => {
      password.current = secret;
      mutate(input);
    },
  };
}

export const marketSettingsQueryOptions = queryOptions({
  queryKey: ["market-settings"],
  queryFn: () => commands.getMarketSettings(),
});

const rateDependentKeys = [["risk-report"], ["performance-history"]];

export function useSetRiskFreeRate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (percent: string) => commands.setRiskFreeRate(percent),
    onSuccess: (settings) => {
      queryClient.setQueryData(marketSettingsQueryOptions.queryKey, settings);
      return Promise.all(
        rateDependentKeys.map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
}
