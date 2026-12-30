import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useSplash, type AppDestination } from "@/app/splash/SplashContext";
import { Button } from "@/components/ui/button";
import { CompoundingCalculator } from "./CompoundingCalculator";
import { HeroMedallion, type MedallionStyle } from "./HeroMedallion";
import { LandingBento } from "./LandingBento";
import { StudioDock } from "./StudioDock";
import "./landing.css";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

const sections = [
  { id: "pilar", label: "landing.nav.pillars" },
  { id: "kalkulator", label: "landing.nav.calculator" },
] as const;

const destinations = [
  { to: "/summary", label: "nav.summary" },
  { to: "/assets", label: "nav.assets" },
  { to: "/events", label: "nav.events" },
  { to: "/risk", label: "nav.risk" },
] as const;

const metrics = [
  { key: "appendOnly", value: "Append-Only" },
  { key: "encryption", value: "AES-256-GCM" },
  { key: "local", value: null },
] as const;

function subscribeToMotion(onChange: () => void) {
  if (typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const query = window.matchMedia(reducedMotionQuery);
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

function reducedMotionSnapshot() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia(reducedMotionQuery).matches
  );
}

export function LandingPage() {
  const { t } = useTranslation();
  const { launch } = useSplash();
  const medallion = useRef<HTMLButtonElement>(null);
  const [style, setStyle] = useState<MedallionStyle>("toon");
  const [pausedByUser, setPausedByUser] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    reducedMotionSnapshot,
  );
  const paused = pausedByUser || reducedMotion;
  const open = useCallback(
    (destination: AppDestination) => {
      launch(destination, medallion.current);
    },
    [launch],
  );

  return (
    <main className="landing" data-paused={paused ? "" : undefined}>
      <header className="landing-nav">
        <span className="brand-lockup text-xl">
          <span aria-hidden="true" className="brand-mark brand-mark--nav" />
          <span className="brand-wordmark">zeNitH</span>
        </span>
        <nav aria-label={t("landing.nav.label")} className="landing-links">
          {sections.map((section) => (
            <Button
              key={section.id}
              type="button"
              variant="ghost"
              className="landing-section-link"
              onClick={() => {
                const target = document.getElementById(section.id);
                if (target !== null && "scrollIntoView" in target) {
                  target.scrollIntoView({
                    behavior: reducedMotion ? "auto" : "smooth",
                  });
                }
              }}
            >
              {t(section.label)}
            </Button>
          ))}
          {destinations.map(({ to, label }) => (
            <Button
              key={to}
              type="button"
              variant="ghost"
              className="landing-route-link"
              onClick={() => {
                open(to);
              }}
            >
              {t(label)}
            </Button>
          ))}
        </nav>
        <Button
          type="button"
          onClick={() => {
            open("/summary");
          }}
        >
          {t("landing.enter")}
        </Button>
      </header>

      <section className="landing-hero" aria-labelledby="landing-headline">
        <div className="landing-medallion">
          <HeroMedallion
            ref={medallion}
            style={style}
            paused={paused}
            label={t("landing.enter")}
            onOpen={() => {
              open("/summary");
            }}
          />
          <p className="text-xs text-muted-foreground">
            {t("landing.hero.caption")}
          </p>
        </div>
        <div className="landing-copy">
          <p className="text-sm font-semibold text-link">
            {t("landing.hero.eyebrow")}
          </p>
          <h1 id="landing-headline" className="landing-headline">
            {t("landing.hero.headline")}
          </h1>
          <p className="max-w-[56ch] text-muted-foreground">
            {t("landing.hero.subcopy")}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              size="lg"
              onClick={() => {
                open("/summary");
              }}
            >
              {t("landing.hero.openSummary")}
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={() => {
                open("/risk");
              }}
            >
              {t("landing.hero.openRisk")}
            </Button>
          </div>
          <dl className="landing-metrics">
            {metrics.map((metric) => (
              <div key={metric.key}>
                <dt className="text-lg font-semibold">
                  {metric.value ?? t("landing.metrics.localValue")}
                </dt>
                <dd className="text-xs text-muted-foreground">
                  {t(`landing.metrics.${metric.key}`)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <LandingBento onOpen={open} />
      <CompoundingCalculator />
      <StudioDock
        style={style}
        onStyleChange={setStyle}
        paused={paused}
        motionLocked={reducedMotion}
        onTogglePause={() => {
          setPausedByUser((previous) => !previous);
        }}
      />
    </main>
  );
}
