import { useQuery } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { appVersionQueryOptions } from "@/app/api";
import { errorMessageKey } from "@/app/errors";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  connectionSettingsQueryOptions,
  useSaveConnectionSettings,
} from "./api";
import { ConnectionForm } from "./ConnectionForm";
import { ThemeToggle } from "./ThemeToggle";

const languages = [
  { locale: "en", name: "English" },
  { locale: "id", name: "Bahasa Indonesia" },
] as const;

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const appVersion = useQuery(appVersionQueryOptions);
  const settings = useQuery(connectionSettingsQueryOptions);
  const connection = useSaveConnectionSettings();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <ThemeToggle />
      </div>
      {settings.isError ? (
        <p role="alert" className="flex items-center gap-1 text-destructive">
          <CircleAlert className="size-4 shrink-0" />
          {t("settings.connection.loadError")}{" "}
          {t(errorMessageKey(settings.error))}
        </p>
      ) : null}
      <ConnectionForm
        settings={settings.data}
        pending={connection.isPending}
        health={connection.data}
        error={connection.error}
        onSubmit={connection.save}
      />
      <Card>
        <CardContent>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-base font-medium">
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
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("settings.about.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="flex gap-2">
            <dt className="text-muted-foreground">
              {t("settings.about.version")}
            </dt>
            <dd>v{appVersion.data ?? "-"}</dd>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
