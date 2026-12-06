import { CircleCheck, CircleX, Clock3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";

const identities = {
  pending: { icon: Clock3, className: "text-caution" },
  approved: { icon: CircleCheck, className: "text-gain" },
  rejected: { icon: CircleX, className: "text-muted-foreground" },
} as const;

export function StatusLabel({
  status,
  className,
}: {
  status: keyof typeof identities;
  className?: string;
}) {
  const { t } = useTranslation();
  const { icon: Icon, className: tone } = identities[status];
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap",
        className,
      )}
    >
      <Icon aria-hidden="true" className={cn("size-4 shrink-0", tone)} />
      {t(`proposals.status.${status}`)}
    </span>
  );
}
