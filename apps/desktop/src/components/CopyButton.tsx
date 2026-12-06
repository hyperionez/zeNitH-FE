import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

const feedbackDuration = 2000;

export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation();
  const timer = useRef<number | undefined>(undefined);
  const [outcome, setOutcome] = useState<"copied" | "failed" | null>(null);
  const [message, setMessage] = useState("");

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  function report(next: "copied" | "failed") {
    window.clearTimeout(timer.current);
    setOutcome(next);
    setMessage(
      t(next === "copied" ? "settings.mcp.copied" : "settings.mcp.copyFailed"),
    );
    timer.current = window.setTimeout(() => {
      setOutcome(null);
      setMessage("");
    }, feedbackDuration);
  }

  const Icon = outcome === "copied" ? Check : Copy;
  return (
    <span className="relative inline-flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        data-copied={outcome === "copied" ? "" : undefined}
        data-failed={outcome === "failed" ? "" : undefined}
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => {
              report("copied");
            },
            () => {
              report("failed");
            },
          );
        }}
        className="min-h-6 min-w-6"
      >
        <Icon aria-hidden="true" />
        {label}
      </Button>
      <span
        role="status"
        className={`text-sm transition-opacity motion-reduce:transition-none ${message === "" ? "opacity-0" : "opacity-100"} ${outcome === "failed" ? "text-destructive" : "text-muted-foreground"}`}
      >
        {message}
      </span>
    </span>
  );
}
