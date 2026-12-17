/**
 * Money is handled in integer paise inside calculations to avoid floating
 * point drift, and converted to rupees (2 decimal places) at the edges.
 */
export function toPaise(rupees: number | string): number {
  const value = typeof rupees === 'string' ? Number(rupees) : rupees;
  if (!Number.isFinite(value)) throw new RangeError(`Not a finite amount: ${rupees}`);
  return Math.round(value * 100);
}

export function toRupees(paise: number): number {
  return Math.round(paise) / 100;
}
