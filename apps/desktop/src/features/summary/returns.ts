export function compoundReturns(returns: (string | null)[]) {
  let growth = 1;
  return returns.map((value) => {
    growth *= 1 + Number(value ?? "0");
    return growth - 1;
  });
}
