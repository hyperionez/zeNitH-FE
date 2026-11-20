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
import { routeTree } from "@/routeTree.gen";

function RouteErrorCard({ error }: ErrorComponentProps) {
  return (
    <Card role="alert">
      <CardHeader>
        <CardTitle>Terjadi kesalahan</CardTitle>
        <CardDescription>
          {error instanceof Error ? error.message : String(error)}
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

function NotFoundCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Halaman tidak ditemukan</CardTitle>
        <CardDescription>
          <Link
            to="/summary"
            className="text-link underline underline-offset-4"
          >
            Kembali ke Ringkasan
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
    title?: string;
  }
}
