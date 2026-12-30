import { useEffect, useId, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ParseKeysWithoutVariables } from "i18next";
import {
  appVersionQueryOptions,
  demoStatusQueryOptions,
  useDemoSwitching,
} from "@/app/api";
import { errorMessageKey } from "@/app/errors";
import { notify } from "@/app/notifications";
import { setAmountsHidden, useAmountsHidden } from "@/app/privacy";
import { FormSkeleton } from "@/components/Skeleton";
import { PendingState } from "@/components/StateCards";
import { Switch } from "@/components/Switch";
import {
  connectionSettingsQueryOptions,
  useSaveConnectionSettings,
} from "./api";
import { AiSection } from "./AiSection";
import { AnchorSection } from "./AnchorSection";
import { BackupSection } from "./BackupSection";
import { ConnectionForm, connectionErrorField } from "./ConnectionForm";
import { DemoSection } from "./DemoSection";
import { ExchangeSection } from "./ExchangeSection";
import { McpAccessSection } from "./McpAccessSection";
import { RiskFreeRateForm } from "./RiskFreeRateForm";
import type { SettingsSectionKey } from "./search";
import { SplashSettings } from "./SplashSettings";
import { ThemeToggle } from "./ThemeToggle";

const settingsRoute = getRouteApi("/settings");

const languages = [
  { locale: "en", name: "English" },
  { locale: "id", name: "Bahasa Indonesia" },
] as const;

function SettingsSection({
  titleId,
  title,
  description,
  wide = false,
  children,
}: {
  titleId: string;
  title: ParseKeysWithoutVariables;
  description: ParseKeysWithoutVariables;
  wide?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby={titleId}
      className={
        wide
          ? "zenith-card settings-card settings-card-wide"
          : "zenith-card settings-card"
      }
    >
      <div className="flex flex-col gap-1">
        <h2
          id={titleId}
          tabIndex={-1}
          className="scroll-mt-6 text-base font-medium"
        >
          {t(title)}
        </h2>
        <p className="text-sm text-muted-foreground">{t(description)}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function HideAmountsSwitch() {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  return (
    <Switch
      checked={hidden}
      label={t("privacy.toggle")}
      hint={t("privacy.switchHint")}
      onChange={setAmountsHidden}
    />
  );
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const appVersion = useQuery(appVersionQueryOptions);
  const settings = useQuery(connectionSettingsQueryOptions);
  const demo = useQuery(demoStatusQueryOptions);
  const demoSwitching = useDemoSwitching();
  const connection = useSaveConnectionSettings({
    onSaved: (health) => {
      notify({
        tone: "success",
        title: t("settings.connection.saved"),
        description: t("settings.connection.result", {
          status: t(`dbStatus.${health.status}`),
        }),
      });
    },
    onFailed: (error) => {
      if (connectionErrorField(error) === null) {
        notify({
          tone: "error",
          title: t("settings.connection.saveFailed"),
          description: t(errorMessageKey(error)),
        });
      }
    },
  });
  const connectionTitleId = `${id}-connection`;
  const { section } = settingsRoute.useSearch();
  const router = useRouter();

  useEffect(() => {
    if (section === undefined) {
      return;
    }
    const sectionTitleIds: Record<SettingsSectionKey, string> = {
      ai: `${id}-ai`,
      mcp: `${id}-mcp`,
      exchange: `${id}-exchange`,
      demo: `${id}-demo`,
      anchor: `${id}-anchor`,
    };
    const heading = document.getElementById(sectionTitleIds[section]);
    const reveal = () => {
      heading?.scrollIntoView({ block: "start" });
      heading?.focus();
    };
    reveal();
    const unsubscribe = router.subscribe("onRendered", () => {
      unsubscribe();
      reveal();
    });
    return unsubscribe;
  }, [id, section, router]);

  return (
    <div className="settings-grid">
      <SettingsSection
        wide
        titleId={connectionTitleId}
        title="settings.sections.connection.title"
        description="settings.sections.connection.description"
      >
        <div className="flex flex-col gap-4">
          {settings.isError ? (
            <p
              role="alert"
              className="flex items-center gap-1 text-sm text-destructive"
            >
              <CircleAlert className="size-4 shrink-0" />
              {t("settings.connection.loadError")}{" "}
              {t(errorMessageKey(settings.error))}
            </p>
          ) : null}
          {settings.isPending || demo.isPending ? (
            <PendingState skeleton={<FormSkeleton fields={5} />} />
          ) : demo.data?.enabled === true ? (
            <p className="text-sm text-muted-foreground">
              {t("settings.demo.connectionUnavailable")}
            </p>
          ) : (
            <ConnectionForm
              settings={settings.data}
              pending={connection.isPending || demoSwitching}
              health={connection.data}
              error={connection.error}
              labelledBy={connectionTitleId}
              onSubmit={connection.save}
            />
          )}
        </div>
      </SettingsSection>
      <SettingsSection
        titleId={`${id}-demo`}
        title="settings.sections.demo.title"
        description="settings.sections.demo.description"
      >
        <DemoSection />
      </SettingsSection>
      <SettingsSection
        titleId={`${id}-appearance`}
        title="settings.sections.appearance.title"
        description="settings.sections.appearance.description"
      >
        <div className="flex flex-col gap-6 text-sm">
          <ThemeToggle />
          <SplashSettings />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-medium">
              {t("settings.language.legend")}
            </legend>
            {languages.map(({ locale: option, name }) => (
              <label
                key={option}
                lang={option}
                className="flex min-h-6 w-fit items-center gap-2"
              >
                <input
                  type="radio"
                  name="locale"
                  value={option}
                  checked={i18n.resolvedLanguage === option}
                  onChange={() => {
                    void i18n.changeLanguage(option);
                  }}
                  className="size-4 accent-primary"
                />
                {name}
              </label>
            ))}
          </fieldset>
        </div>
      </SettingsSection>
      <SettingsSection
        titleId={`${id}-analysis`}
        title="settings.sections.analysis.title"
        description="settings.sections.analysis.description"
      >
        <RiskFreeRateForm />
      </SettingsSection>
      <SettingsSection
        titleId={`${id}-privacy`}
        title="settings.sections.privacy.title"
        description="settings.sections.privacy.description"
      >
        <HideAmountsSwitch />
      </SettingsSection>
      <SettingsSection
        wide
        titleId={`${id}-ai`}
        title="settings.sections.ai.title"
        description="settings.sections.ai.description"
      >
        <AiSection />
      </SettingsSection>
      <SettingsSection
        wide
        titleId={`${id}-mcp`}
        title="settings.sections.mcp.title"
        description="settings.sections.mcp.description"
      >
        <McpAccessSection />
      </SettingsSection>
      <SettingsSection
        wide
        titleId={`${id}-exchange`}
        title="settings.sections.exchange.title"
        description="settings.sections.exchange.description"
      >
        <ExchangeSection />
      </SettingsSection>
      <SettingsSection
        wide
        titleId={`${id}-backup`}
        title="settings.sections.backup.title"
        description="settings.sections.backup.description"
      >
        {demo.isPending ? (
          <PendingState skeleton={<FormSkeleton fields={2} />} />
        ) : demo.data?.enabled === true ? (
          <p className="text-sm text-muted-foreground">
            {t("settings.demo.backupUnavailable")}
          </p>
        ) : (
          <BackupSection />
        )}
      </SettingsSection>
      <SettingsSection
        wide
        titleId={`${id}-anchor`}
        title="settings.sections.anchor.title"
        description="settings.sections.anchor.description"
      >
        <AnchorSection />
      </SettingsSection>
      <SettingsSection
        wide
        titleId={`${id}-about`}
        title="settings.about.title"
        description="settings.sections.about.description"
      >
        <dl className="flex gap-2 text-sm">
          <dt className="text-muted-foreground">
            {t("settings.about.version")}
          </dt>
          <dd>v{appVersion.data ?? "-"}</dd>
        </dl>
      </SettingsSection>
    </div>
  );
}
