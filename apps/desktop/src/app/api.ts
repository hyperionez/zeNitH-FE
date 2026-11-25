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
