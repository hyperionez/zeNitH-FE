import { queryOptions } from "@tanstack/react-query";
import { commands } from "@/bindings";

export type {
  CommandErrorKind,
  HealthDto_Serialize as HealthDto,
  HealthStatus,
} from "@/bindings";

export const appVersionQueryOptions = queryOptions({
  queryKey: ["app-version"],
  queryFn: () => commands.appVersion(),
});

export const healthQueryOptions = queryOptions({
  queryKey: ["health"],
  queryFn: () => commands.healthCheck(),
  refetchInterval: (query) =>
    query.state.data?.status === "connected" ? false : 30_000,
});
