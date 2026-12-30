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
import { errorKind } from "@/app/errors";
import { routeTransitionTypes } from "@/app/route-transitions";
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
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (_failureCount, error) => errorKind(error) === "db_unavailable",
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10_000),
      },
    },
  });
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
    defaultViewTransition: {
      types: ({ fromLocation, toLocation }) =>
        routeTransitionTypes(fromLocation?.pathname, toLocation.pathname),
    },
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
