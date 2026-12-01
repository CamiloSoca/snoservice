import test from 'node:test';
import assert from 'node:assert/strict';
import {allSpecialDates, isSpecialDate, specialDateForLabel, specialPrice,
  canOfferSpecialSlot, CUT_SERVICE_ID, CUT_BEARD_SERVICE_ID, THIRTEEN_CUT_ID,
  pendingSpecialDays} from '../lib/december-specials.ts';

test('only the 4 approved 2026 dates at 13 CUT are special', () => {
  assert.deepEqual(allSpecialDates(), ['2026-12-23','2026-12-24','2026-12-30','2026-12-31']);
  assert.equal(isSpecialDate('2026-12-23', THIRTEEN_CUT_ID), true);
  assert.equal(isSpecialDate('2026-12-23', 'other-shop'), false);
  assert.equal(isSpecialDate('2027-12-23'), false);
  assert.equal(specialDateForLabel('Mié 23 Dic', new Date('2026-12-01T15:00:00Z')), '2026-12-23');
  assert.equal(specialDateForLabel('Mié 30 Dic', new Date('2026-12-01T15:00:00Z')), '2026-12-30');
  assert.equal(specialDateForLabel('Jue 31 Dic', new Date('2026-12-01T15:00:00Z')), '2026-12-31');
  assert.equal(specialDateForLabel('Jue 31 Dic', new Date('2026-12-02T15:00:00Z')), '2026-12-31');
});
test('special prices use actual catalog UUIDs and preserve color prices', () => {
  assert.equal(specialPrice(CUT_SERVICE_ID,'2026-12-23',400),500);
  assert.equal(specialPrice(CUT_BEARD_SERVICE_ID,'2026-12-31',500),600);
  assert.equal(specialPrice('mechas','2026-12-23',1500),1500);
  assert.equal(specialPrice('color','2026-12-30',2500),2500);
  assert.equal(specialPrice('color','2026-12-24',2500),null);
  assert.equal(specialPrice('color','2026-12-31',2500),null);
});
test('23:00 allows only the special 60-minute cut or cut-and-beard, ending at midnight', () => {
  const base={barberId:'a',serviceId:CUT_SERVICE_ID,opensAt:'07:00',closesAt:'23:59',
    durationMinutes:60,price:500};
  assert.equal(canOfferSpecialSlot('2026-12-23',base,'23:00'),true);
  assert.equal(canOfferSpecialSlot('2026-12-30',{...base,serviceId:CUT_BEARD_SERVICE_ID,price:600},'23:00'),true);
  assert.equal(canOfferSpecialSlot('2026-12-23',{...base,serviceId:'mechas'},'23:00'),false);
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
