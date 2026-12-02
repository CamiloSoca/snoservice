import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {closedHolidayName, withConfirmedClosures} from '../lib/shop-holidays.ts';

const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Navidad 2026 y Año Nuevo 2027 cerrados incluso antes de pedir la API',()=>{
  assert.equal(closedHolidayName('2026-12-25'),'Navidad');
  assert.equal(closedHolidayName('2027-01-01'),'Año Nuevo');
  assert.equal(closedHolidayName('2026-12-24'),null);
  assert.equal(closedHolidayName('2026-12-25',{'2026-12-25':'Abierto'}),'Navidad');
  assert.deepEqual(withConfirmedClosures({'2027-02-01':'Cierre extra'}),{
    '2026-12-25':'Navidad','2027-01-01':'Año Nuevo','2027-02-01':'Cierre extra',
  });
});

test('Calendario muestra ambas fechas pero bloquea su selección y sus horarios',()=>{
  const store=read('lib/booking-store.ts');
  const client=read('components/BookingClient.tsx');
  assert.match(store,/day\.serviceDate === '2027-01-01'/);
  assert.match(store,/closedHolidayName\(day\.serviceDate\)/);
  assert.match(client,/disabled=\{isClosedHoliday\}/);
  assert.match(client,/text-zinc-500 cursor-not-allowed/);
  assert.match(client,/const holidayName=closedHolidayName/);
  assert.match(client,/if\(closedHolidayName\(iso,holidays\)\)return true/);
  assert.match(client,/setHolidays\(withConfirmedClosures\(closedDates\)\)/);
});

test('Endpoints y panel de fijos preservan cierres independientemente del caché',()=>{
  assert.match(read('app/api/public/booking/route.ts'),/withConfirmedClosures\(Object\.fromEntries/);
  assert.match(read('app/api/public/booking/route.ts'),/const knownClosure=closedHolidayName/);
  assert.match(read('lib/public-booking-availability.ts'),/holidays:withConfirmedClosures\(holidays\)/);
  assert.match(read('app/api/agenda/fixed/route.ts'),/withConfirmedClosures\(Object\.fromEntries/);
  assert.match(read('components/AgendaCalendar.tsx'),/isSpecialDate\(date\) \|\| holidays\[date\]/);
});
