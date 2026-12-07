export const WEEKDAY_OPEN_HOUR = 8;
export const WEEKEND_OPEN_HOUR = 10;
export const COURT_CLOSE_HOUR = 23; // last slot starts at 22:00 and ends at 23:00
export const COURT_HOURS_SUMMARY = 'Hafta içi 08:00 - 23:00 · Hafta sonu 10:00 - 23:00';

/**
 * Returns true when YYYY-MM-DD falls on Saturday (6) or Sunday (0).
 * Uses noon TSİ (+03:00) so the UTC weekday matches Istanbul local weekday.
 */
export function isWeekendDateStr(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const day = new Date(`${dateStr}T12:00:00+03:00`).getUTCDay();
  return day === 0 || day === 6;
}

export function getCourtOpenHourForDate(dateStr: string): number {
  return isWeekendDateStr(dateStr) ? WEEKEND_OPEN_HOUR : WEEKDAY_OPEN_HOUR;
}

export function getCourtHoursLabelForDate(dateStr: string): string {
  const openHour = getCourtOpenHourForDate(dateStr);
  return `${String(openHour).padStart(2, '0')}:00 - ${String(COURT_CLOSE_HOUR).padStart(2, '0')}:00`;
}
