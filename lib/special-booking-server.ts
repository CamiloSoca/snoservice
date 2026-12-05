import 'server-only';
import {getSupabaseServer, SHOP_UUID} from '@/lib/supabase-server';
import {
  allSpecialDates, canOfferSpecialSlot, isSpecialDate, pendingSpecialDays,
  specialPrice, THIRTEEN_CUT_ID, isBlockedSpecialService,
  type SpecialDate, type SpecialDayAvailability, type SpecialOffer,
} from '@/lib/december-specials';

// Solo se divulgan al público ventanas, servicios, duración y precios.
// Cualquier fallo del esquema, RPC o configuración deja la jornada cerrada.
// Ningún dato privado de la tabla de abonos/caja se consulta acá.
export async function readPublishedSpecialDays(): Promise<SpecialDayAvailability> {
  const pending = pendingSpecialDays();
  if (SHOP_UUID !== THIRTEEN_CUT_ID) return pending;
  try {
    const db = getSupabaseServer();
    const {data:activation,error:activationError}=await db
      .from('special_booking_activation')
      .select('enabled,contract_version,shop_id')
      .eq('shop_id',SHOP_UUID).maybeSingle();
    if (activationError || !activation || activation.enabled !== true ||
        activation.contract_version !== 1 || activation.shop_id !== THIRTEEN_CUT_ID) return pending;

    const {data:days,error:daysError} = await db
      .from('special_booking_days').select('service_date,published_at')
      .eq('shop_id',SHOP_UUID).in('service_date',allSpecialDates());
    if (daysError || !days) return pending;
    const approved = new Set(days.filter(day => Boolean(day.published_at)).map(day => day.service_date));
    const results = await Promise.all(allSpecialDates().filter(date => approved.has(date))
      .map(async date => {
        const {data,error}=await db.rpc('read_special_booking_offer',
          {p_shop_id:SHOP_UUID,p_date:date});
        if (error || !Array.isArray(data)) return {date,offers:[] as SpecialOffer[]};
        const offers:SpecialOffer[]=[];
        for (const row of data) {
          if (typeof row.barber_id!=='string' || typeof row.service_id!=='string') return {date,offers:[]};
          // No volver a publicar los servicios bloqueados, aunque exista configuración histórica.
          if (isBlockedSpecialService(row.service_id)) continue;
          const opensAt=String(row.opens_at||'').slice(0,5);
          const closesAt=String(row.closes_at||'').slice(0,5);
          const price=Number(row.quoted_price);
          const durationMinutes=Number(row.duration_minutes);
          const offer={barberId:row.barber_id,serviceId:row.service_id,opensAt,closesAt,
            price,durationMinutes};
          if (!canOfferSpecialSlot(date,offer,opensAt) &&
              // La ventana puede empezar fuera de una hora completa; el
              // lector público solamente publica ventanas útiles.
              ![...Array(24)].some((_,hour)=>canOfferSpecialSlot(
                date,offer,String(hour).padStart(2,'0')+':00'))) continue;
          // Las tarifas tienen que coincidir con las categorías verificadas
          // en el contrato de la BD. Cualquier desviación cierra esa fecha.
          const knownPrice=specialPrice(row.service_id,date,price);
          if (knownPrice === null || knownPrice !== price) return {date,offers:[]};
          offers.push(offer);
        }
        return {date,offers};
      }));
    for (const {date,offers} of results) {
      if (!isSpecialDate(date) || !offers.length) continue;
      // El 23/30 sólo se publica si hay ofertas de cuatro profesionales.
      if ((date==='2026-12-23'||date==='2026-12-30') &&
          new Set(offers.map(item=>item.barberId)).size!==4) continue;
      pending[date as SpecialDate]={state:'active',offers};
    }
  } catch {
    // La reserva regular del resto del calendario no depende de esta consulta.
  }
  return pending;
}
