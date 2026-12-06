import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";

const exits = ["demo", "tier", "mcp"] as const;

const sections = { demo: "demo", tier: "ai", mcp: "mcp" } as const;

export function PrivacyGuard({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const Heading = compact ? "h3" : "h2";
  const ExitHeading = compact ? "h4" : "h3";
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 text-sm"
    >
      <Heading
        id={`${id}-title`}
        className="flex items-center gap-2 text-base font-medium"
      >
        <ShieldCheck aria-hidden="true" className="size-5 text-primary" />
        {t("guard.title")}
      </Heading>
      <p>{t("guard.body")}</p>
      <p className="font-medium">{t("guard.choose")}</p>
      <div
        className={cn("grid gap-2", compact ? "grid-cols-1" : "sm:grid-cols-3")}
      >
        {exits.map((exit) => (
          <article
            key={exit}
            aria-labelledby={`${id}-${exit}`}
            className="flex flex-col gap-1 rounded-lg p-3 ring-1 ring-foreground/10"
          >
            <ExitHeading id={`${id}-${exit}`} className="font-medium">
              {t(`guard.${exit}.title`)}
            </ExitHeading>
            {compact ? null : (
              <p className="text-muted-foreground">{t(`guard.${exit}.body`)}</p>
            )}
            <Link
              to="/settings"
              search={{ section: sections[exit] }}
              className="text-link underline underline-offset-4"
            >
              {t(`guard.${exit}.link`)}
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
