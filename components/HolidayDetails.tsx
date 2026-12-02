'use client';

import {useId} from 'react';

// Sólo temporada navideña: al terminar no quedan adornos en otras campañas.
function isHolidaySeason():boolean {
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

export function HolidayCandyCane(){
  const patternId=useId();
  if(!isHolidaySeason())return null;
  return <div aria-hidden="true" className="holiday-candy">
    <svg viewBox="0 0 72 112" width="45" height="70" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id={patternId} width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
          <rect width="16" height="16" fill="#fff2df"/>
          <rect width="8" height="16" fill="#aa263a"/>
        </pattern>
      </defs>
      <path d="M22 99V32C22 11 56 11 56 32V39" stroke="#30120f" strokeWidth="22" strokeLinecap="round"/>
      <path d="M22 99V32C22 11 56 11 56 32V39" stroke="#e6c88f" strokeWidth="19" strokeLinecap="round"/>
      <path d="M22 99V32C22 11 56 11 56 32V39" stroke={`url(#${patternId})`} strokeWidth="16" strokeLinecap="round"/>
      <path d="M18 94V34C18 12 51 13 51 31" stroke="#fff" opacity=".24" strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
  </div>;
}

export function HolidayGalleryTrim(){
  if(!isHolidaySeason())return null;
  return <div aria-hidden="true" className="holiday-gallery-trim"/>;
}
