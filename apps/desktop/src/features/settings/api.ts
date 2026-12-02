import { useRef } from "react";
import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { backupStatusQueryOptions, demoModeMutationKey } from "@/app/api";
import type { BackupStatusDto, HealthDto } from "@/app/types";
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

function useStoreBackupStatus() {
  const queryClient = useQueryClient();
  return (status: BackupStatusDto) => {
    queryClient.setQueryData(backupStatusQueryOptions.queryKey, status);
  };
}

export function useRunBackupNow() {
  const store = useStoreBackupStatus();
  return useMutation({
    mutationFn: () => commands.runBackupNow(),
    onSuccess: store,
  });
}

export function useChooseBackupFolder() {
  const store = useStoreBackupStatus();
  return useMutation({
    mutationFn: () => commands.chooseBackupFolder(),
    onSuccess: store,
  });
}

function useSecretMutation<T>(
  send: (secret: string | null) => Promise<T>,
  onSuccess?: (result: T) => void,
) {
  const secret = useRef<string | null>(null);
  const { mutate, ...mutation } = useMutation({
    mutationFn: () => {
      const sent = secret.current;
      secret.current = null;
      return send(sent);
    },
    onSuccess,
  });
  return {
    ...mutation,
    submit: (value: string | null, options?: { onSuccess?: () => void }) => {
      secret.current = value;
      mutate(undefined, options);
    },
  };
}

export function useSetBackupPassphrase() {
  const store = useStoreBackupStatus();
  return useSecretMutation(
    (passphrase) => commands.setBackupPassphrase(passphrase ?? ""),
    store,
  );
}

export function useChooseBackupFile() {
  return useMutation({ mutationFn: () => commands.chooseBackupFile() });
}

export function useVerifyBackupFile() {
  return useSecretMutation((passphrase) =>
    commands.verifyBackupFile(passphrase),
  );
}

function useReloadEverything() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.resetQueries();
    void commands
      .refreshMarket()
      .catch(() => null)
      .finally(() => queryClient.invalidateQueries());
  };
}

export function useSetDemoMode({
  onDone,
  onFailed,
}: {
  onDone: (enabled: boolean) => void;
  onFailed: (error: unknown) => void;
}) {
  const reload = useReloadEverything();
  const password = useRef<string | null>(null);
  const { mutate, ...mutation } = useMutation({
    mutationKey: [...demoModeMutationKey, "switch"],
    mutationFn: (enabled: boolean) => {
      const secret = password.current;
      password.current = null;
      return commands.setDemoMode(enabled, secret);
    },
    onSuccess: async (_health, enabled) => {
      await reload();
      onDone(enabled);
    },
    onError: onFailed,
  });
  return {
    ...mutation,
    switchTo: (enabled: boolean, secret: string | null) => {
      password.current = secret;
      mutate(enabled);
    },
  };
}

export function useResetDemoData({
  onDone,
  onFailed,
}: {
  onDone: () => void;
  onFailed: (error: unknown) => void;
}) {
  const reload = useReloadEverything();
  return useMutation({
    mutationKey: [...demoModeMutationKey, "reset"],
    mutationFn: () => commands.resetDemoData(),
    onSuccess: async () => {
      await reload();
      onDone();
    },
    onError: onFailed,
  });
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
