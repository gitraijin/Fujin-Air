/** Amount of a BOLT11 invoice in sats, from its human-readable part; null if none. */
export function bolt11Sats(invoice: string): number | null {
  const m = invoice.toLowerCase().match(/^ln(?:bc|tbs|tb|bcrt)(\d+)([munp]?)1/);
  if (!m) return null;
  const n = Number(m[1]);
  const per: Record<string, number> = { '': 1e8, m: 1e5, u: 100, n: 0.1, p: 0.0001 };
  return Math.floor(n * per[m[2]]);
}
