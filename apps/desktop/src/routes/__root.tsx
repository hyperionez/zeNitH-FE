import { useEffect, useRef, type RefObject } from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Link,
  Outlet,
  useLocation,
  useMatches,
  useNavigate,
  type StaticDataRouteOption,
} from "@tanstack/react-router";
import { ChartPie, Coins, List, Search, ShieldAlert } from "lucide-react";
import type { ParseKeysWithoutVariables } from "i18next";
import { useTranslation } from "react-i18next";
import {
  invalidateLedger,
  previewEvent,
  recordEvent,
  tradeAmount,
  useDemoSwitching,
} from "@/app/api";
import { announce, notify } from "@/app/notifications";
import { toggleAmountsHidden, useAmountsHidden } from "@/app/privacy";
import {
  SplashTransitionProvider,
  useSplash,
  type AppDestination,
} from "@/app/splash/SplashContext";
import {
  toggledOverride,
  transitionColorScheme,
  useColorScheme,
} from "@/app/theme";
import {
  CommandPalette,
  type PaletteCommand,
  type PaletteOpener,
} from "@/components/CommandPalette";
import { BackupAttentionLink } from "@/components/BackupAttentionLink";
import { AnchorAlarmLink } from "@/components/AnchorAlarmLink";
import { CornerDock } from "@/components/CornerDock";
import { DemoBadge } from "@/components/DemoBadge";
import {
  RecordEventDialog,
  type DialogOpener,
} from "@/components/events/RecordEventDialog";
import { NotificationPanel } from "@/components/NotificationPanel";
import {
  ImportCsvDialog,
  ImportScreenshotDialog,
} from "@/features/proposals/ImportDialogs";
import {
  summaryQueryOptions,
  verificationQueryOptions,
} from "@/features/summary/api";
import { Toaster } from "@/components/Toaster";
import { Button } from "@/components/ui/button";
import { signOf } from "@/lib/format";

const navigationItems = [
  { to: "/summary", label: "nav.summary", icon: ChartPie },
  { to: "/assets", label: "nav.assets", icon: Coins },
  { to: "/events", label: "nav.events", icon: List },
  { to: "/risk", label: "nav.risk", icon: ShieldAlert },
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

const palettePages: {
  to: AppDestination | "/landing";
  label: ParseKeysWithoutVariables;
}[] = [
  { to: "/summary", label: "nav.summary" },
  { to: "/assets", label: "nav.assets" },
  { to: "/events", label: "nav.events" },
  { to: "/risk", label: "nav.risk" },
  { to: "/news", label: "nav.news" },
  { to: "/assistant", label: "dock.assistant" },
  { to: "/proposals", label: "nav.proposals" },
  { to: "/reconcile", label: "nav.reconcile" },
  { to: "/verify", label: "nav.verify" },
  { to: "/settings", label: "nav.settings" },
  { to: "/landing", label: "nav.landing" },
];

function announceAmountsToggle(hidden: boolean) {
  return hidden ? "privacy.announceHidden" : "privacy.announceShown";
}

function ShellDock({
  paletteRef,
}: {
  paletteRef: RefObject<PaletteOpener | null>;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const amountsHidden = useAmountsHidden();
  const scheme = useColorScheme();
  const summary = useQuery({ ...summaryQueryOptions, enabled: false });
  const queryClient = useQueryClient();
  const blocked = useDemoSwitching();
  const recordDialog = useRef<DialogOpener>(null);
  const csvDialog = useRef<DialogOpener>(null);
  const screenshotDialog = useRef<DialogOpener>(null);
  const held = (summary.data?.positions ?? []).filter(
    (position) => signOf(position.quantity) !== "zero",
  );
  const commands: PaletteCommand[] = [
    ...palettePages.map(({ to, label }) => ({
      id: `page-${to.slice(1)}`,
      group: "navigate" as const,
      label: t(label),
      run: () => {
        void navigate({ to });
      },
    })),
    {
      id: "record",
      group: "actions",
      label: t("dock.recordEvent"),
      disabled: blocked,
      run: () => {
        recordDialog.current?.open();
      },
    },
    {
      id: "import-csv",
      group: "actions",
      label: t("dock.importCsv"),
      run: () => {
        csvDialog.current?.open();
      },
    },
    {
      id: "import-screenshot",
      group: "actions",
      label: t("dock.importScreenshot"),
      run: () => {
        screenshotDialog.current?.open();
      },
    },
    {
      id: "verify-ledger",
      group: "actions",
      label: t("palette.verifyLedger"),
      run: () => {
        void queryClient.resetQueries({
          queryKey: verificationQueryOptions.queryKey,
        });
        void navigate({ to: "/summary" });
      },
    },
    {
      id: "amounts",
      group: "view",
      label: t(amountsHidden ? "privacy.showAmounts" : "privacy.toggle"),
      run: () => {
        announce(t(announceAmountsToggle(toggleAmountsHidden())));
      },
    },
    {
      id: "theme",
      group: "view",
      label: t(
        scheme.rendered === "dark"
          ? "settings.theme.switchToLight"
          : "settings.theme.switchToDark",
      ),
      run: () => {
        void transitionColorScheme(null, () => {
          scheme.setOverride(toggledOverride(scheme.stored));
        });
      },
    },
    ...held.map((position) => ({
      id: `asset-${position.asset}`,
      group: "assets" as const,
      label: position.asset,
      run: () => {
        void navigate({
          to: "/assets/$symbol",
          params: { symbol: position.asset },
        });
      },
    })),
  ];

  return (
    <>
      <CommandPalette ref={paletteRef} commands={commands} />
      <CornerDock
        recordBlocked={blocked}
        onRecordEvent={() => {
          recordDialog.current?.open();
        }}
        onImportCsv={() => {
          csvDialog.current?.open();
        }}
        onImportScreenshot={() => {
          screenshotDialog.current?.open();
        }}
      />
      <ImportCsvDialog ref={csvDialog} />
      <ImportScreenshotDialog ref={screenshotDialog} />
      <RecordEventDialog
        ref={recordDialog}
        showTrigger={false}
        blocked={blocked}
        onTradeAmount={tradeAmount}
        onPreview={previewEvent}
        onRecord={async (draft) => {
          const recorded = await recordEvent(draft);
          await invalidateLedger(queryClient);
          notify({
            tone: "success",
            title: t("events.record.recorded", { seq: recorded.seq }),
          });
        }}
      />
    </>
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
  const landing = useLocation({
    select: (location) => location.pathname === "/landing",
  });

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
      announce(t(announceAmountsToggle(toggleAmountsHidden())));
    }
    document.addEventListener("keydown", toggleOnShortcut);
    return () => {
      document.removeEventListener("keydown", toggleOnShortcut);
    };
  }, [t]);

  return (
    <SplashTransitionProvider>
      {landing ? <Outlet /> : <AppShell title={title} />}
      <Toaster />
    </SplashTransitionProvider>
  );
}

function AppShell({ title }: { title: string }) {
  const { t } = useTranslation();
  const { arrived } = useSplash();
  const contentHeading = useRef<HTMLHeadingElement>(null);
  const paletteRef = useRef<PaletteOpener>(null);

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
        className="pointer-events-none z-40 grid grid-cols-[1fr_auto_1fr] text-card-foreground"
      >
        <div className="nav-segment pointer-events-auto flex items-center gap-1 justify-self-end rounded-s-full border-y border-s py-1.5 ps-1.5 pe-1">
          {navigationItems.slice(0, firstHalf).map(navigationLink)}
        </div>
        <div className="nav-segment pointer-events-auto flex items-center border-y px-1 text-2xl">
          <Link
            to="/landing"
            id="nav-center-logo"
            aria-label={t("nav.openLanding")}
            title={t("nav.openLanding")}
            data-docked={arrived ? "true" : undefined}
            className="nav-logo"
          >
            <span className="brand-mark brand-mark--nav" />
          </Link>
        </div>
        <div className="nav-segment pointer-events-auto flex items-center gap-1 justify-self-start rounded-e-full border-y border-e py-1.5 ps-1 pe-1.5">
          {navigationItems.slice(firstHalf).map(navigationLink)}
        </div>
      </nav>
      <main className="min-h-0 flex-1 overflow-auto pb-24">
        <div
          className="relative px-4 py-6 sm:px-6 lg:px-8"
          data-arrived={arrived ? "" : undefined}
        >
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
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                aria-label={t("palette.open")}
                aria-keyshortcuts="Control+K"
                onClick={() => {
                  paletteRef.current?.open();
                }}
              >
                <Search />
                <kbd className="font-sans text-xs">Ctrl+K</kbd>
              </Button>
              <DemoBadge />
              <AnchorAlarmLink />
              <BackupAttentionLink />
              <NotificationPanel />
            </div>
          </div>
          <Outlet />
        </div>
      </main>
      <ShellDock paletteRef={paletteRef} />
    </div>
  );
}
