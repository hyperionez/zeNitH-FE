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
  const [marked, setMarked] = useState(false);
  if (previous !== value) {
    setPrevious(value);
    setChanges(changes + 1);
    setMarked(!quiet);
  }
  return (
    <span
      key={changes}
      className={marked ? "value-changed" : undefined}
      ref={(node) => {
        const clear = () => {
          setMarked(false);
        };
        node?.addEventListener("animationend", clear);
        return () => {
          node?.removeEventListener("animationend", clear);
        };
      }}
    >
      {children}
    </span>
  );
}
