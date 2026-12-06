import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { typeIdentity } from "./type-identity";
import { isEventType, type EventType } from "./event-types";

export function EventTypeIcon({
  type,
  className,
}: {
  type: EventType;
  className?: string;
}) {
  const { icon: Icon, group } = typeIdentity[type];
  return (
    <Icon
      data-group={group}
      className={cn("size-4 shrink-0 text-(--group-color)", className)}
    />
  );
}

export function EventTypeBadge({ type }: { type: string }) {
  const { t } = useTranslation();
  const known = isEventType(type);
  return (
    <span
      data-group={known ? typeIdentity[type].group : "other"}
      className="inline-flex items-center gap-1 rounded-md bg-(--group-color)/15 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-(--group-color)/40 ring-inset"
    >
      {known ? <EventTypeIcon type={type} className="size-3.5" /> : null}
      {known ? t(`events.types.${type}`) : type}
    </span>
  );
}
