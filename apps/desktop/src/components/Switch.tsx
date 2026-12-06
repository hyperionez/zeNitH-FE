import { useId } from "react";

export function Switch({
  checked,
  label,
  hint,
  disabled = false,
  onChange,
}: {
  checked: boolean;
  label: string;
  hint: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  const hintId = useId();
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hintId}
        disabled={disabled}
        onClick={() => {
          onChange(!checked);
        }}
        className="group flex w-fit items-center gap-3 rounded-md font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
      >
        <span
          aria-hidden="true"
          className="flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-input bg-muted p-0.5 group-aria-checked:border-primary group-aria-checked:bg-primary forced-colors:border-[CanvasText]"
        >
          <span className="size-4 rounded-full bg-muted-foreground group-aria-checked:translate-x-5 group-aria-checked:bg-primary-foreground motion-safe:transition-transform forced-colors:bg-[CanvasText]" />
        </span>
        {label}
      </button>
      <p id={hintId} className="text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}
