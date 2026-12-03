import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allSpecialDates} from '../lib/december-specials.ts';
import {CONFIRMED_CLOSED_DATES, closedHolidayName} from '../lib/shop-holidays.ts';
import {agendaDayAppointments, bookingDateLabel} from '../lib/agenda-calendar.ts';

const read=(p)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const agenda=read('components/AgendaCalendar.tsx');
const admin=read('app/admin/page.tsx');
const barber=read('components/BarberClient.tsx');

test('los accesos incluyen 23,24,30,31 y los cierres 25 de diciembre y 1 de enero',()=>{
  const days=[...allSpecialDates(),...Object.keys(CONFIRMED_CLOSED_DATES)].sort();
  assert.deepEqual(days,[
    '2026-12-23','2026-12-24','2026-12-25',
    '2026-12-30','2026-12-31','2027-01-01',
  ]);
  assert.equal(closedHolidayName('2026-12-25'),'Navidad');
  assert.equal(closedHolidayName('2027-01-01'),'Año Nuevo');
  assert.equal(bookingDateLabel('2026-12-24'),'Jue 24 Dic');
});

test('la vista rápida es compartida por paneles, no duplica calendario ni consultas',()=>{
  assert.match(admin,/<AgendaCalendar\s+mode="admin"/);
  assert.match(barber,/<AgendaCalendar\s+mode="barber"/);
  assert.match(agenda,/FIESTAS_DATES = \[\.\.\.allSpecialDates\(\), \.\.\.Object\.keys\(CONFIRMED_CLOSED_DATES\)\]/);
  assert.match(agenda,/Fiestas · agendas rápidas/);
  assert.match(agenda,/aria-pressed=\{active\}/);
  assert.match(agenda,/setSelectedDate\(date\);setView\('dia'\)/);
  assert.match(agenda,/const closed = closedHolidayName\(date, holidays\)/);
  assert.match(agenda,/closed \? 'Cerrado'/);
  assert.match(agenda,/agendaDayAppointments\(ownAppointments, date\)/);
  assert.match(agenda,/filteredBarbers\.some/);
  assert.match(agenda,/flex gap-2 overflow-x-auto overscroll-x-contain/);
});

test('contadores respetan la fecha y no incluyen reservas canceladas',()=>{
  const base={createdAt:'2026-12-03T13:00:00Z'};
  const appointments=[
    {...base,id:'a',status:'confirmado',dateString:'Jue 24 Dic',timeSlot:'10:00'},
    {...base,id:'b',status:'cancelado',dateString:'Jue 24 Dic',timeSlot:'11:00'},
    {...base,id:'c',status:'confirmado',dateString:'Mié 30 Dic',timeSlot:'09:00'},
  ];
  assert.equal(agendaDayAppointments(appointments,'2026-12-24').length,1);
  assert.equal(agendaDayAppointments(appointments,'2026-12-30').length,1);
  assert.equal(agendaDayAppointments(appointments,'2026-12-25').length,0);
});
