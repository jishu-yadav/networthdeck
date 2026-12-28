/**
 * Calendar-date utilities anchored to local/IST YYYY-MM-DD strings
 * so historical valuation dates never shift across UTC boundaries.
 */

export function formatLocalDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseDateString(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const d = parseDateString(dateStr);
  return formatLocalDate(d) === dateStr;
}

export function daysBetween(olderDate: string, newerDate: string): number {
  const a = parseDateString(olderDate);
  const b = parseDateString(newerDate);
  const ms = b.getTime() - a.getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

export function monthEndDate(year: number, monthIndex0: number): string {
  const d = new Date(year, monthIndex0 + 1, 0);
  return formatLocalDate(d);
}

export function addMonthsToDate(dateStr: string, months: number): string {
  const d = parseDateString(dateStr);
  const next = new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), 28));
  return formatLocalDate(next);
}

/**
 * Generates an ascending list of monthly checkpoint dates ending at `asOfDate`
 * (using month-end dates for past months and `asOfDate` for the final point).
 */
export function generateMonthlyCheckpoints(months: number, asOfDate: string = formatLocalDate()): string[] {
  const end = parseDateString(asOfDate);
  const dates: string[] = [];
  for (let i = months - 1; i >= 1; i--) {
    const dt = new Date(end.getFullYear(), end.getMonth() - i + 1, 0);
    dates.push(formatLocalDate(dt));
  }
  dates.push(asOfDate);
  return Array.from(new Set(dates)).sort();
}

export function formatReadableDate(dateStr: string, intlLocale: string = "en-IN"): string {
  const d = parseDateString(dateStr);
  return d.toLocaleDateString(intlLocale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatShortMonth(dateStr: string, intlLocale: string = "en-IN"): string {
  const d = parseDateString(dateStr);
  return d.toLocaleDateString(intlLocale, {
    month: "short",
    year: "2-digit",
  });
}
