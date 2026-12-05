import test from 'node:test';
import assert from 'node:assert/strict';
import {allSpecialDates, isSpecialDate, specialDateForLabel, specialPrice,
  canOfferSpecialSlot, CUT_SERVICE_ID, CUT_BEARD_SERVICE_ID, THIRTEEN_CUT_ID,
  pendingSpecialDays, specialSlotsForOffer, isBlockedSpecialService,
  MECHAS_SERVICE_ID, COLOR_GLOBAL_SERVICE_ID} from '../lib/december-specials.ts';

test('only the 4 approved 2026 dates at 13 CUT are special', () => {
  assert.deepEqual(allSpecialDates(), ['2026-12-23','2026-12-24','2026-12-30','2026-12-31']);
  assert.equal(isSpecialDate('2026-12-23', THIRTEEN_CUT_ID), true);
  assert.equal(isSpecialDate('2026-12-25', THIRTEEN_CUT_ID), false); // Navidad es decorativa, no precio ni horario especial.
  assert.equal(isSpecialDate('2026-12-23', 'other-shop'), false);
  assert.equal(isSpecialDate('2027-12-23'), false);
  assert.equal(specialDateForLabel('Mié 23 Dic', new Date('2026-12-01T15:00:00Z')), '2026-12-23');
  assert.equal(specialDateForLabel('Mié 30 Dic', new Date('2026-12-01T15:00:00Z')), '2026-12-30');
  assert.equal(specialDateForLabel('Jue 31 Dic', new Date('2026-12-01T15:00:00Z')), '2026-12-31');
  assert.equal(specialDateForLabel('Jue 31 Dic', new Date('2026-12-02T15:00:00Z')), '2026-12-31');
});
test('las cuatro jornadas impiden mechas y color por UUID real, sin afectar cortes', () => {
  assert.equal(specialPrice(CUT_SERVICE_ID,'2026-12-23',400),500);
  assert.equal(specialPrice(CUT_BEARD_SERVICE_ID,'2026-12-31',500),600);
  assert.equal(isBlockedSpecialService(MECHAS_SERVICE_ID),true);
  assert.equal(isBlockedSpecialService(COLOR_GLOBAL_SERVICE_ID),true);
  assert.equal(isBlockedSpecialService(CUT_SERVICE_ID),false);
  for(const date of allSpecialDates()) {
    assert.equal(specialPrice(MECHAS_SERVICE_ID,date,1500),null);
    assert.equal(specialPrice(COLOR_GLOBAL_SERVICE_ID,date,2500),null);
  }
  assert.equal(specialPrice(CUT_SERVICE_ID,'2026-12-30',400),500);
  assert.equal(specialPrice(CUT_BEARD_SERVICE_ID,'2026-12-24',500),600);
  assert.equal(specialPrice(CUT_SERVICE_ID,'2026-12-31',400),500);
});
test('23:00 allows only the special 60-minute cut or cut-and-beard, ending at midnight', () => {
  const base={barberId:'a',serviceId:CUT_SERVICE_ID,opensAt:'07:00',closesAt:'23:59',
    durationMinutes:60,price:500};
  assert.equal(canOfferSpecialSlot('2026-12-23',base,'23:00'),true);
  assert.equal(canOfferSpecialSlot('2026-12-30',{...base,serviceId:CUT_BEARD_SERVICE_ID,price:600},'23:00'),true);
  assert.equal(canOfferSpecialSlot('2026-12-23',{...base,serviceId:MECHAS_SERVICE_ID},'10:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-30',{...base,serviceId:COLOR_GLOBAL_SERVICE_ID},'10:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-30',{...base,closesAt:'23:30'},'23:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-30',{...base,opensAt:'23:30'},'23:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-23',base,'22:00'),true);
  assert.equal(canOfferSpecialSlot('2026-12-30',{...base,durationMinutes:59},'23:00'),true);
  assert.equal(canOfferSpecialSlot('2026-12-23',{...base,durationMinutes:61},'23:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-23',{...base,durationMinutes:120},'22:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-23',{...base,closesAt:'23:00'},'22:00'),true);
});
test('24 and 31 need individually approved windows and prohibit color', () => {
  const base={barberId:'a',serviceId:CUT_SERVICE_ID,opensAt:'09:00',closesAt:'17:00',
    durationMinutes:60,price:500};
  assert.equal(canOfferSpecialSlot('2026-12-24',base,'16:00'),true);
  assert.equal(canOfferSpecialSlot('2026-12-31',base,'17:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-24',{...base,serviceId:'mechas'},'10:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-31',{...base,closesAt:'18:00'},'15:00'),false);
  assert.equal(canOfferSpecialSlot('2026-12-31',{...base,opensAt:'06:00'},'10:00'),false);
});
test('the activation default is fail-closed for all special dates', () => {
  for(const value of Object.values(pendingSpecialDays())) {
    assert.equal(value.state,'pending');
    assert.deepEqual(value.offers,[]);
  }
});

test('UI slots include 23:00 for cuts on 23/30 and end at 16:00 on 24/31',()=>{
  const cut={barberId:'barber',serviceId:CUT_SERVICE_ID,
    opensAt:'07:00',closesAt:'23:59',durationMinutes:60,price:500};
  for(const day of ['2026-12-23','2026-12-30']){
    const {morning,afternoon}=specialSlotsForOffer(day,cut);
    assert.equal(morning[0],'07:00');
    assert.equal(afternoon.at(-1),'23:00');
    assert.ok(afternoon.includes('22:00'));
    assert.equal(specialSlotsForOffer(day,{...cut,serviceId:CUT_BEARD_SERVICE_ID,price:600}).afternoon.at(-1),'23:00');
    assert.deepEqual(specialSlotsForOffer(day,{...cut,serviceId:MECHAS_SERVICE_ID,durationMinutes:120,price:1500}),{morning:[],afternoon:[]});
    assert.deepEqual(specialSlotsForOffer(day,{...cut,serviceId:COLOR_GLOBAL_SERVICE_ID,durationMinutes:120,price:2500}),{morning:[],afternoon:[]});
  }
  for(const day of ['2026-12-24','2026-12-31']){
    const midday={...cut,closesAt:'17:00'};
    const {morning,afternoon}=specialSlotsForOffer(day,midday);
    assert.equal(morning[0],'07:00');
    assert.equal(afternoon.at(-1),'16:00');
    assert.equal(afternoon.includes('17:00'),false);
    assert.deepEqual(specialSlotsForOffer(day,{...midday,serviceId:'mechas',durationMinutes:120}).afternoon,[]);
  }
  assert.deepEqual(specialSlotsForOffer('2026-12-23',null),{morning:[],afternoon:[]});
});
