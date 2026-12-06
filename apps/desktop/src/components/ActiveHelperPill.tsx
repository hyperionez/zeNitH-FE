export function ActiveHelperPill({ label }: { label: string }) {
  return (
    <p data-active-helper="" className="active-helper-pill">
      <span aria-hidden="true" className="active-helper-dot" />
      {label}
    </p>
  );
}
