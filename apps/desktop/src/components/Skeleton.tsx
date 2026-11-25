import { cn } from "cn";

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block h-4 rounded-md bg-muted motion-safe:animate-pulse",
        className,
      )}
    />
  );
}

export function KpiSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid divide-y border-y sm:grid-cols-3 sm:divide-x sm:divide-y-0"
    >
      {[0, 1, 2].map((tile) => (
        <div key={tile} className="flex flex-col gap-2 px-4 py-4">
          <Skeleton className="w-20" />
          <Skeleton className="h-8 w-36" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({
  rows = 5,
  columns,
}: {
  rows?: number;
  columns: number;
}) {
  return (
    <div aria-hidden="true" className="flex flex-col">
      <Skeleton className="mb-3 h-5 w-32" />
      {Array.from({ length: rows + 1 }, (_, row) => (
        <div
          key={row}
          className="grid gap-4 border-t py-3"
          style={{ gridTemplateColumns: `repeat(${String(columns)}, 1fr)` }}
        >
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton key={column} className={row === 0 ? "h-3 w-2/3" : ""} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      {Array.from({ length: fields }, (_, field) => (
        <div key={field} className="flex flex-col gap-2">
          <Skeleton className="w-24" />
          <Skeleton className="h-9 w-full max-w-md" />
        </div>
      ))}
    </div>
  );
}
