import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { errorKind, errorMessageKey, isNotConfigured } from "@/app/errors";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const settingsLinkDelay = 30_000;

function NotConnectedStatus() {
  const { t } = useTranslation();
  const [linkShown, setLinkShown] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLinkShown(true);
    }, settingsLinkDelay);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div className="flex flex-col items-start gap-1 text-sm">
      <p role="status">{t("state.notConnected")}</p>
      {linkShown ? (
        <Link to="/settings" className="text-link underline underline-offset-4">
          {t("state.openConnectionSettings")}
        </Link>
      ) : null}
    </div>
  );
}

export function PendingState({
  skeleton,
  notConnected = false,
}: {
  skeleton: ReactNode;
  notConnected?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      {notConnected ? (
        <NotConnectedStatus />
      ) : (
        <p role="status" className="sr-only">
          {t("state.loading")}
        </p>
      )}
      <div aria-busy="true">{skeleton}</div>
    </div>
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
  failureReason,
  failureCount = 0,
  skeleton,
  children,
}: {
  data: T | undefined;
  isPending: boolean;
  error: unknown;
  failureReason?: unknown;
  failureCount?: number;
  skeleton: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const reconnecting =
    !error &&
    errorKind(failureReason) === "db_unavailable" &&
    (data === undefined || failureCount >= 2);
  if (error && !isNotConfigured(error)) {
    return <ErrorCard error={error} />;
  }
  if (isPending || reconnecting) {
    return <PendingState skeleton={skeleton} notConnected={reconnecting} />;
  }
  if (data === undefined) {
    return <SetupCard variant="notConfigured" />;
  }
  return children(data);
}
