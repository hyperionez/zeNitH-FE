import { useId, type ReactNode } from "react";

export function TableRegion({
  caption,
  children,
}: {
  caption: ReactNode;
  children: ReactNode;
}) {
  const captionId = useId();
  return (
    <div
      role="region"
      aria-labelledby={captionId}
      tabIndex={0}
      className="overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10"
    >
      <table className="w-full border-collapse text-sm [&_tbody_tr]:border-t [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2 [&_thead_th]:text-start [&_thead_th]:font-medium [&_thead_th]:whitespace-nowrap [&_thead_th]:text-muted-foreground">
        <caption
          id={captionId}
          className="px-3 pt-3 pb-1 text-start text-base font-medium"
        >
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}
