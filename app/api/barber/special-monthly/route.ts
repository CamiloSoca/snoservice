import {NextResponse} from 'next/server';
import {getSupabaseServer,SHOP_UUID} from '@/lib/supabase-server';
import {requireAdminSession,getBarberSession,verifyCsrfOrigin} from '@/lib/session';
import {isValidUUID} from '@/lib/booking-store';
import {requireOpenCash} from '@/lib/cash-guard';

const headers={'Cache-Control':'private, no-store'};

export async function GET(request:Request) {
  const [admin,barber]=await Promise.all([requireAdminSession(),getBarberSession()]);
  if(!admin&&!barber)return NextResponse.json({error:'Sesión requerida.'},{status:401,headers});
  const url=new URL(request.url);
  const appointmentId=url.searchParams.get('appointmentId')||'';
  if(!isValidUUID(appointmentId)){
    return NextResponse.json({error:'Reserva inválida.'},{status:400,headers});
  }
  const db=getSupabaseServer();
  let lookup=db.from('appointments')
    .select('id,status,barber_id,service_id').eq('id',appointmentId).eq('shop_id',SHOP_UUID);
  if(!admin&&barber)lookup=lookup.eq('barber_id',barber.sub);
  const {data:apt,error:aptError}=await lookup.maybeSingle();
  if(aptError)return NextResponse.json({error:'No se pudo consultar el turno.'},{status:503,headers});
  if(!apt||apt.status!=='confirmado'){
    return NextResponse.json({error:'Reserva no disponible.'},{status:404,headers});
  }
  const {data:snapshot,error:snapshotError}=await db.from('special_booking_snapshots')
    .select('appointment_id').eq('shop_id',SHOP_UUID).eq('appointment_id',appointmentId)
    .maybeSingle();
  if(snapshotError)return NextResponse.json({error:'No se pudo verificar la jornada.'},
    {status:503,headers});
  if(!snapshot)return NextResponse.json({plans:[]},{headers});
  const [fixed,plans]=await Promise.all([
    db.from('fixed_bookings').select('id,client_name,barber_id,service_id')
      .eq('shop_id',SHOP_UUID).eq('barber_id',apt.barber_id).eq('service_id',apt.service_id)
      .eq('active',true).eq('complimentary',false),
    db.from('fixed_monthly_plans').select('fixed_booking_id')
      .eq('shop_id',SHOP_UUID).eq('active',true),
  ]);
  if(fixed.error||plans.error)return NextResponse.json({error:'No se pudieron leer los abonos.'},
    {status:503,headers});
  const activeIds=new Set((plans.data||[]).map(p=>p.fixed_booking_id));
  const choices=(fixed.data||[]).filter(row=>activeIds.has(row.id));
  if(!choices.length)return NextResponse.json({plans:[]},{headers});
  const {data:periods,error:periodError}=await db.from('fixed_monthly_periods')
    .select('id,fixed_booking_id,included_cuts')
    .eq('shop_id',SHOP_UUID).eq('period_month','2026-12-01').not('paid_at','is',null)
    .in('fixed_booking_id',choices.map(item=>item.id));
  if(periodError)return NextResponse.json({error:'No se pudo confirmar el pago mensual.'},
    {status:503,headers});
  if(!periods?.length)return NextResponse.json({plans:[]},{headers});
  const {data:uses,error:usesError}=await db.from('fixed_monthly_uses')
    .select('period_id').eq('shop_id',SHOP_UUID)
    .in('period_id',periods.map(item=>item.id));
  if(usesError)return NextResponse.json({error:'No se pudieron calcular los cupos.'},
    {status:503,headers});
  const counts=new Map<string,number>();
  for(const use of uses||[])counts.set(use.period_id,(counts.get(use.period_id)||0)+1);
  const clients=new Map(choices.map(item=>[item.id,item.client_name]));
  const eligible=periods.map(period=>({
    fixedBookingId:period.fixed_booking_id,
    clientName:clients.get(period.fixed_booking_id)||'Cliente del abono',
    remaining:Math.max(0,Number(period.included_cuts)-(counts.get(period.id)||0)),
  })).filter(period=>period.remaining>0);
  return NextResponse.json({plans:eligible},{headers});
}

export async function POST(request:Request) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({error:'Solicitud no permitida.'},{status:403,headers});
  }
  const [admin,barber]=await Promise.all([requireAdminSession(),getBarberSession()]);
  if (!admin&&!barber) return NextResponse.json({error:'Sesión requerida.'},{status:401,headers});
  const body=await request.json().catch(()=>null);
  const appointmentId=String(body?.appointmentId||'');
  const fixedBookingId=String(body?.fixedBookingId||'');
  if (!isValidUUID(appointmentId)||!isValidUUID(fixedBookingId)||body?.verifiedInPerson!==true) {
    return NextResponse.json({error:'Verificá presencialmente la identidad del abonado.'},
      {status:400,headers});
  }
  const db=getSupabaseServer();
  // El barbero sólo modifica turnos de su sesión. Administración tiene acceso
  // al local, nunca a otro negocio ni a otros períodos.
  let lookup=db.from('appointments').select('id,barber_id,status')
    .eq('id',appointmentId).eq('shop_id',SHOP_UUID);
  if (!admin&&barber) lookup=lookup.eq('barber_id',barber.sub);
  const {data:apt,error:readError}=await lookup.maybeSingle();
  if (readError)return NextResponse.json({error:'No se pudo verificar el turno.'},{status:503,headers});
  if (!apt||apt.status!=='confirmado'){
    return NextResponse.json({error:'Este turno no está disponible para completarse.'},
      {status:409,headers});
  }
  const denied=await requireOpenCash();
  if(denied)return denied;
  const {data,error}=await db.rpc('complete_special_monthly_booking_13cut',{
    p_shop_id:SHOP_UUID,p_appointment_id:appointmentId,p_fixed_booking_id:fixedBookingId,
  });
  if(error){
    // No publicar errores SQL ni datos identificables en el navegador.
    if(error.code==='23514'||error.code==='23505') {
      return NextResponse.json({
        error:'No se pudo usar el abono. Comprobá titular, servicio incluido, pago de diciembre y cupos restantes.',
      },{status:409,headers});
    }
    console.error('No se pudo aplicar abono especial:',error.code);
    return NextResponse.json({error:'No se pudo confirmar el uso del abono.'},{status:503,headers});
  }
  if(!data)return NextResponse.json({error:'No se acreditó el uso de la mensualidad.'},
    {status:503,headers});
  return NextResponse.json({ok:true,appointmentId,usedId:data},{headers});
}
