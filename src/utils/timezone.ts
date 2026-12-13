/**
 * Strict Asia/Kolkata (IST) Date & Midnight Rollover Utilities
 * Never rely on UTC date slices (toISOString().slice(0,10)), which cause wrong-day rollovers in India.
 */

export const IST_TIMEZONE = 'Asia/Kolkata' as const;

/**
 * Returns YYYY-MM-DD in Asia/Kolkata timezone for any given Date or timestamp.
 */
export function getISTDateString(input: Date | number | string = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  // en-CA formats reliably as YYYY-MM-DD
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Returns readable IST date-time string, e.g. "02 Dec 2026, 09:45 PM"
 */
export function formatISTDateTime(input: Date | number | string = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Formats YYYY-MM-DD string into readable Indian date e.g. "02 Dec 2026"
 */
export function formatISTDateLabel(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  // Construct noon IST to avoid any local DST or offset shift
  const safeDate = new Date(Date.UTC(y, m - 1, d, 6, 30, 0));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(safeDate);
}

/**
 * Computes milliseconds until next midnight (00:00:00.500) in Asia/Kolkata.
 * Used to schedule live midnight rollover even while the app stays open.
 */
export function getMsUntilNextISTMidnight(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? '0');

  const elapsedSecondsToday = hour * 3600 + minute * 60 + second;
  const remainingSeconds = 86400 - elapsedSecondsToday;
  return Math.max(1000, remainingSeconds * 1000 + 500);
}

/**
 * Checks whether the active dashboard date should roll over to today's IST date.
 * Rollover ONLY changes the dashboard filter date if the user was viewing the previous active "today"
 * (never overrides manual historical date inspection, and NEVER deletes or mutates records).
 */
export function resolveRolloverDate(
  lastKnownTodayIST: string,
  currentSelectedDate: string,
  now: Date = new Date()
): { todayIST: string; nextSelectedDate: string; rolledOver: boolean } {
  const todayIST = getISTDateString(now);
  if (todayIST !== lastKnownTodayIST) {
    // If the user was viewing the previous "today", automatically shift to the new IST date
    const nextSelectedDate =
      currentSelectedDate === lastKnownTodayIST ? todayIST : currentSelectedDate;
    return { todayIST, nextSelectedDate, rolledOver: true };
  }
  return { todayIST, nextSelectedDate: currentSelectedDate, rolledOver: false };
}

/**
 * Format Indian Rupee currency cleanly with ₹ symbol and Indian number grouping.
 */
export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  return `${safe < 0 ? '-' : ''}₹${formatted}`;
}
