import {appointmentCalendarKey} from './agenda-calendar';
import {bookingIntervalsConflict, businessDayOptions, validateBookingSlot} from './appointment-rules';
import type {BusinessSchedule} from './appointment-rules';
import type {FixedOccurrenceRule} from './fixed-booking-occurrence';
import {fixedBookingStartSlots} from './fixed-booking-time-slots';

const SPECIAL_DAYS = new Map([
  ['2026-12-23', {closeTime: '23:59', cutsOnly: false}],
  ['2026-12-24', {closeTime: '17:00', cutsOnly: true}],
  ['2026-12-30', {closeTime: '23:59', cutsOnly: false}],
  ['2026-12-31', {closeTime: '17:00', cutsOnly: true}],
]);

type BarberWindow = {barberId: string; openTime: string; closeTime: string};
type CalendarException =
  | {state: 'draft' | 'paused'}
  | {
      state: 'active';
      cutServiceId: string;
      cutAndBeardServiceId: string;
      barberWindows: readonly BarberWindow[];
    };

type BusyInterval = {barberId: string; timeSlot: string; durationMinutes: number};
type CalendarBookingInput = {
  shopId: string;
  // The authoritative ID of 13 CUT, independent of the shop being queried.
  thirteenCutShopId: string;
  dateKey: string;
  now: Date;
  weeklySchedule: BusinessSchedule;
  // Must come from the verified, shop-scoped policy for dateKey.
  exception?: CalendarException;
  barberId: string;
  service: {id: string; price: number; durationMinutes: number};
  // The caller must scope these reads to the shop and validate catalog/staff eligibility.
  appointments: readonly (Omit<BusyInterval, 'durationMinutes'> & {
    dateString: string; createdAt: string; status?: string | null; durationMinutes: number | null;
  })[];
  // Only active recurring bookings.
  fixedBookings: readonly (BusyInterval & FixedOccurrenceRule)[];
};

export function suppressesRecurringBookings(
  shopId: string, thirteenCutShopId: string, dateKey: string, state?: CalendarException['state'],
): boolean {
  return Boolean(shopId) && shopId === thirteenCutShopId &&
    SPECIAL_DAYS.has(dateKey) && (state === 'active' || state === 'paused');
}

function prepareBooking(input: CalendarBookingInput) {
  const {dateKey, now, barberId, service, exception} = input;
  const day = businessDayOptions(now).find(option => option.dateKey === dateKey);
  if (!day) return null;
  const special = suppressesRecurringBookings(input.shopId, input.thirteenCutShopId, dateKey, exception?.state)
    ? SPECIAL_DAYS.get(dateKey)
    : undefined;
  let hours = input.weeklySchedule[day.scheduleKey];
  let price = service.price;

  if (special) {
    if (exception?.state !== 'active') return null;
    const {barberWindows, cutServiceId, cutAndBeardServiceId} = exception;
    if (!cutServiceId || !cutAndBeardServiceId || cutServiceId === cutAndBeardServiceId) return null;
    const windows = new Map(barberWindows.map(window => [window.barberId, window]));
    if (windows.size !== barberWindows.length || windows.has('')) return null;
    if (!special.cutsOnly && (windows.size !== 4 || barberWindows.some(
      window => window.openTime !== '07:00' || window.closeTime !== special.closeTime,
    ))) return null;
    const window = windows.get(barberId);
    if (!window || window.openTime < '07:00' || window.closeTime > special.closeTime) return null;
    hours = {isOpen: true, openTime: window.openTime, closeTime: window.closeTime};
    if (service.id === cutServiceId) price = 500;
    else if (service.id === cutAndBeardServiceId) price = 600;
    else if (special.cutsOnly) return null;
  }

  if (!hours || !Number.isFinite(price) || price < 0) return null;
  const busy: BusyInterval[] = input.appointments.filter(appointment => {
    if (appointment.barberId !== barberId || appointment.status === 'cancelado') return false;
    const actualDate = appointmentCalendarKey(appointment);
    return actualDate ? actualDate === dateKey : appointment.dateString === day.dateString;
  }).map(appointment => ({...appointment, durationMinutes: appointment.durationMinutes ?? 60}));
  if (!special) {
    busy.push(...input.fixedBookings.filter(fixed => fixed.barberId === barberId &&
      fixed.weekday === day.dayOfWeek && fixed.start_date <= dateKey &&
      (!fixed.end_date || dateKey <= fixed.end_date) && !fixed.skipped_dates?.includes(dateKey)));
  }
  return {
    hours, elapsedMinutes: day.elapsedMinutes, price, busy,
    allowLastHourUntilMidnight: Boolean(special?.closeTime === '23:59' &&
      hours.closeTime === '23:59'),
  };
}

function canBook(input: CalendarBookingInput, booking: NonNullable<ReturnType<typeof prepareBooking>>, timeSlot: string) {
  const duration = input.service.durationMinutes;
  return !validateBookingSlot(
    booking.hours,timeSlot,duration,booking.elapsedMinutes,booking.allowLastHourUntilMidnight,
  ) &&
    !booking.busy.some(interval =>
    bookingIntervalsConflict(timeSlot, duration, interval.timeSlot, interval.durationMinutes),
  );
}

export function quoteCalendarBooking(input: CalendarBookingInput & {timeSlot: string}):
  {available: true; price: number} | {available: false; price?: never} {
  const booking = prepareBooking(input);
  if (!booking || !canBook(input, booking, input.timeSlot)) return {available: false};
  return {available: true, price: booking.price};
}

export function calendarBookingSlots(input: CalendarBookingInput): string[] {
  const booking = prepareBooking(input);
  if (!booking) return [];
  return fixedBookingStartSlots(
    booking.hours,input.service.durationMinutes,booking.allowLastHourUntilMidnight,
  ).filter(timeSlot => canBook(input, booking, timeSlot));
}
