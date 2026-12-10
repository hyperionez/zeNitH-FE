import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export function SelectionBar({
  count,
  full,
  creating,
  onCreate,
  onClear,
}: {
  count: number;
  full: boolean;
  creating: boolean;
  onCreate: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  if (count === 0) {
    return null;
  }
  return (
    <div
      role="region"
      aria-label={t("reconcile.selection.label")}
      className="selection-bar"
    >
      <p className="font-medium tabular-nums">
        {t("reconcile.selection.count", { count })}
      </p>
      {full ? (
        <p className="text-muted-foreground">{t("reconcile.selection.max")}</p>
      ) : null}
      <div className="selection-actions">
        <Button type="button" disabled={creating} onClick={onCreate}>
          {creating ? (
            <progress
              aria-hidden="true"
              className="spinner-bar spinner-inline"
            />
          ) : null}
          {creating
            ? t("reconcile.selection.creating")
            : t("reconcile.findings.propose")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={creating}
          onClick={onClear}
        >
          {t("reconcile.selection.clear")}
        </Button>
      </div>
    </div>
  );
}
