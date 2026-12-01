import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// Native Node runs the domain tests without Next's extensionless resolver.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.endsWith('/lib/calendar-booking-policy.ts') && specifier.startsWith('./')) {
      return nextResolve(specifier + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
const {quoteCalendarBooking, calendarBookingSlots} = await import('../lib/calendar-booking-policy.ts');
hooks.deregister();

const now = new Date('2026-12-02T02:30:00Z'); // December 1 in Montevideo.
const weeklySchedule = Object.fromEntries(
  ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']
    .map(day => [day, {isOpen: true, openTime: '09:00', closeTime: '19:00'}]),
);
const cut = {id: 'cut', price: 400, durationMinutes: 30};
const beard = {id: 'beard', price: 470, durationMinutes: 60};
const highlights = {id: 'highlights', price: 1250, durationMinutes: 120};
const longDay = {
  state: 'active',
  cutServiceId: cut.id,
  cutAndBeardServiceId: beard.id,
  barberWindows: ['a', 'b', 'c', 'd'].map(barberId => ({barberId, openTime: '07:00', closeTime: '23:59'})),
};
const shortDay = {...longDay, barberWindows: [{barberId: 'a', openTime: '10:00', closeTime: '17:00'}]};
const base = {
  shopId: '13cut', thirteenCutShopId: '13cut', dateKey: '2026-12-23', timeSlot: '07:00', now,
  barberId: 'a', service: cut, weeklySchedule, exception: longDay, appointments: [], fixedBookings: [],
};
const price = changes => quoteCalendarBooking({...base, ...changes}).price;

test('22 December and January use the normal schedule and catalog price', () => {
  assert.equal(price({dateKey: '2026-12-22', timeSlot: '09:00'}), 400);
  assert.equal(price({dateKey: '2027-01-01', timeSlot: '09:00', now: new Date('2026-12-22T12:00Z')}), 400);
  assert.equal(price({shopId: 'another-shop', timeSlot: '09:00'}), 400);
  // Un cierre semanal habitual a las 23:59 NO recibe la tolerancia.
  const lateWeekly = Object.fromEntries(Object.entries(weeklySchedule).map(
    ([day, rule]) => [day, {...rule, closeTime: '23:59'}],
  ));
  assert.equal(price({dateKey: '2026-12-22', timeSlot: '23:00',
    service: {...beard, durationMinutes: 60}, weeklySchedule: lateWeekly}), undefined);
});

test('the 23rd and 30th offer all four verified barbers and exact date prices', () => {
  for (const dateKey of ['2026-12-23', '2026-12-30']) {
    for (const barberId of ['a', 'b', 'c', 'd']) assert.equal(price({dateKey, barberId}), 500);
    assert.equal(price({dateKey, service: beard}), 600);
    assert.equal(price({dateKey, service: highlights}), 1250);
    assert.equal(price({dateKey, barberId: 'e'}), undefined);
    assert.equal(price({dateKey, timeSlot: '23:00', service: {...cut, durationMinutes: 59}}), 500);
    // El cierre comercial marca 23:59, pero el último corte de 60 min
    // puede comenzar a las 23:00 y finalizar exactamente a medianoche.
    assert.equal(price({dateKey, timeSlot: '23:00', service: beard}), 600);
    assert.equal(price({dateKey, timeSlot: '23:00', service: {...cut, durationMinutes: 60}}), 500);
    assert.equal(price({dateKey, timeSlot: '23:00', service: {...beard, durationMinutes: 61}}), undefined);
    assert.equal(price({dateKey, timeSlot: '22:00', service: {...beard, durationMinutes: 120}}), undefined);
    assert.ok(calendarBookingSlots({...base, dateKey, service: {...beard, durationMinutes: 60}})
      .includes('23:00'));
    assert.ok(!calendarBookingSlots({...base, dateKey, service: {...beard, durationMinutes: 61}})
      .includes('23:00'));
    assert.equal(price({dateKey, timeSlot: '23:00',
      service: {...cut, durationMinutes: 60},
      appointments: [{
        barberId: 'a',dateString: dateKey.endsWith('-23') ? 'Mié 23 Dic' : 'Mié 30 Dic',timeSlot: '23:30',
        durationMinutes: 30,createdAt: '2026-12-01T12:00:00Z',status: 'confirmado',
      }],
    }), undefined);
  }
  assert.equal(price({exception: {...longDay, barberWindows: longDay.barberWindows.slice(1)}}), undefined);
});

test('the 24th and 31st use individually verified windows and only allow the two cut services', () => {
  for (const dateKey of ['2026-12-24', '2026-12-31']) {
    const day = {dateKey, now: new Date('2026-12-02T12:00Z'), exception: shortDay};
    assert.equal(price({...day, timeSlot: '10:00'}), 500);
    assert.equal(price({...day, timeSlot: '16:00', service: beard}), 600);
    assert.equal(price({...day, timeSlot: '16:00', service: {...beard, durationMinutes: 90}}), undefined);
    assert.equal(price({...day, timeSlot: '10:00', service: highlights}), undefined);
    assert.equal(price({...day, timeSlot: '09:00'}), undefined);
    assert.equal(price({...day, timeSlot: '10:00', barberId: 'b'}), undefined);
  }
  assert.equal(price({dateKey: '2026-12-31', timeSlot: '10:00', exception: shortDay}), undefined);
});

test('the same quote drives the grid, preserving ordinary bookings and permitting adjacent cuts', () => {
  const existing = {
    dateString: 'Mié 23 Dic', createdAt: '2026-12-01T12:00Z', barberId: 'a',
    timeSlot: '09:30', durationMinutes: 60, status: 'confirmado', priceSnapshot: 400,
  };
  const selection = {...base, timeSlot: '09:00', appointments: [existing]};
  assert.equal(quoteCalendarBooking(selection).price, 500);
  const {timeSlot, ...grid} = selection;
  const slots = calendarBookingSlots(grid);
  assert.ok(slots.includes(timeSlot));
  assert.ok(!slots.includes('10:00'));
  assert.equal(quoteCalendarBooking({...selection, service: beard}).price, undefined);
  assert.equal(existing.priceSnapshot, 400);
  const previousYear = {...existing, createdAt: '2020-12-01T12:00Z'};
  assert.equal(price({timeSlot: '10:00', appointments: [previousYear]}), 500);
  assert.equal(price({timeSlot: '10:00', appointments: [{...existing, durationMinutes: null}]}), undefined);
  assert.equal(price({timeSlot: '10:00', appointments: [{...existing, durationMinutes: NaN}]}), undefined);
});

test('fixed conflicts apply to weekly and draft dates, and are omitted for an active special date', () => {
  const fixedBookings = [{
    barberId: 'a', weekday: 3, start_date: '2026-12-01', end_date: null,
    skipped_dates: [], timeSlot: '10:00', durationMinutes: 60,
  }];
  const day = {dateKey: '2026-12-30', fixedBookings, timeSlot: '10:00'};
  assert.equal(price(day), 500);
  assert.equal(price({...day, exception: {state: 'draft'}}), undefined);
  assert.equal(price({...day, exception: {state: 'paused'}}), undefined);
  assert.equal(price({...day, dateKey: '2027-01-06', now: new Date('2026-12-22T12:00Z')}), undefined);
});
