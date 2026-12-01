import {NextResponse} from 'next/server';
import {getSupabaseServer,SHOP_UUID} from '@/lib/supabase-server';
import {requireAdminSession,getBarberSession,verifyCsrfOrigin} from '@/lib/session';
import {isValidUUID} from '@/lib/booking-store';
import {requireOpenCash} from '@/lib/cash-guard';

const headers={'Cache-Control':'private, no-store'};

export async function POST(request:Request) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({error:'Solicitud no permitida.'},{status:403,headers});
  }
  const [admin,barber]=await Promise.all([requireAdminSession(),getBarberSession()]);
  if (!admin&&!barber) return NextResponse.json({error:'Sesión requerida.'},{status:401,headers});
  const body=await request.json().catch(()=>null);
  const appointmentId=String(body?.appointmentId||'');
  if (!isValidUUID(appointmentId)||body?.verifiedInPerson!==true) {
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
    p_shop_id:SHOP_UUID,p_appointment_id:appointmentId,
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
