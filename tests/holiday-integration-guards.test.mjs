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
test('until the SQL transactional writer is installed, a special date cannot use weekly INSERT',()=>{
  const route=read('app/api/public/booking/route.ts');
  assert.match(route,/if \(specialDateForLabel\(cleanDate\)\)/);
  assert.match(route,/La reserva de esta jornada especial todavía no está habilitada/);
  assert.match(route,/\.insert\(\[insertPayload\]\)/);
});
