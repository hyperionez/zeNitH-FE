const pageOrder = [
  "summary",
  "assets",
  "events",
  "risk",
  "assistant",
  "proposals",
  "reconcile",
  "news",
  "verify",
  "settings",
];

function position(pathname: string) {
  const [, page = "", detail] = pathname.split("/");
  return pageOrder.indexOf(page) * 2 + (detail ? 1 : 0);
}

export function routeTransitionTypes(from: string | undefined, to: string) {
  if (from === undefined || from === to) {
    return false;
  }
  if (to === "/landing") {
    return ["landing"];
  }
  if (from === "/landing") {
    return ["fade"];
  }
  if (position(to) === position(from)) {
    return false;
  }
  return [position(to) > position(from) ? "forward" : "backward"];
}
