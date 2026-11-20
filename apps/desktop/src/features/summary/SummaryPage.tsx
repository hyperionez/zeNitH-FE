import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useTranslation } from "react-i18next";

export function SummaryPage() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("page.summary.title")}</CardTitle>
        <CardDescription>{t("page.summary.placeholder")}</CardDescription>
      </CardHeader>
    </Card>
  );
}
