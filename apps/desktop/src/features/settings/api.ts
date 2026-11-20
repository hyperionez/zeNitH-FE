import { useRef } from "react";
import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { commands, type ConnectionSettingsInput } from "@/bindings";

export type {
  ConnectionSettingsDto,
  ConnectionSettingsInput,
} from "@/bindings";

export const connectionSettingsQueryOptions = queryOptions({
  queryKey: ["connection-settings"],
  queryFn: () => commands.getConnectionSettings(),
});

export function useSaveConnectionSettings() {
  const queryClient = useQueryClient();
  const password = useRef<string | null>(null);
  const { mutate, ...mutation } = useMutation({
    mutationFn: (input: ConnectionSettingsInput) => {
      const secret = password.current;
      password.current = null;
      return commands.saveConnectionSettings(input, secret);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
  return {
    ...mutation,
    save: (input: ConnectionSettingsInput, secret: string | null) => {
      password.current = secret;
      mutate(input);
    },
  };
}
