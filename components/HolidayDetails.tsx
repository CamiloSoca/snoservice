'use client';

// Sólo temporada navideña: al terminar no quedan adornos en otras campañas.
export function isHolidaySeason():boolean {
  const parts=new Intl.DateTimeFormat('en-US',{
    timeZone:'America/Montevideo',year:'numeric',month:'2-digit',day:'2-digit',
  }).formatToParts(new Date());
  const number=(part:string)=>Number(parts.find(item=>item.type===part)?.value||0);
  return (number('year')===2026 && number('month')===12) ||
    (number('year')===2027 && number('month')===1 && number('day')<=6);
}

export function HolidayOrnaments(){
  if(!isHolidaySeason())return null;
  return <div aria-hidden="true" className="holiday-ornaments">
    <span className="holiday-hanger holiday-hanger--one"><i className="holiday-ball holiday-ball--gold"/></span>
    <span className="holiday-hanger holiday-hanger--two"><i className="holiday-ball holiday-ball--wine"/></span>
    <span className="holiday-hanger holiday-hanger--three"><i className="holiday-ball holiday-ball--gold-small"/></span>
  </div>;
}

export function HolidayGalleryTrim(){
  if(!isHolidaySeason())return null;
  return <div aria-hidden="true" className="holiday-gallery-trim"/>;
}
