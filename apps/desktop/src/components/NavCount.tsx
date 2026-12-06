export function NavCount({ count }: { count: number | undefined }) {
  if (count === undefined || count <= 0) {
    return null;
  }
  return (
    <span aria-hidden="true" className="nav-count">
      {count > 9 ? "9+" : count}
    </span>
  );
}
