import { useEffect, useRef } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Link,
  Outlet,
  useMatches,
  type StaticDataRouteOption,
} from "@tanstack/react-router";
import { ChartPie, Coins, List, ShieldAlert } from "lucide-react";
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
import { toggleAmountsHidden } from "@/app/privacy";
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
import { Toaster } from "@/components/Toaster";
import { Button } from "@/components/ui/button";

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

function ShellDock() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const blocked = useDemoSwitching();
  const recordDialog = useRef<DialogOpener>(null);
  const csvDialog = useRef<DialogOpener>(null);
  const screenshotDialog = useRef<DialogOpener>(null);

  return (
    <>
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
      <main className="min-h-0 flex-1 overflow-auto pb-24">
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
              <AnchorAlarmLink />
              <BackupAttentionLink />
              <NotificationPanel />
            </div>
          </div>
          <Outlet />
        </div>
      </main>
      <ShellDock />
      <Toaster />
    </div>
  );
}
