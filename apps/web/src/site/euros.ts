import { useFormatter } from "next-intl";

const EUROS = { style: "currency", currency: "EUR", maximumFractionDigits: 0 } as const;

export function useEuros() {
  const format = useFormatter();
  return (n: number) => format.number(n, EUROS);
}
