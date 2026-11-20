import { useRef } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Outlet,
  useMatches,
  type StaticDataRouteOption,
} from "@tanstack/react-router";
import { ChartPie, List, Settings, ShieldAlert } from "lucide-react";
import { appVersionQueryOptions } from "@/app/api";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

const navigationItems = [
  { to: "/summary", label: "Ringkasan", icon: ChartPie },
  { to: "/events", label: "Event", icon: List },
  { to: "/risk", label: "Risiko", icon: ShieldAlert },
  { to: "/settings", label: "Pengaturan", icon: Settings },
] as const;

function pageTitle(matches: { staticData: StaticDataRouteOption }[]) {
  return (
    matches
      .map((match) => match.staticData.title)
      .filter(Boolean)
      .at(-1) ?? "Halaman tidak ditemukan"
  );
}

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
}>()({
  head: ({ matches }) => ({
    meta: [{ title: `${pageTitle(matches)} | zeNitH` }],
  }),
  component: RootLayout,
});

function RootLayout() {
  const title = useMatches({ select: pageTitle });
  const appVersion = useQuery(appVersionQueryOptions);
  const contentHeading = useRef<HTMLHeadingElement>(null);

  return (
    <div className="flex h-screen bg-background text-foreground">
      <HeadContent />
      <a
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          contentHeading.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:outline-2 focus:outline-offset-2 focus:outline-ring"
      >
        Lewati ke konten utama
      </a>
      <div className="flex w-56 shrink-0 flex-col gap-4 border-r bg-sidebar bg-linear-to-b from-sidebar to-sidebar-end p-4 text-sidebar-foreground">
        <span className="brand-lockup px-2 py-1 text-[2rem] text-foreground">
          <span aria-hidden="true" className="brand-mark" />
          <span className="brand-wordmark">zenith</span>
        </span>
        <nav aria-label="Navigasi utama" className="flex flex-col gap-1">
          {navigationItems.map(({ to, label, icon: Icon }) => (
            <Button
              key={to}
              asChild
              variant="ghost"
              className="justify-start aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-semibold aria-[current=page]:text-sidebar-accent-foreground aria-[current=page]:shadow-[inset_3px_0_0_var(--sidebar-primary)] forced-colors:aria-[current=page]:border-s-4"
            >
              <Link to={to}>
                <Icon />
                {label}
              </Link>
            </Button>
          ))}
        </nav>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between px-6">
          <h1
            id="content"
            ref={contentHeading}
            tabIndex={-1}
            className="text-base font-medium"
          >
            {title}
          </h1>
          <span className="text-sm text-muted-foreground">
            v{appVersion.data ?? "-"}
          </span>
        </header>
        <Separator />
        <main className="flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
