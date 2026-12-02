'use client';
import Link from 'next/link';
import {ArrowRight, CalendarCheck} from 'lucide-react';
import {allSpecialDates, SPECIAL_DECEMBER_DAYS} from '@/lib/december-specials';

export function DecemberSpecialsCard() {
  return (
    <section aria-label="Jornadas especiales de diciembre" className="december-specials">
      <div className="december-specials__art" aria-hidden="true" />
      <div className="december-specials__intro">
        <p className="december-specials__eyebrow">
          <CalendarCheck aria-hidden="true" size={20} />
          Jornadas especiales
        </p>
        <h2 className="december-specials__title">
          Prepará tu corte <em>para las fiestas</em>
        </h2>
        <p className="december-specials__description">
          Horarios extendidos y precios especiales en fechas clave.
        </p>
      </div>
      <nav aria-label="Reservar jornadas especiales" className="december-specials__dates">
        {allSpecialDates().map(date => {
          const {opensAt, closesAt} = SPECIAL_DECEMBER_DAYS[date];
          // La última hora del 23 y del 30 termina a medianoche.
          const displayClose = closesAt === '23:59' ? '24:00' : closesAt;

          return (
            <Link key={date} href={`/agendar?fecha=${date}`} prefetch={false} className="december-specials__date">
              <CalendarCheck aria-hidden="true" size={18} />
              <time dateTime={date} className="december-specials__day">{date.slice(-2)} dic</time>
              <span className="december-specials__hours">{opensAt} a {displayClose}</span>
              <span className="december-specials__price">Precios especiales</span>
              <ArrowRight aria-hidden="true" size={17} />
            </Link>
          );
        })}
      </nav>
    </section>
  );
}

export default function DecemberAccent({compact=false}:{compact?:boolean}) {
  const parts=new Intl.DateTimeFormat('en-US',{
    timeZone:'America/Montevideo',year:'numeric',month:'2-digit',
  }).formatToParts(new Date());
  const get=(key:string)=>parts.find(p=>p.type===key)?.value;
  if (get('year')!=='2026' || get('month')!=='12') return null;
  if (!compact) return <DecemberSpecialsCard />;

  return <aside aria-label="Jornadas de diciembre 2026" className="relative overflow-hidden rounded-2xl border border-[#947053]/45 bg-[#231b1b] px-4 py-3 text-zinc-100">
    <div aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[#bd9266]"/>
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#bd9266]/45 text-sm text-[#d9b48b]">✦</span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#d9b48b]">Diciembre · 13 CUT</p>
        <p className="mt-0.5 text-sm font-semibold leading-snug">Jornadas especiales: 23, 24, 30 y 31</p>
      </div>
    </div>
  </aside>;
}
