import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  createRouter,
  Link,
  type ErrorComponentProps,
  type RouterHistory,
} from "@tanstack/react-router";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

function NotFoundCard() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("errors.notFound.title")}</CardTitle>
        <CardDescription>
          <Link
            to="/summary"
            className="text-link underline underline-offset-4"
          >
            {t("errors.notFound.back")}
          </Link>
        </CardDescription>
      </CardHeader>
    </Card>
  );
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
