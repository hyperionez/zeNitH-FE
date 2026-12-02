import { useEffect, useRef } from "react";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Link,
  Outlet,
  useMatches,
  type StaticDataRouteOption,
} from "@tanstack/react-router";
import {
  ChartPie,
  Coins,
  List,
  Newspaper,
  Settings,
  ShieldAlert,
} from "lucide-react";
import type { ParseKeysWithoutVariables } from "i18next";
import { useTranslation } from "react-i18next";
import { announce } from "@/app/notifications";
import { toggleAmountsHidden } from "@/app/privacy";
import { BackupAttentionLink } from "@/components/BackupAttentionLink";
import { DemoBadge } from "@/components/DemoBadge";
import { NotificationPanel } from "@/components/NotificationPanel";
import { Toaster } from "@/components/Toaster";
import { Button } from "@/components/ui/button";

const navigationItems = [
  { to: "/summary", label: "nav.summary", icon: ChartPie },
  { to: "/assets", label: "nav.assets", icon: Coins },
  { to: "/news", label: "nav.news", icon: Newspaper },
  { to: "/events", label: "nav.events", icon: List },
  { to: "/risk", label: "nav.risk", icon: ShieldAlert },
  { to: "/settings", label: "nav.settings", icon: Settings },
] as const;

const firstHalf = Math.ceil(navigationItems.length / 2);

function pageTitle(
  matches: { staticData: StaticDataRouteOption; status: string }[],
): ParseKeysWithoutVariables {
  if (matches.some((match) => match.status === "notFound")) {
    return "errors.notFound.title";
  }
  return (
    matches
      .map((match) => match.staticData.title)
      .filter(Boolean)
      .at(-1) ?? "errors.notFound.title"
  );
}

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
}>()({
  component: RootLayout,
});

function RootLayout() {
  const { t } = useTranslation();
  const title = t(useMatches({ select: pageTitle }));
  const contentHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = `${title} | zeNitH`;
  }, [title]);

  useEffect(() => {
    function toggleOnShortcut(event: KeyboardEvent) {
      if (
        !event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.metaKey ||
        event.key.toLowerCase() !== "h" ||
        event.isComposing ||
        event.repeat
      ) {
        return;
      }
      event.preventDefault();
      announce(
        t(
          toggleAmountsHidden()
            ? "privacy.announceHidden"
            : "privacy.announceShown",
        ),
      );
    }
    document.addEventListener("keydown", toggleOnShortcut);
    return () => {
      document.removeEventListener("keydown", toggleOnShortcut);
    };
  }, [t]);

  const navigationLink = ({
    to,
    label,
    icon: Icon,
  }: (typeof navigationItems)[number]) => (
    <Button
      key={to}
      asChild
      variant="ghost"
      className="nav-pill h-9 gap-0 rounded-full px-2.5 aria-[current=page]:bg-primary aria-[current=page]:font-semibold aria-[current=page]:text-primary-foreground aria-[current=page]:hover:bg-primary aria-[current=page]:hover:text-primary-foreground forced-colors:aria-[current=page]:border-2"
    >
      <Link to={to}>
        <Icon />
        <span className="nav-pill-label">
          <span className="ps-1.5">{t(label)}</span>
        </span>
      </Link>
    </Button>
  );

  return (
    <div className="flex h-screen flex-col bg-background pt-3 text-foreground">
      <a
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          contentHeading.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:outline-2 focus:outline-offset-2 focus:outline-ring"
      >
        {t("shell.skipLink")}
      </a>
      <nav
        aria-label={t("nav.label")}
        className="pointer-events-none z-40 grid grid-cols-[1fr_auto_1fr] text-card-foreground drop-shadow-lg"
      >
        <div className="pointer-events-auto flex items-center gap-1 justify-self-end rounded-s-full border-y border-s bg-card py-1.5 ps-1.5 pe-1">
          {navigationItems.slice(0, firstHalf).map(navigationLink)}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-auto flex items-center border-y bg-card px-2 text-2xl"
        >
          <span className="brand-mark brand-mark--nav" />
        </div>
        <div className="pointer-events-auto flex items-center gap-1 justify-self-start rounded-e-full border-y border-e bg-card py-1.5 ps-1 pe-1.5">
          {navigationItems.slice(firstHalf).map(navigationLink)}
        </div>
      </nav>
      <main className="min-h-0 flex-1 overflow-auto">
        <div className="relative px-4 py-6 sm:px-6 lg:px-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h1
              id="content"
              ref={contentHeading}
              tabIndex={-1}
              className="text-xl font-medium"
            >
              {title}
            </h1>
            <div className="flex items-center gap-3">
              <DemoBadge />
              <BackupAttentionLink />
              <NotificationPanel />
            </div>
          </div>
          <Outlet />
        </div>
      </main>
      <Toaster />
    </div>
  );
}
