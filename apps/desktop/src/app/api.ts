import { queryOptions } from "@tanstack/react-query";
import { commands } from "@/bindings";

export const appVersionQueryOptions = queryOptions({
  queryKey: ["app-version"],
  queryFn: () => commands.appVersion(),
});
