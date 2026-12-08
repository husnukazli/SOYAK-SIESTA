export const FREE_CANCEL_HOURS = 3;
export const LATE_BOOKING_FREE_CANCEL_HOURS = 1;
export const NO_SHOW_CANCEL_CUTOFF_MINUTES = 30;
export const LAST_MINUTE_BOOKING_GRACE_MINUTES = 10;

export interface CancelPolicyStatus {
  isAlreadyStarted: boolean;
  bookedInsideGraceWindow: boolean;
  cutoffHours: number;
  noShowCutoffMinutes: number;
  penaltyFreeDeadlineMs: number;
  noShowDeadlineMs: number;
  msUntilPenaltyFreeDeadline: number;
  msUntilNoShowDeadline: number;
  isLate: boolean;
  isLastMinuteNoShow: boolean;
}

export function getCancelPolicyStatus(
  startMs: number,
  createdAtMs: number | null | undefined,
  nowMs: number
): CancelPolicyStatus {
  const isAlreadyStarted = nowMs >= startMs;
  const bookedInsideGraceWindow =
    typeof createdAtMs === 'number' &&
    Number.isFinite(createdAtMs) &&
    startMs - createdAtMs < FREE_CANCEL_HOURS * 3600_000;

  const cutoffHours = bookedInsideGraceWindow
    ? LATE_BOOKING_FREE_CANCEL_HOURS
    : FREE_CANCEL_HOURS;

  const noShowCutoffMs = NO_SHOW_CANCEL_CUTOFF_MINUTES * 60_000;
  const noShowDeadlineMs = startMs - noShowCutoffMs;

  let penaltyFreeDeadlineMs = startMs - cutoffHours * 3600_000;
  // If booked within 1 hour of start (but > 30 min before start), allow a brief 10-minute mistake window up to the 30-min no-show cutoff
  if (
    bookedInsideGraceWindow &&
    typeof createdAtMs === 'number' &&
    Number.isFinite(createdAtMs) &&
    startMs - createdAtMs <= LATE_BOOKING_FREE_CANCEL_HOURS * 3600_000
  ) {
    const mistakeDeadline = Math.min(
      noShowDeadlineMs,
      createdAtMs + LAST_MINUTE_BOOKING_GRACE_MINUTES * 60_000
    );
    if (mistakeDeadline > penaltyFreeDeadlineMs && mistakeDeadline > createdAtMs) {
      penaltyFreeDeadlineMs = mistakeDeadline;
    }
  }

  const msUntilPenaltyFreeDeadline = penaltyFreeDeadlineMs - nowMs;
  const msUntilNoShowDeadline = noShowDeadlineMs - nowMs;
  const isLastMinuteNoShow = !isAlreadyStarted && nowMs >= noShowDeadlineMs;
  const isLate = !isAlreadyStarted && !isLastMinuteNoShow && nowMs > penaltyFreeDeadlineMs;

  return {
    isAlreadyStarted,
    bookedInsideGraceWindow,
    cutoffHours,
    noShowCutoffMinutes: NO_SHOW_CANCEL_CUTOFF_MINUTES,
    penaltyFreeDeadlineMs,
    noShowDeadlineMs,
    msUntilPenaltyFreeDeadline,
    msUntilNoShowDeadline,
    isLate,
    isLastMinuteNoShow,
  };
}
