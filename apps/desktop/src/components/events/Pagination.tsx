import { useId } from "react";
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { pageSizes, type PageSize } from "./page-sizes";

export function Pagination({
  page,
  size,
  total,
  countLabel,
  sizeLocked = false,
  onChange,
}: {
  page: number;
  size: PageSize;
  total: number;
  countLabel?: string;
  sizeLocked?: boolean;
  onChange: (next: { page: number; size: PageSize }) => void;
}) {
  const { t } = useTranslation();
  const sizeId = useId();
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(page, pages);
  const buttons = [
    {
      label: "pagination.first",
      icon: ChevronFirst,
      to: 1,
      disabled: current <= 1,
    },
    {
      label: "pagination.previous",
      icon: ChevronLeft,
      to: current - 1,
      disabled: current <= 1,
    },
    {
      label: "pagination.next",
      icon: ChevronRight,
      to: current + 1,
      disabled: current >= pages,
    },
    {
      label: "pagination.last",
      icon: ChevronLast,
      to: pages,
      disabled: current >= pages,
    },
  ] as const;

  return (
    <nav
      aria-label={t("pagination.label")}
      className="flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      <p>{countLabel ?? t("events.count", { count: total })}</p>
      <div className="flex flex-wrap items-center gap-3">
        {sizeLocked ? null : (
          <label htmlFor={sizeId} className="flex items-center gap-2">
            {t("pagination.size")}
            <select
              id={sizeId}
              value={size}
              onChange={(event) => {
                onChange({
                  page: 1,
                  size: Number(event.target.value) as PageSize,
                });
              }}
              className="h-8 rounded-lg border border-input bg-transparent px-2"
            >
              {pageSizes.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>{t("pagination.pageOf", { current, total: pages })}</p>
        <div className="flex items-center gap-1">
          {buttons.map(({ label, icon: Icon, to, disabled }) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              size="icon"
              aria-label={t(label)}
              disabled={disabled}
              onClick={() => {
                onChange({ page: to, size });
              }}
            >
              <Icon />
            </Button>
          ))}
        </div>
      </div>
    </nav>
  );
}
