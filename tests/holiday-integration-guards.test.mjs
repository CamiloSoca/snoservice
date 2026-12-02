import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path, import.meta.url),'utf8');

test('public availability reads no personal data from specials and closes uncertain dates',()=>{
  const route=read('app/api/public/booking/route.ts');
  const server=read('lib/special-booking-server.ts');
  const client=read('components/BookingClient.tsx');
  assert.match(route,/readPublishedSpecialDays\(\)/);
  assert.match(route,/specialDays\[iso as keyof typeof specialDays\]\?\.state !== 'active'/);
  assert.match(server,/if \(activationError \|\| !activation/);
  assert.match(server,/contract_version !== 1/);
  assert.match(client,/canOfferSpecialSlot\(special,offer,timeSlot\)/);
  assert.match(client,/displayedSelectedPrice/);
  assert.doesNotMatch(server,/client_name|client_phone|client_email|fixed_monthly_periods/);
});
test('special dates use an atomic RPC; regular days retain weekly insert',()=>{
  const route=read('app/api/public/booking/route.ts');
  const rpc=read('security/production/27_december_special_rpc.sql');
  assert.match(route,/specialDate\s*\? await supabase\.rpc\('create_special_booking_13cut'/);
  assert.match(route,/\.from\('appointments'\)\.insert\(\[insertPayload\]\)/);
  assert.match(rpc,/CREATE FUNCTION public\.create_special_booking_13cut/);
  assert.match(rpc,/PERFORM set_config\('app\.special_booking_insert','on',true\)/);
});
test('calendar monthly prepaid use requires staff and same paid month',()=>{
  const route=read('app/api/barber/special-monthly/route.ts');
  const rpc=read('security/production/27_december_special_rpc.sql');
  assert.match(route,/requireAdminSession\(\),getBarberSession\(\)/);
  assert.match(route,/verifiedInPerson/);
  assert.match(rpc,/period_month=date_trunc\('month',v_date\)::date/);
  assert.match(rpc,/v_used>=v_period\.included_cuts/);
  assert.match(rpc,/special_appointment_id/);
  assert.match(read('components/AgendaCalendar.tsx'),/isSpecialDate\\(date\\) \\|\\| holidays\\[date\\]\\)return \\[\\]/);
});

test('shop holidays block new reservations, fixed recurrence and display closures',()=>{
  const publicRoute=read('app/api/public/booking/route.ts');
  const publicClient=read('components/BookingClient.tsx');
  const privateRoute=read('app/api/agenda/fixed/route.ts');
  const calendar=read('components/AgendaCalendar.tsx');
  const policy=read('security/production/31_shop_holidays_closure.sql');
  assert.match(publicRoute,/from\('shop_holidays'\)/);
  assert.match(publicRoute,/!holidays\[iso\]/);
  assert.match(publicRoute,/status:409/);
  assert.match(publicClient,/disabled=\{isClosedHoliday\}/);
  assert.match(publicClient,/Cerrado/);
  assert.match(privateRoute,/holidays/);
  assert.match(calendar,/holidays\[date\]/);
  assert.match(policy,/trg_guard_shop_holiday_appointment/);
  assert.match(policy,/trg_guard_shop_holiday_fixed_monthly/);
  assert.match(policy,/2026-12-25/);
  assert.match(policy,/2027-01-01/);
});
