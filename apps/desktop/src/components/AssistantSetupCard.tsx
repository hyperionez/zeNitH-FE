import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function AssistantSetupCard() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("assistantSetup.title")}</CardTitle>
        <CardDescription className="flex flex-col items-start gap-2">
          <span>{t("assistantSetup.body")}</span>
          <Link
            to="/settings"
            search={{ section: "ai" }}
            className="text-link underline underline-offset-4"
          >
            {t("assistantSetup.link")}
          </Link>
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
