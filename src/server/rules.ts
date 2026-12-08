import type { ClosureReasonType, PlayType, SlotEligibility } from '../shared/types.ts';
import {
  FREE_CANCEL_HOURS,
  LATE_BOOKING_FREE_CANCEL_HOURS,
  NO_SHOW_CANCEL_CUTOFF_MINUTES,
} from '../shared/cancelPolicy.ts';
import {
  COURT_CLOSE_HOUR,
  getCourtHoursLabelForDate,
  getCourtOpenHourForDate,
  isWeekendDateStr,
  WEEKDAY_OPEN_HOUR,
  WEEKEND_OPEN_HOUR,
} from '../shared/courtHours.ts';

export {
  COURT_CLOSE_HOUR,
  FREE_CANCEL_HOURS,
  getCourtHoursLabelForDate,
  getCourtOpenHourForDate,
  isWeekendDateStr,
  LATE_BOOKING_FREE_CANCEL_HOURS,
  NO_SHOW_CANCEL_CUTOFF_MINUTES,
  WEEKDAY_OPEN_HOUR,
  WEEKEND_OPEN_HOUR,
};
export const COURT_OPEN_HOUR = WEEKDAY_OPEN_HOUR;
export const PRIME_HOURS = new Set([18, 19, 20]);
export const PRIME_OVERRIDE_HOUR = 15;
export const MAX_BOOKING_DAYS_AHEAD = 6;
export const LATE_CANCEL_WARNING_LIMIT = 2;
export const LATE_CANCEL_BAN_DAYS = 7;
export const NO_SHOW_WARNING_LIMIT = 1;
export const NO_SHOW_BAN_DAYS = 10;
export const VIOLATION_BAN_DAYS = 30;

export interface IstanbulClock {
  nowMs: number;
  dateStr: string;
  hour: number;
  minute: number;
  label: string;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Turkey (Europe/Istanbul) observes permanent UTC+3 year-round.
 */
export function getIstanbulClock(referenceMs: number = Date.now()): IstanbulClock {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(referenceMs));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  return {
    nowMs: referenceMs,
    dateStr,
    hour,
    minute,
    label: `${map.day}.${map.month}.${map.year} · ${pad2(hour)}:${pad2(minute)} (TSİ)`,
  };
}

export function getSlotBoundsMs(dateStr: string, hour: number): { startMs: number; endMs: number } {
  const startMs = Date.parse(`${dateStr}T${pad2(hour)}:00:00+03:00`);
  const endMs = startMs + 60 * 60 * 1000;
  return { startMs, endMs };
}

/**
 * Returns the epoch ms for the 1st of the current calendar month at 00:00 TSİ.
 */
export function getIstanbulMonthStartMs(referenceMs: number = Date.now()): number {
  const clock = getIstanbulClock(referenceMs);
  const yearMonth = clock.dateStr.slice(0, 7);
  return Date.parse(`${yearMonth}-01T00:00:00+03:00`);
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const baseMs = Date.parse(`${dateStr}T12:00:00+03:00`);
  const shifted = getIstanbulClock(baseMs + deltaDays * 24 * 60 * 60 * 1000);
  return shifted.dateStr;
}

export function isValidDateStr(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = Date.parse(`${dateStr}T12:00:00+03:00`);
  return !Number.isNaN(parsed);
}

export function isPrimeHour(hour: number): boolean {
  return PRIME_HOURS.has(hour);
}

export interface ApartmentRuleContext {
  apartmentNo: string;
  banUntilMs: number | null;
  banReason: string | null;
  hasActiveUnfinishedBooking: boolean;
  hasSameDayBooking: boolean;
  hasAdjacentDayPrimeBooking: boolean;
}

export function formatClosurePrefix(reasonType: ClosureReasonType): string {
  if (reasonType === 'maintenance') return 'Bakım nedeniyle kapalı';
  if (reasonType === 'event') return 'Etkinlik nedeniyle kapalı';
  return 'Yönetim tarafından kapalı';
}

export function evaluateSlotEligibility(params: {
  clock: IstanbulClock;
  targetDateStr: string;
  hour: number;
  slotReserved: boolean;
  closure?: { reasonType: ClosureReasonType; reasonText: string } | null;
  apt: ApartmentRuleContext;
  playType?: PlayType;
}): SlotEligibility {
  const { clock, targetDateStr, hour, slotReserved, closure, apt, playType } = params;
  const primeTime = isPrimeHour(hour);
  const soloTrainingAllowed = !primeTime;
  const { endMs } = getSlotBoundsMs(targetDateStr, hour);

  // Past or nearly finished current slot (< 5 mins left)
  if (endMs <= clock.nowMs + 5 * 60 * 1000) {
    return {
      bookable: false,
      reason: 'Bu saat dilimi sona ermiştir.',
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  // Booking horizon check (today .. today + 6 days)
  const maxDateStr = shiftDateStr(clock.dateStr, MAX_BOOKING_DAYS_AHEAD);
  if (targetDateStr < clock.dateStr || targetDateStr > maxDateStr) {
    return {
      bookable: false,
      reason: `Rezervasyonlar en fazla ${MAX_BOOKING_DAYS_AHEAD + 1} günlük takvim için açılır.`,
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  if (closure) {
    return {
      bookable: false,
      reason: `${formatClosurePrefix(closure.reasonType)}: ${closure.reasonText}`,
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  if (slotReserved) {
    return {
      bookable: false,
      reason: 'Bu saat dilimi başka bir daire tarafından rezerve edilmiştir.',
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  if (apt.banUntilMs && apt.banUntilMs > clock.nowMs) {
    const untilClock = getIstanbulClock(apt.banUntilMs);
    return {
      bookable: false,
      reason: `${apt.banReason || 'Rezervasyon kısıtlaması'} nedeniyle ${untilClock.label} tarihine kadar rezervasyon yapılamaz.`,
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  if (apt.hasActiveUnfinishedBooking) {
    return {
      bookable: false,
      reason: 'Mevcut rezervasyon saatiniz tamamlanmadan yeni rezervasyon oluşturulamaz.',
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  if (apt.hasSameDayBooking) {
    return {
      bookable: false,
      reason: 'Aynı gün içinde birden fazla rezervasyon yapılamaz.',
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  if (playType === 'solo_training' && primeTime) {
    return {
      bookable: false,
      reason: '18:00 - 21:00 yoğun saat aralığında bireysel antrenman rezervasyonu yapılamaz.',
      primeTime,
      primeOverrideUsed: false,
      soloTrainingAllowed,
    };
  }

  let primeOverrideUsed = false;
  if (primeTime && apt.hasAdjacentDayPrimeBooking) {
    const isTodayAfterCutoff = targetDateStr === clock.dateStr && clock.hour >= PRIME_OVERRIDE_HOUR;
    if (isTodayAfterCutoff) {
      primeOverrideUsed = true;
    } else {
      return {
        bookable: false,
        reason: `18:00 - 21:00 aralığında üst üste 2 gün rezervasyon yapılamaz. Boş ise bugün saat ${pad2(PRIME_OVERRIDE_HOUR)}:00 sonrasında yeniden rezerve edilebilir.`,
        primeTime,
        primeOverrideUsed: false,
        soloTrainingAllowed,
      };
    }
  }

  return {
    bookable: true,
    reason: null,
    primeTime,
    primeOverrideUsed,
    soloTrainingAllowed,
  };
}
