import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import {
  EyeOff,
  FileSpreadsheet,
  ImageUp,
  Inbox,
  Newspaper,
  Plus,
  Scale,
  Settings,
  ShieldCheck,
  Sparkles,
  SquarePen,
  type LucideIcon,
} from "lucide-react";
import type { ParseKeysWithoutVariables } from "i18next";
import { useTranslation } from "react-i18next";
import {
  pendingProposalCountQueryOptions,
  reconcileOpenCountQueryOptions,
} from "@/app/api";
import { announce } from "@/app/notifications";
import { toggleAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { ActiveHelperPill } from "./ActiveHelperPill";
import { DockTooltip, useDockTooltips } from "./DockTooltip";
import { NavCount } from "./NavCount";

const helperPages = [
  { to: "/assistant", label: "dock.assistant", icon: Sparkles },
  { to: "/proposals", label: "nav.proposals", icon: Inbox },
  { to: "/reconcile", label: "nav.reconcile", icon: Scale },
  { to: "/news", label: "nav.news", icon: Newspaper },
  { to: "/verify", label: "nav.verify", icon: ShieldCheck },
  { to: "/settings", label: "nav.settings", icon: Settings },
] as const satisfies readonly {
  to: string;
  label: ParseKeysWithoutVariables;
  icon: LucideIcon;
}[];

const quickActions = [
  { name: "record", label: "dock.recordEvent", icon: SquarePen },
  { name: "csv", label: "dock.importCsv", icon: FileSpreadsheet },
  { name: "screenshot", label: "dock.importScreenshot", icon: ImageUp },
] as const satisfies readonly {
  name: string;
  label: ParseKeysWithoutVariables;
  icon: LucideIcon;
}[];

export interface DockActions {
  onRecordEvent: () => void;
  onImportCsv: () => void;
  onImportScreenshot: () => void;
  recordBlocked?: boolean;
}

function DockArm({
  label,
  orientation,
  children,
}: {
  label: string;
  orientation: "vertical" | "horizontal";
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-orientation={orientation}
      className="dock-arm"
    >
      {children}
    </div>
  );
}

function activeHelper(pathname: string) {
  return helperPages.find(
    ({ to }) => pathname === to || pathname.startsWith(`${to}/`),
  );
}

export function CornerDock({
  onRecordEvent,
  onImportCsv,
  onImportScreenshot,
  recordBlocked = false,
}: DockActions) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const pathname = useLocation({ select: (location) => location.pathname });
  const pending = useQuery(pendingProposalCountQueryOptions).data;
  const openFindings = useQuery(reconcileOpenCountQueryOptions).data;
  const amountsHidden = useAmountsHidden();
  const { triggerProps, tooltipProps, dismiss, hide } = useDockTooltips();
  const armsId = `${id}-arms`;
  const tooltipId = (name: string) => `${id}-tip-${name}`;
  const pendingText =
    pending !== undefined && pending > 0
      ? t("nav.pendingCount", { count: pending })
      : null;
  const openFindingsText =
    openFindings !== undefined && openFindings > 0
      ? t("dock.reconcileCount", { count: openFindings })
      : null;
  const current = activeHelper(pathname);

  useEffect(() => {
    if (!open) {
      return;
    }
    function closeAndRefocus() {
      hide();
      setOpen(false);
      triggerRef.current?.focus();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (document.querySelector("dialog:modal") !== null) {
        return;
      }
      if (dismiss()) {
        return;
      }
      event.preventDefault();
      closeAndRefocus();
    }
    function onClick(event: MouseEvent) {
      if (event.target === scrimRef.current) {
        closeAndRefocus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick);
    };
  }, [open, dismiss, hide]);

  function closeBefore(action?: () => void) {
    hide();
    triggerRef.current?.focus();
    setOpen(false);
    action?.();
  }

  const actionHandlers = {
    record: onRecordEvent,
    csv: onImportCsv,
    screenshot: onImportScreenshot,
  };

  return (
    <div className="corner-dock" data-open={open ? "" : undefined}>
      {open ? (
        <div ref={scrimRef} aria-hidden="true" className="dock-scrim" />
      ) : null}
      {!open && current !== undefined ? (
        <ActiveHelperPill label={t(current.label)} />
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={armsId}
        aria-label={
          open
            ? t("dock.close")
            : pendingText === null
              ? t("dock.open")
              : `${t("dock.open")}, ${pendingText}`
        }
        onClick={() => {
          hide();
          setOpen(!open);
        }}
        className="dock-trigger"
      >
        <Plus aria-hidden="true" className="dock-trigger-icon" />
        {open ? null : <NavCount count={pending} />}
      </button>
      <div id={armsId} hidden={!open} className="dock-arms">
        <DockArm label={t("dock.helperPages")} orientation="vertical">
          {helperPages.map(({ to, label, icon: Icon }) => {
            const tip = tooltipId(to.slice(1));
            const count =
              to === "/proposals"
                ? pending
                : to === "/reconcile"
                  ? openFindings
                  : undefined;
            return (
              <div key={to} className="dock-item">
                <Link
                  to={to}
                  {...triggerProps(tip)}
                  onClick={() => {
                    closeBefore();
                  }}
                  className="dock-button"
                >
                  <Icon aria-hidden="true" />
                  <NavCount count={count} />
                </Link>
                <DockTooltip id={tip} {...tooltipProps()}>
                  {to === "/reconcile" ? (
                    openFindingsText === null ? (
                      t(label)
                    ) : (
                      <>
                        <span aria-hidden="true">{t(label)}</span>
                        <span className="sr-only">{openFindingsText}</span>
                      </>
                    )
                  ) : count !== undefined && pendingText !== null ? (
                    `${t(label)}, ${pendingText}`
                  ) : (
                    t(label)
                  )}
                </DockTooltip>
              </div>
            );
          })}
        </DockArm>
        <DockArm label={t("dock.quickActions")} orientation="horizontal">
          {quickActions.map((action) => {
            const tip = tooltipId(action.name);
            const Icon = action.icon;
            return (
              <div key={action.name} className="dock-item">
                <button
                  type="button"
                  {...triggerProps(tip)}
                  disabled={action.name === "record" && recordBlocked}
                  onClick={() => {
                    closeBefore(actionHandlers[action.name]);
                  }}
                  className="dock-button"
                >
                  <Icon aria-hidden="true" />
                </button>
                <DockTooltip id={tip} {...tooltipProps()}>
                  {t(action.label)}
                </DockTooltip>
              </div>
            );
          })}
          <div className="dock-item">
            <button
              type="button"
              {...triggerProps(tooltipId("hide"))}
              aria-pressed={amountsHidden}
              onClick={() => {
                announce(
                  t(
                    toggleAmountsHidden()
                      ? "privacy.announceHidden"
                      : "privacy.announceShown",
                  ),
                );
              }}
              className="dock-button"
            >
              <EyeOff aria-hidden="true" />
            </button>
            <DockTooltip id={tooltipId("hide")} {...tooltipProps()}>
              {t("dock.hideAmounts")}
            </DockTooltip>
          </div>
        </DockArm>
      </div>
    </div>
  );
}
