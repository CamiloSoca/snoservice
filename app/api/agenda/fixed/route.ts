import {NextResponse} from 'next/server';
import {getSupabaseServer,SHOP_UUID} from '@/lib/supabase-server';
import {requireAdminSession,getBarberSession} from '@/lib/session';
import {withConfirmedClosures} from '@/lib/shop-holidays';

const headers={'Cache-Control':'private, no-store'};
const iso=/^\d{4}-\d{2}-\d{2}$/;
const dateValue=(s:string)=>{
 if(!iso.test(s))return null;
 const d=new Date(s+'T00:00:00Z');
 return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s?d:null;
};

// Sólo operadores autenticados pueden consultar datos privados de clientes
// fijos y el resultado contable de los días incluidos en la agenda visible.
export async function GET(request:Request){
 const [admin,staff]=await Promise.all([requireAdminSession(),getBarberSession()]);
 if(!admin&&!staff)return NextResponse.json({error:'Sesión requerida'},{status:401,headers});
 const url=new URL(request.url);
 const start=url.searchParams.get('from')||'';
 const end=url.searchParams.get('to')||'';
 const from=dateValue(start),to=dateValue(end);
 if(!from||!to||to<from||(to.getTime()-from.getTime())>8*86400000){
   return NextResponse.json({error:'Intervalo de agenda inválido.'},{status:400,headers});
 }
 const db=getSupabaseServer();
 let query=db.from('fixed_bookings')
   .select('id,barber_id,service_id,client_name,client_phone,client_email,weekday,time_slot,duration_minutes,start_date,end_date,skipped_dates,complimentary,services(name,price),barbers(name)')
   .eq('shop_id',SHOP_UUID).eq('active',true);
 if(!admin&&staff)query=query.eq('barber_id',staff.sub);
 const startedAt=performance.now();
 const [rulesResult,holidayResult]=await Promise.all([
   query,
   db.from('shop_holidays').select('holiday_date,name').eq('shop_id',SHOP_UUID).eq('is_closed',true)
     .gte('holiday_date',start).lte('holiday_date',end),
 ]);
 const {data,error}=rulesResult;
 if(error)return NextResponse.json({error:'No se pudieron cargar los clientes fijos.'},{status:503,headers});
 const rows=data||[];
 const {data:holidayRows,error:holidayError}=holidayResult;
 if(holidayError)return NextResponse.json({error:'No se pudieron consultar los feriados.'},{status:503,headers});
 const holidays=withConfirmedClosures(Object.fromEntries(
   (holidayRows||[]).map(item=>[item.holiday_date,item.name])));
 // No cargar toda la historia financiera: sólo los días abiertos en el calendario.
 const ids=rows.map(r=>r.id);
 const empty={data:[],error:null};
 const [chargeResult,plansResult,periodsResult,courtesyResult]=await Promise.all([
   ids.length?db.from('manual_charges')
     .select('id,fixed_booking_id,fixed_occurrence_date,amount,payment_method')
     .eq('shop_id',SHOP_UUID).in('fixed_booking_id',ids)
     .gte('fixed_occurrence_date',start).lte('fixed_occurrence_date',end):empty,
   ids.length?db.from('fixed_monthly_plans')
     .select('fixed_booking_id,monthly_price,included_cuts,active')
     .eq('shop_id',SHOP_UUID).in('fixed_booking_id',ids):empty,
   ids.length?db.from('fixed_monthly_periods')
     .select('id,fixed_booking_id,period_month,included_cuts')
     .eq('shop_id',SHOP_UUID).in('fixed_booking_id',ids)
     .gte('period_month',start.slice(0,7)+'-01').lte('period_month',end.slice(0,7)+'-01'):empty,
   ids.length?db.from('fixed_courtesy_uses')
     .select('id,fixed_booking_id,occurrence_date')
     .eq('shop_id',SHOP_UUID).in('fixed_booking_id',ids)
     .gte('occurrence_date',start).lte('occurrence_date',end):empty,
 ]);
 const {data:charges,error:chargesError}=chargeResult;
 if(chargesError)return NextResponse.json({error:'No se pudo comprobar cuáles fijos están completados.'},{status:503,headers});
 if(plansResult.error)return NextResponse.json({error:'No se pudieron consultar los abonos.'},{status:503,headers});
 if(periodsResult.error)return NextResponse.json({error:'No se pudieron consultar los pagos de abono.'},{status:503,headers});
 if(courtesyResult.error)return NextResponse.json({error:'No se pudieron cargar las cortesías.'},{status:503,headers});
 const periodIds=(periodsResult.data||[]).map(p=>p.id);
 // Usos y avisos necesitan los identificadores de períodos, pero no dependen entre sí.
 const [usesResult,noticesResult]=await Promise.all([
   periodIds.length?db.from('fixed_monthly_uses')
     .select('id,fixed_booking_id,period_id,occurrence_date')
     .eq('shop_id',SHOP_UUID).in('period_id',periodIds):empty,
   periodIds.length?db.from('fixed_monthly_notices')
     .select('period_id,status').eq('shop_id',SHOP_UUID).in('period_id',periodIds):empty,
 ]);
 if(usesResult.error)return NextResponse.json({error:'No se pudieron consultar los cortes abonados.'},{status:503,headers});
 if(noticesResult.error)console.warn('Estado SMTP del abono no disponible:',noticesResult.error.code);
  const periods=(periodsResult.data||[]).map(p=>({
    fixedBookingId:p.fixed_booking_id,month:p.period_month,
    includedCuts:p.included_cuts,used:(usesResult.data||[]).filter(u=>u.period_id===p.id).length,
    noticeStatus:(noticesResult.data||[]).find(n=>n.period_id===p.id)?.status||null,
  }));
  const items=rows.map(r=>{
   const service=Array.isArray(r.services)?r.services[0]:r.services;
   const barber=Array.isArray(r.barbers)?r.barbers[0]:r.barbers;
   return ({
   id:r.id,barberId:r.barber_id,serviceId:r.service_id,
   clientName:r.client_name,clientPhone:r.client_phone,clientEmail:r.client_email,
   weekday:r.weekday,timeSlot:r.time_slot,durationMinutes:r.duration_minutes,
   startDate:r.start_date,endDate:r.end_date,skippedDates:r.skipped_dates||[],
   complimentary:r.complimentary===true,
   serviceName:service?.name||'Servicio',servicePrice:Number(service?.price||0),
   barberName:barber?.name||'Barbero',
   monthlyPlan:(plansResult.data||[]).find(p=>p.fixed_booking_id===r.id)||null,
  });
 });
 const completed=(charges||[]).map(c=>({
   fixedBookingId:c.fixed_booking_id,
   occurrenceDate:c.fixed_occurrence_date,
   chargeId:c.id,
   amount:Number(c.amount||0),
   paymentMethod:c.payment_method,
 }));
 const completedBySubscription=(usesResult.data||[])
   .filter(u=>u.occurrence_date>=start&&u.occurrence_date<=end)
   .map(u=>({fixedBookingId:u.fixed_booking_id,occurrenceDate:u.occurrence_date,
     chargeId:u.id,amount:0,coveredBySubscription:true}));
 const completedByCourtesy=(courtesyResult.data||[]).map(u=>({
   fixedBookingId:u.fixed_booking_id,occurrenceDate:u.occurrence_date,
   chargeId:u.id,amount:0,coveredByCourtesy:true,
 }));
 return NextResponse.json({items,completed:[...completed,...completedBySubscription,...completedByCourtesy],periods,holidays},{headers:{...headers,'Server-Timing':'fixed-agenda;dur='+(performance.now()-startedAt).toFixed(1)}});
}
