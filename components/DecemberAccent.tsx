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

  return <aside aria-label="Jornadas de diciembre 2026" className="december-specials december-specials--compact december-specials--booking">
    <div className="flex items-start gap-3">
      <CalendarCheck aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-[var(--december-mint)]" />
      <div className="min-w-0 flex-1">
        <p className="december-specials__eyebrow">Diciembre · 13 CUT</p>
        <p className="mt-1 text-sm font-bold leading-snug">Jornadas especiales</p>
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Días especiales: 23, 24, 30 y 31 de diciembre">
          {allSpecialDates().map(date => (
            <time key={date} dateTime={date} className="december-specials__date-pill">
              {date.slice(-2)} dic
            </time>
          ))}
        </div>
      </div>
    </div>
  </aside>;
}
