import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { appVersionQueryOptions } from "@/app/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "./ThemeToggle";

const languages = [
  { locale: "en", name: "English" },
  { locale: "id", name: "Bahasa Indonesia" },
] as const;

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const appVersion = useQuery(appVersionQueryOptions);

  return (
    <div className="flex flex-col gap-4">
      <div className="absolute top-6 right-6">
        <ThemeToggle />
      </div>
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
