import { useRef } from "react";
import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  aiSettingsQueryOptions,
  anchorStatusQueryKey,
  backupStatusQueryOptions,
  demoModeMutationKey,
  exchangeStatusQueryOptions,
  invalidateReconciliation,
  refreshAnchorData,
  type AnchorStatusDto,
} from "@/app/api";
import { clearConversation } from "@/app/conversation";
import type {
  AiSettingsDto,
  BackupStatusDto,
  ExchangeStatusDto,
  HealthDto,
} from "@/app/types";
import {
  commands,
  type AnchorSettingsInput,
  type ConnectionSettingsInput,
  type SaveAiSettingsInput_Deserialize as SaveAiSettingsInput,
} from "@/bindings";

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
      clearConversation();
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
    clearConversation();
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

function useStoreAiSettings() {
  const queryClient = useQueryClient();
  return (settings: AiSettingsDto) => {
    queryClient.setQueryData(aiSettingsQueryOptions.queryKey, settings);
  };
}

export function useSaveAiSettings() {
  const store = useStoreAiSettings();
  const apiKey = useRef<string | null>(null);
  const { mutate, ...mutation } = useMutation({
    mutationFn: (input: SaveAiSettingsInput) => {
      const key = apiKey.current;
      apiKey.current = null;
      return commands.saveAiSettings(
        key === null ? input : { ...input, api_key: key },
      );
    },
    onSuccess: store,
  });
  return {
    ...mutation,
    save: (
      input: SaveAiSettingsInput,
      options?: {
        onSuccess?: (settings: AiSettingsDto) => void;
        onError?: (error: unknown) => void;
      },
    ) => {
      mutate(input, options);
    },
    saveKey: (key: string, options?: { onSuccess?: () => void }) => {
      apiKey.current = key;
      mutate({}, options);
    },
  };
}

export { exchangeStatusQueryOptions };

function useStoreExchangeStatus() {
  const queryClient = useQueryClient();
  return (status: ExchangeStatusDto) => {
    queryClient.setQueryData(exchangeStatusQueryOptions.queryKey, status);
    void invalidateReconciliation(queryClient);
  };
}

export function useSaveBybitCredentials() {
  const store = useStoreExchangeStatus();
  const credentials = useRef<{ key: string; secret: string } | null>(null);
  const { mutate, ...mutation } = useMutation({
    mutationFn: () => {
      const sent = credentials.current;
      credentials.current = null;
      return commands.saveBybitCredentials(sent?.key ?? "", sent?.secret ?? "");
    },
    onSuccess: store,
  });
  return {
    ...mutation,
    submit: (
      key: string,
      secret: string,
      options?: { onSuccess?: () => void },
    ) => {
      credentials.current = { key, secret };
      mutate(undefined, options);
    },
  };
}

export function useDeleteBybitCredentials() {
  const store = useStoreExchangeStatus();
  return useMutation({
    mutationFn: () => commands.deleteBybitCredentials(),
    onSuccess: store,
  });
}

export function useDeleteAiApiKey() {
  const store = useStoreAiSettings();
  return useMutation({
    mutationFn: () => commands.deleteAiApiKey(),
    onSuccess: store,
  });
}

export function useClassifyOtherCategories() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => commands.classifyOtherCategories(),
    onSuccess: () =>
      Promise.all(
        [["summary"], ["valuation"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["llm-telemetry"] }),
  });
}

export function useClearLlmCache() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => commands.clearLlmCache(),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["llm-telemetry"] }),
  });
}

export const testnetChainId = 998;
export const defaultRpcUrl = "https://rpc.hyperliquid-testnet.xyz/evm";

function useStoreAnchorStatus() {
  const queryClient = useQueryClient();
  return (status: AnchorStatusDto) => {
    queryClient.setQueryData(anchorStatusQueryKey, status);
    void refreshAnchorData(queryClient);
  };
}

export function useSaveAnchorSettings() {
  const store = useStoreAnchorStatus();
  return useMutation({
    mutationFn: (settings: AnchorSettingsInput) =>
      commands.saveAnchorSettings(settings),
    onSuccess: store,
  });
}

export function useChooseAnchorEnvFile() {
  const store = useStoreAnchorStatus();
  return useMutation({
    mutationFn: () => commands.chooseAnchorEnvFile(),
    onSuccess: store,
  });
}

export function useReadAnchorDeployment() {
  return useMutation({
    mutationFn: () => commands.readAnchorDeployment(),
  });
}
