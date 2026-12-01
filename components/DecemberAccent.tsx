'use client';

// Acento estacional ligero: ningún fondo nuevo, imagen pesada o animación.
// Fuera de diciembre 2026 no cambia la estética del sitio.
export default function DecemberAccent({compact=false}:{compact?:boolean}) {
  const parts=new Intl.DateTimeFormat('en-US',{
    timeZone:'America/Montevideo',year:'numeric',month:'2-digit',
  }).formatToParts(new Date());
  const get=(key:string)=>parts.find(p=>p.type===key)?.value;
  if (get('year')!=='2026' || get('month')!=='12') return null;
  return <aside aria-label="Jornadas de diciembre 2026" className={
    'relative overflow-hidden rounded-2xl border border-[#947053]/45 bg-[#231b1b] text-zinc-100 '+ 
    (compact?'px-4 py-3':'px-5 py-4 sm:px-6')
  }>
    <div aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[#bd9266]"/>
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#bd9266]/45 text-sm text-[#d9b48b]">✦</span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#d9b48b]">Diciembre · 13 CUT</p>
        <p className="mt-0.5 text-sm font-semibold leading-snug">{compact?
          'Jornadas especiales: 23, 24, 30 y 31':'Un fin de año con horarios especiales'}</p>
        {!compact && <p className="mt-1 text-xs leading-relaxed text-zinc-400">23, 24, 30 y 31 de diciembre · consultá los horarios disponibles al reservar</p>}
      </div>
    </div>
  </aside>;
}
