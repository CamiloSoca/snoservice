import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  allSpecialDates,specialPrice,canOfferSpecialSlot,
  CUT_SERVICE_ID,CUT_BEARD_SERVICE_ID,MECHAS_SERVICE_ID,COLOR_GLOBAL_SERVICE_ID,
} from '../lib/december-specials.ts';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('ninguna de las cuatro jornadas publica color ni mechas; cortes siguen habilitados',()=>{
  for(const date of allSpecialDates()) {
    for(const id of [MECHAS_SERVICE_ID,COLOR_GLOBAL_SERVICE_ID]) {
      assert.equal(specialPrice(id,date,2000),null);
      assert.equal(canOfferSpecialSlot(date,{
        barberId:'test',serviceId:id,opensAt:'07:00',closesAt:'17:00',
        durationMinutes:120,price:2000,
      },'10:00'),false);
    }
    assert.equal(specialPrice(CUT_SERVICE_ID,date,400),500);
    assert.equal(specialPrice(CUT_BEARD_SERVICE_ID,date,500),600);
  }
});

test('el cliente comunica el bloqueo sin ocultar servicios en fechas comunes',()=>{
  const client=read('components/BookingClient.tsx');
  assert.match(client,/specialDate \? services\.filter\(s => !isBlockedSpecialService\(s\.id\)\) : services/);
  assert.match(client,/Los días 23, 24, 30 y 31 de diciembre no se reservan mechas ni color/);
  assert.match(client,/Mechas y color no se reservan/);
});

test('API y lector impiden cualquier reserva nueva, incluso con oferta obsoleta',()=>{
  const route=read('app/api/public/booking/route.ts');
  const server=read('lib/special-booking-server.ts');
  assert.match(route,/specialDate && isBlockedSpecialService\(serviceId\)/);
  assert.match(route,/status:409/);
  assert.match(server,/if \(isBlockedSpecialService\(row\.service_id\)\) continue/);
});

test('protección SQL sólo prohíbe insert y cambio de servicio/fecha; historial permanece',()=>{
  const sql=read('security/production/33_restrict_december_color_mechas_2026.sql');
  assert.match(sql,/CREATE OR REPLACE FUNCTION public\.read_special_booking_offer/i);
  assert.match(sql,/guard_13cut_special_color_booking/);
  assert.match(sql,/BEFORE INSERT OR UPDATE OF shop_id,service_id,date_string/i);
  assert.match(sql,/ROW\(new\.shop_id,new\.service_id,new\.date_string\) IS NOT DISTINCT FROM/i);
  assert.doesNotMatch(sql,/DELETE FROM public\.appointments|UPDATE public\.appointments|TRUNCATE/i);
  assert.doesNotMatch(sql,/DELETE FROM public\.special_booking_services/i);
});
