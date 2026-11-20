import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRouter,
  type ErrorComponentProps,
  type RouterHistory,
} from "@tanstack/react-router";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { NotFoundCard } from "@/components/StateCards";
import { useTranslation } from "react-i18next";
import type { ParseKeysWithoutVariables } from "i18next";
import { routeTree } from "@/routeTree.gen";

function RouteErrorCard({ error }: ErrorComponentProps) {
  const { t } = useTranslation();
  return (
    <Card role="alert">
      <CardHeader>
        <CardTitle>{t("errors.route.title")}</CardTitle>
        <CardDescription>
          {error instanceof Error ? error.message : String(error)}
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

export function createAppRouter({
  history,
  queryClient,
}: {
  history: RouterHistory;
  queryClient: QueryClient;
}) {
  return createRouter({
    routeTree,
    history,
    context: { queryClient },
    scrollToTopSelectors: ["main"],
    defaultErrorComponent: RouteErrorCard,
    defaultNotFoundComponent: NotFoundCard,
    Wrap: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
  interface StaticDataRouteOption {
    title?: ParseKeysWithoutVariables;
  }
}
