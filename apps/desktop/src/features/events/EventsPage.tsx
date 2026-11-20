import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useTranslation } from "react-i18next";

export function EventsPage() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("page.events.title")}</CardTitle>
        <CardDescription>{t("page.events.placeholder")}</CardDescription>
      </CardHeader>
    </Card>
  );
}
