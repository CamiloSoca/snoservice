import {NextResponse} from 'next/server';
import {getSupabaseServer,SHOP_UUID} from '@/lib/supabase-server';
import {requireAdminSession,verifyCsrfOrigin} from '@/lib/session';

const headers={'Cache-Control':'private, no-store'};
const special=['2026-12-23','2026-12-24','2026-12-30','2026-12-31'];
export async function GET(){
 if(!await requireAdminSession())return NextResponse.json({error:'Sesión requerida'},{status:401,headers});
 const db=getSupabaseServer();
 const [days,windows,barbers]=await Promise.all([
   db.from('special_booking_days').select('service_date,published_at,opens_at,closes_at')
     .eq('shop_id',SHOP_UUID).order('service_date'),
   db.from('special_booking_barbers').select('service_date,barber_id,opens_at,closes_at')
     .eq('shop_id',SHOP_UUID).order('service_date'),
   db.from('barbers').select('id,name,active').eq('shop_id',SHOP_UUID).eq('active',true),
 ]);
 if(days.error||windows.error||barbers.error)return NextResponse.json({
   error:'No se pudo cargar la configuración de jornadas. Verificá la migración SQL.',
 },{status:503,headers});
 return NextResponse.json({days:days.data||[],windows:windows.data||[],barbers:barbers.data||[]},{headers});
}
export async function POST(request:Request){
 if(!verifyCsrfOrigin(request))return NextResponse.json({error:'Origen no permitido'},
   {status:403,headers});
 if(!await requireAdminSession())return NextResponse.json({error:'Administración requerida'},
   {status:401,headers});
 const body=await request.json().catch(()=>null);
 const day=String(body?.serviceDate||'');
 const windows=body?.windows;
 const published=body?.published;
 if(!['2026-12-24','2026-12-31'].includes(day)||
   !Array.isArray(windows)||windows.length>4||typeof published!=='boolean') {
   return NextResponse.json({error:'Día o formato de horarios inválido.'},{status:400,headers});
 }
 const ids=new Set<string>();
 for(const window of windows){
   const barberId=String(window?.barberId||'');
   const start=String(window?.opensAt||'');
   const end=String(window?.closesAt||'');
   if(ids.has(barberId)||!/^[0-9a-f-]{36}$/i.test(barberId)||
       !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||
       !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||
       start<'07:00'||end>'17:00'||end<=start){
     return NextResponse.json({error:'Revisá los horarios individuales.'},{status:400,headers});
   }
   ids.add(barberId);
 }
 const db=getSupabaseServer();
 const {data,error}=await db.rpc('configure_special_day_13cut',{
   p_shop_id:SHOP_UUID,p_service_date:day,
   p_windows:windows,p_publish:published,
 });
 if(error||!data){
   console.warn('No se pudo configurar jornada especial:',error?.code);
   return NextResponse.json({error:'No se guardó. Comprobá horarios, profesionales y reservas existentes.'},
     {status:409,headers});
 }
 return NextResponse.json({ok:true,serviceDate:day,published},{headers});
}
