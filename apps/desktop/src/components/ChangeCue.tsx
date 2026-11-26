import { useState, type ReactNode } from "react";

export function ChangeCue({
  value,
  quiet = false,
  children,
}: {
  value: string | null;
  quiet?: boolean;
  children: ReactNode;
}) {
  const [previous, setPrevious] = useState(value);
  const [changes, setChanges] = useState(0);
  if (previous !== value) {
    setPrevious(value);
    setChanges(changes + 1);
  }
  return (
    <span
      key={changes}
      className={changes > 0 && !quiet ? "value-changed" : undefined}
    >
      {children}
    </span>
  );
}
