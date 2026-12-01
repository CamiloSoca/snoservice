import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
const hook=registerHooks({
  resolve(specifier,context,nextResolve) {
    if(context.parentURL?.endsWith('/lib/december-monthly-coverage.ts') &&
      specifier==='./december-specials') {
      return nextResolve('./december-specials.ts',context);
    }
    return nextResolve(specifier,context);
  },
});
const {remainingPaidMonthlyCuts}=await import('../lib/december-monthly-coverage.ts');
hook.deregister();
import {CUT_SERVICE_ID,CUT_BEARD_SERVICE_ID} from '../lib/december-specials.ts';

const paid={id:'period-december',periodMonth:'2026-12-01',
  paidAt:'2026-12-01T15:00:00Z',includedCuts:4};
const base={serviceDate:'2026-12-23',serviceId:CUT_SERVICE_ID,period:paid,
  coveredServiceIds:[CUT_SERVICE_ID],
  completedRegularUses:[],specialClaims:[]};
const left=changes=>remainingPaidMonthlyCuts({...base,...changes});

test('monthly period paid at the beginning of December covers a special cut later',()=>{
  assert.equal(left({}),4);
  assert.equal(left({serviceDate:'2026-12-24'}),4);
  // La barba solo se incluye si el plan pagado expresamente la cubre.
  assert.equal(left({serviceDate:'2026-12-30',serviceId:CUT_BEARD_SERVICE_ID}),0);
  assert.equal(left({serviceDate:'2026-12-30',serviceId:CUT_BEARD_SERVICE_ID,
    coveredServiceIds:[CUT_SERVICE_ID,CUT_BEARD_SERVICE_ID]}),4);
  assert.equal(left({serviceDate:'2026-12-31'}),4);
});
test('one regular used cut and one booked special cut reduce the same December quota',()=>{
  assert.equal(left({completedRegularUses:[{periodId:paid.id}],
    specialClaims:[{periodId:paid.id,state:'held'}]}),2);
  assert.equal(left({specialClaims:[{periodId:paid.id,state:'consumed'}]}),3);
  assert.equal(left({specialClaims:[{periodId:paid.id,state:'released'}]}),4);
  assert.equal(left({completedRegularUses:Array(4).fill({periodId:paid.id})}),0);
  assert.equal(left({specialClaims:Array(4).fill({periodId:paid.id,state:'held'})}),0);
  assert.equal(left({specialClaims:[{periodId:'other',state:'held'}]}),4);
});
test('unpaid, other month, expired month, and color do not receive subscription coverage',()=>{
  assert.equal(left({period:{...paid,paidAt:null}}),0);
  assert.equal(left({period:{...paid,periodMonth:'2026-11-01'}}),0);
  assert.equal(left({serviceDate:'2027-12-23'}),0);
  assert.equal(left({serviceDate:'2026-12-23',serviceId:'mechas'}),0);
  assert.equal(left({period:{...paid,includedCuts:0}}),0);
  assert.equal(left({period:null}),0);
});
