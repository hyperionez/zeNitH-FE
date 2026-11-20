import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useTranslation } from "react-i18next";

export function RiskPage() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("page.risk.title")}</CardTitle>
        <CardDescription>{t("page.risk.placeholder")}</CardDescription>
      </CardHeader>
    </Card>
  );
}
