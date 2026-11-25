import { useId, type ReactNode } from "react";
import { cn } from "cn";

export function TableRegion({
  caption,
  className,
  children,
}: {
  caption: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const captionId = useId();
  return (
    <div
      role="region"
      aria-labelledby={captionId}
      tabIndex={0}
      className={cn(
        "overflow-x-auto rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2",
        className,
      )}
    >
      <table className="w-full border-collapse text-sm [&_tbody_tr]:border-t [&_td]:px-3 [&_td:first-child]:ps-0 [&_td:last-child]:pe-0 [&_th:first-child]:ps-0 [&_th:last-child]:pe-0 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2 [&_thead_th]:text-start [&_thead_th]:font-medium [&_thead_th]:whitespace-nowrap [&_thead_th]:text-muted-foreground">
        <caption
          id={captionId}
          className="pb-2 text-start text-base font-medium"
        >
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}
