import { useId, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ParseKeysWithoutVariables } from "i18next";
import { toggleAmountsHidden, useAmountsHidden } from "@/app/privacy";
import type { AppDestination } from "@/app/splash/SplashContext";
import { Button } from "@/components/ui/button";
import { useSpotlight } from "@/components/useSpotlight";

const riskBars = [28, 44, 36, 62, 48, 74, 58];

function PillarCard({
  title,
  body,
  action,
  onAction,
  children,
}: {
  title: ParseKeysWithoutVariables;
  body: ParseKeysWithoutVariables;
  action: ParseKeysWithoutVariables;
  onAction: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const spotlight = useSpotlight();
  return (
    <article
      aria-labelledby={titleId}
      onPointerMove={spotlight}
      className="zenith-card zenith-card--spotlight landing-card"
    >
      <h3 id={titleId} className="text-base font-semibold">
        {t(title)}
      </h3>
      <p className="text-sm text-muted-foreground">{t(body)}</p>
      {children}
      <footer className="mt-auto">
        <Button type="button" variant="outline" onClick={onAction}>
          {t(action)}
          <ArrowRight />
        </Button>
      </footer>
    </article>
  );
}

function PrivacySample() {
  const { t } = useTranslation();
  const hidden = useAmountsHidden();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="tabular-nums">
        {t("landing.pillars.privacy.sample")}{" "}
        <strong>{hidden ? "••••" : "1,234.56"}</strong>
      </span>
      <Button
        type="button"
        variant="ghost"
        aria-pressed={hidden}
        onClick={() => {
          toggleAmountsHidden();
        }}
      >
        {t("privacy.toggle")}
      </Button>
    </div>
  );
}

export function LandingBento({
  onOpen,
}: {
  onOpen: (destination: AppDestination) => void;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section id="pilar" aria-labelledby={headingId} className="landing-section">
      <h2 id={headingId} className="text-2xl font-semibold">
        {t("landing.pillars.title")}
      </h2>
      <div className="masonry-grid landing-bento">
        <PillarCard
          title="landing.pillars.ledger.title"
          body="landing.pillars.ledger.body"
          action="landing.pillars.ledger.action"
          onAction={() => {
            onOpen("/verify");
          }}
        >
          <div aria-hidden="true" className="landing-chain">
            {[1, 2, 3, 4, 5].map((block) => (
              <span key={block}>#{block}</span>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("landing.illustration")}
          </p>
        </PillarCard>
        <PillarCard
          title="landing.pillars.risk.title"
          body="landing.pillars.risk.body"
          action="landing.pillars.risk.action"
          onAction={() => {
            onOpen("/risk");
          }}
        >
          <div aria-hidden="true" className="landing-bars">
            {riskBars.map((height) => (
              <span key={height} style={{ blockSize: `${String(height)}%` }} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("landing.illustration")}
          </p>
        </PillarCard>
        <PillarCard
          title="landing.pillars.assistant.title"
          body="landing.pillars.assistant.body"
          action="landing.pillars.assistant.action"
          onAction={() => {
            onOpen("/proposals");
          }}
        >
          <ol className="list-inside list-decimal text-sm text-link">
            <li>{t("landing.pillars.assistant.stepImport")}</li>
            <li>{t("landing.pillars.assistant.stepReview")}</li>
            <li>{t("landing.pillars.assistant.stepApprove")}</li>
          </ol>
        </PillarCard>
        <PillarCard
          title="landing.pillars.privacy.title"
          body="landing.pillars.privacy.body"
          action="landing.pillars.privacy.action"
          onAction={() => {
            onOpen("/settings");
          }}
        >
          <PrivacySample />
        </PillarCard>
      </div>
    </section>
  );
}
