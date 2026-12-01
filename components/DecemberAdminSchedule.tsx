'use client';
import {useEffect,useState} from 'react';

type Day='2026-12-24'|'2026-12-31';
type Person={id:string;name:string;active:boolean};
type Window={barberId:string;opensAt:string;closesAt:string};
type ApiData={
  days:{service_date:string;published_at:string|null}[];
  windows:{service_date:string;barber_id:string;opens_at:string;closes_at:string}[];
  barbers:Person[];
};

const days:Day[]=['2026-12-24','2026-12-31'];
const nice=(day:Day)=>day==='2026-12-24'?'Jueves 24':'Jueves 31';
export default function DecemberAdminSchedule(){
 const [selected,setSelected]=useState<Day>('2026-12-24');
 const [people,setPeople]=useState<Person[]>([]);
 const [windows,setWindows]=useState<Record<Day,Window[]>>({
   '2026-12-24':[],'2026-12-31':[],
 });
 const [published,setPublished]=useState<Record<Day,boolean>>({
   '2026-12-24':false,'2026-12-31':false,
 });
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');

 const load=async()=>{
  const r=await fetch('/api/admin/special-days',{cache:'no-store'});
  const d:ApiData & {error?:string}=await r.json();
  if(!r.ok)throw new Error(d.error||'No se cargaron las jornadas.');
  setPeople(d.barbers);
  setWindows(Object.fromEntries(days.map(day=>[day,d.windows.filter(w=>w.service_date===day)
    .map(w=>({barberId:w.barber_id,opensAt:w.opens_at.slice(0,5),
      closesAt:w.closes_at.slice(0,5)}))])) as Record<Day,Window[]>);
  setPublished(Object.fromEntries(days.map(day=>[day,
    Boolean(d.days.find(item=>item.service_date===day)?.published_at)])) as Record<Day,boolean>);
 };
 useEffect(()=>{
  let live=true;
  const init=async()=>{try{await load();}catch(e){if(live)setError(e instanceof Error?e.message:'Error de conexión');}
    finally{if(live)setLoading(false);}};
  void init();return()=>{live=false};
 },[]);
 const entries=windows[selected];
 const change=(list:Window[])=>{setWindows(prev=>({...prev,[selected]:list}));setMessage('');};
 const toggle=(id:string,enabled:boolean)=>{
  change(enabled?[...entries,{barberId:id,opensAt:'07:00',closesAt:'17:00'}]
   :entries.filter(w=>w.barberId!==id));
 };
 const edit=(id:string,key:'opensAt'|'closesAt',value:string)=>
   change(entries.map(w=>w.barberId===id?{...w,[key]:value}:w));
 const save=async(publish:boolean)=>{
  setSaving(true);setError('');setMessage('');
  try{
   const r=await fetch('/api/admin/special-days',{
    method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({serviceDate:selected,windows:entries,published:publish}),
   });
   const d=await r.json();
   if(!r.ok||!d.ok)throw new Error(d.error||'No se guardó la jornada');
   setPublished(prev=>({...prev,[selected]:publish}));
   setMessage(publish?'Jornada publicada y guardada en Supabase.':'Borrador guardado sin abrir reservas.');
  }catch(e){setError(e instanceof Error?e.message:'No se pudo guardar');}
  finally{setSaving(false);}
 };
 return <div className="space-y-5">
   <div className="rounded-2xl border border-[#a27a56]/40 bg-[#211c1a] px-4 py-4">
     <p className="text-[10px] uppercase tracking-[0.2em] text-[#d4ab81]">Diciembre · horarios especiales</p>
     <p className="mt-2 text-sm leading-relaxed text-zinc-300">
       Los días 23 y 30 trabajan los cuatro profesionales de 07:00 a 23:59, con el último corte a las 23:00.
       El 24 y 31 podés confirmar acá los horarios reales de cada barbero.
     </p>
   </div>
   <div role="group" aria-label="Elegir jornada" className="grid grid-cols-2 gap-2">
    {days.map(day=><button type="button" key={day} onClick={()=>{setSelected(day);setMessage('');setError('');}}
     className={'rounded-xl border px-4 py-3 text-sm font-bold '+(selected===day?
      'border-[#ccac82] bg-[#352720] text-[#f5dec1]':'border-zinc-800 bg-zinc-900 text-zinc-300')}>
      {nice(day)} de diciembre
    </button>)}
   </div>
   <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
     <div className="flex items-center justify-between gap-2">
       <h2 className="text-base font-bold">{nice(selected)} · 07:00 a 17:00</h2>
       <span className={'rounded-full px-2 py-1 text-[10px] font-bold '+(published[selected]?
         'bg-emerald-500/15 text-emerald-300':'bg-zinc-800 text-zinc-300')}>
         {published[selected]?'Publicado':'Borrador'}
       </span>
     </div>
     <p className="mt-2 text-xs text-zinc-400">Activá solo a los que confirmaron que trabajan. Elegí apertura y cierre individual. Solo corte y corte con barba.</p>
     {loading?<p className="py-6 text-sm text-zinc-400">Cargando horarios...</p>:
      <div className="mt-4 space-y-3">
       {people.map(person=>{
         const item=entries.find(w=>w.barberId===person.id);
         return <div key={person.id} className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-3">
           <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
             <input type="checkbox" checked={Boolean(item)} disabled={saving}
               onChange={e=>toggle(person.id,e.target.checked)} className="accent-[#bc9267]"/>
             {person.name}
           </label>
           {item&&<div className="mt-3 grid grid-cols-2 gap-3">
             <label className="text-xs text-zinc-400">Entrada
               <input aria-label={'Entrada de '+person.name} type="time" value={item.opensAt}
                 onChange={e=>edit(person.id,'opensAt',e.target.value)}
                 disabled={saving} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-2 text-sm text-white"/>
             </label>
             <label className="text-xs text-zinc-400">Salida
               <input aria-label={'Salida de '+person.name} type="time" value={item.closesAt}
                 onChange={e=>edit(person.id,'closesAt',e.target.value)}
                 disabled={saving} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-2 text-sm text-white"/>
             </label>
           </div>}
         </div>;
       })}
      </div>}
   </div>
   {error&&<p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
   {message&&<p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p>}
   <div className="grid grid-cols-2 gap-3">
     <button type="button" disabled={loading||saving} onClick={()=>{void save(false);}}
       className="min-h-12 rounded-xl border border-zinc-700 px-3 py-3 text-sm font-semibold text-zinc-100 disabled:opacity-40">
       Guardar borrador
     </button>
     <button type="button" disabled={loading||saving||entries.length===0} onClick={()=>{void save(true);}}
       className="min-h-12 rounded-xl bg-[#bd996e] px-3 py-3 text-sm font-bold text-zinc-950 disabled:opacity-40">
       {saving?'Guardando...':'Publicar jornada'}
     </button>
   </div>
   <p className="text-xs leading-relaxed text-zinc-500">
     Si ya existen reservas, no se podrán cambiar los horarios sin resolver antes esos turnos.
   </p>
 </div>;
}
