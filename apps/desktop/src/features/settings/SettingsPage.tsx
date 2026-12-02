import { useId, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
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
import {
  connectionSettingsQueryOptions,
  useSaveConnectionSettings,
} from "./api";
import { BackupSection } from "./BackupSection";
import { ConnectionForm, connectionErrorField } from "./ConnectionForm";
import { DemoSection } from "./DemoSection";
import { RiskFreeRateForm } from "./RiskFreeRateForm";
import { ThemeToggle } from "./ThemeToggle";

const languages = [
  { locale: "en", name: "English" },
  { locale: "id", name: "Bahasa Indonesia" },
] as const;

function SettingsSection({
  titleId,
  title,
  description,
  children,
}: {
  titleId: string;
  title: ParseKeysWithoutVariables;
  description: ParseKeysWithoutVariables;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby={titleId}
      className="grid gap-4 py-8 first:pt-0 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-10"
    >
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className="text-base font-medium">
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
  const hintId = useId();
  const hidden = useAmountsHidden();
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <button
        type="button"
        role="switch"
        aria-checked={hidden}
        aria-describedby={hintId}
        onClick={() => {
          setAmountsHidden(!hidden);
        }}
        className="group flex w-fit items-center gap-3 rounded-md font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <span
          aria-hidden="true"
          className="flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-input bg-muted p-0.5 group-aria-checked:border-primary group-aria-checked:bg-primary forced-colors:border-[CanvasText]"
        >
          <span className="size-4 rounded-full bg-muted-foreground group-aria-checked:translate-x-5 group-aria-checked:bg-primary-foreground motion-safe:transition-transform forced-colors:bg-[CanvasText]" />
        </span>
        {t("privacy.toggle")}
      </button>
      <p id={hintId} className="text-muted-foreground">
        {t("privacy.switchHint")}
      </p>
    </div>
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

  return (
    <div className="flex flex-col divide-y">
      <SettingsSection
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
        titleId={`${id}-privacy`}
        title="settings.sections.privacy.title"
        description="settings.sections.privacy.description"
      >
        <HideAmountsSwitch />
      </SettingsSection>
      <SettingsSection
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
