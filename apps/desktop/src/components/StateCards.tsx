import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { errorMessageKey, isNotConfigured } from "@/app/errors";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function LoadingState() {
  const { t } = useTranslation();
  return (
    <p role="status" className="text-muted-foreground">
      {t("state.loading")}
    </p>
  );
}

export function ErrorCard({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return (
    <Card role="alert">
      <CardHeader>
        <CardTitle>{t("state.error")}</CardTitle>
        <CardDescription>{t(errorMessageKey(error))}</CardDescription>
      </CardHeader>
    </Card>
  );
}

export function NotFoundCard() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("errors.notFound.title")}</CardTitle>
        <CardDescription>
          <Link
            to="/summary"
            className="text-link underline underline-offset-4"
          >
            {t("errors.notFound.back")}
          </Link>
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export function SetupCard({ variant }: { variant: "notConfigured" | "empty" }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t(`state.${variant}.title`)}</CardTitle>
        <CardDescription className="flex flex-col items-start gap-2">
          <span>{t(`state.${variant}.body`)}</span>
          <Link
            to="/settings"
            className="text-link underline underline-offset-4"
          >
            {t("state.openSettings")}
          </Link>
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export function QueryState<T>({
  data,
  isPending,
  error,
  children,
}: {
  data: T | undefined;
  isPending: boolean;
  error: unknown;
  children: (data: T) => ReactNode;
}) {
  if (error && !isNotConfigured(error)) {
    return <ErrorCard error={error} />;
  }
  if (isPending) {
    return <LoadingState />;
  }
  if (data === undefined) {
    return <SetupCard variant="notConfigured" />;
  }
  return children(data);
}
