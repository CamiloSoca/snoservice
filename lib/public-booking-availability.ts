import type {AppointmentItem} from '@/lib/booking-store';
import {pendingSpecialDays, type SpecialDayAvailability} from '@/lib/december-specials';

// El endpoint público contiene únicamente bloques ocupados, nunca PII.
export async function fetchPublicBookingAvailability(): Promise<{
  appointments: AppointmentItem[];
  specialDays: SpecialDayAvailability;
  holidays: Record<string,string>;
}> {
  const response=await fetch('/api/public/booking',{cache:'no-store',credentials:'same-origin'});
  if (!response.ok) throw new Error('No se pudo consultar disponibilidad');
  const body=await response.json();
  if (!Array.isArray(body.appointments)) throw new Error('Respuesta de agenda inválida');
  if (!body.holidays || typeof body.holidays !== 'object' || Array.isArray(body.holidays))
    throw new Error('Respuesta de feriados inválida');
  const holidays:Record<string,string>={};
  for (const [date,name] of Object.entries(body.holidays)) {
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(date) && typeof name==='string') holidays[date]=name;
  }
  const appointments:AppointmentItem[]=body.appointments.map((slot: {
    barberId:string; dateString:string; timeSlot:string;
    durationMinutes:number; status:AppointmentItem['status'];
  })=>({
    id:'',code:'',serviceId:'',serviceName:'',servicePrice:0,priceSnapshot:0,
    barberId:slot.barberId,barberName:'',dateString:slot.dateString,
    timeSlot:slot.timeSlot,durationMinutes:Number(slot.durationMinutes)||60,
    status:slot.status,clientName:'',clientPhone:'',clientEmail:'',
    clientNotes:'',createdAt:'',
  }));
  return {appointments,specialDays:body.specialDays||pendingSpecialDays(),holidays};
}
