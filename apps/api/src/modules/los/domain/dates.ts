/** Date helpers on 'YYYY-MM-DD' strings in UTC, so results never depend on the server timezone. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: string): { y: number; m: number; d: number } {
  const match = ISO_DATE.exec(value);
  if (!match) throw new RangeError(`Invalid ISO date: ${value}`);
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    throw new RangeError(`Invalid calendar date: ${value}`);
  }
  return { y, m, d };
}

export function isValidIsoDate(value: string): boolean {
  try {
    parseIsoDate(value);
    return true;
  } catch {
    return false;
  }
}

export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Completed years between dateOfBirth and asOf. */
export function ageOn(dateOfBirth: string, asOf: string): number {
  const dob = parseIsoDate(dateOfBirth);
  const ref = parseIsoDate(asOf);
  let age = ref.y - dob.y;
  if (ref.m < dob.m || (ref.m === dob.m && ref.d < dob.d)) age -= 1;
  return age;
}

/** Adds calendar months, clamping to the last day of the target month (Jan 31 + 1 = Feb 28/29). */
export function addMonths(date: string, months: number): string {
  const { y, m, d } = parseIsoDate(date);
  const targetMonthIndex = m - 1 + months;
  const lastDay = new Date(Date.UTC(y, targetMonthIndex + 1, 0)).getUTCDate();
  const result = new Date(Date.UTC(y, targetMonthIndex, Math.min(d, lastDay)));
  return result.toISOString().slice(0, 10);
}
