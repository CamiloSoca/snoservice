// Única definición comercial para las cuatro jornadas de diciembre de 2026.
// La existencia de una fecha aquí NO activa reservas: la BD debe publicar
// la jornada y su contrato transaccional de escritura antes de abrirla.
export const THIRTEEN_CUT_ID = '11111111-1111-1111-1111-111111111113';

export const SPECIAL_DECEMBER_DAYS = {
  '2026-12-23': {opensAt: '07:00', closesAt: '23:59', cutsOnly: false},
  '2026-12-24': {opensAt: '07:00', closesAt: '17:00', cutsOnly: true},
  '2026-12-30': {opensAt: '07:00', closesAt: '23:59', cutsOnly: false},
  '2026-12-31': {opensAt: '07:00', closesAt: '17:00', cutsOnly: true},
} as const;

// IDs verificadas contra el catálogo de producción; nunca comparar nombres.
export const CUT_SERVICE_ID = '94455fac-f8c6-41de-9dbd-41de989fe771';
export const CUT_BEARD_SERVICE_ID = 'b160b6e7-6647-412b-bd81-53bde6d44604';
// IDs del catálogo de 13 CUT: durante las cuatro jornadas se bloquean
// NUEVAS reservas de color y mechas; las existentes quedan intactas.
export const MECHAS_SERVICE_ID = 'be6f9b84-4618-43f4-b45f-5e6533b4e46c';
export const COLOR_GLOBAL_SERVICE_ID = 'b1c46868-ca43-49ff-a6a2-3f300799015d';
export const isBlockedSpecialService = (serviceId: string): boolean =>
  serviceId === MECHAS_SERVICE_ID || serviceId === COLOR_GLOBAL_SERVICE_ID;


export type SpecialDate = keyof typeof SPECIAL_DECEMBER_DAYS;
export type SpecialOffer = {
  barberId: string;
  serviceId: string;
  opensAt: string;
  closesAt: string;
  price: number;
  durationMinutes: number;
};
export type SpecialDayStatus =
  | {state: 'pending'; offers: []}
  | {state: 'active'; offers: SpecialOffer[]};
export type SpecialDayAvailability = Record<SpecialDate, SpecialDayStatus>;

const dates = Object.keys(SPECIAL_DECEMBER_DAYS) as SpecialDate[];
export const allSpecialDates = (): SpecialDate[] => [...dates];
export function isSpecialDate(date: string, shopId: string = THIRTEEN_CUT_ID): date is SpecialDate {
  return shopId === THIRTEEN_CUT_ID && Object.prototype.hasOwnProperty.call(SPECIAL_DECEMBER_DAYS, date);
}
export function specialDateForLabel(dateString: string, now: Date = new Date()): SpecialDate | null {
  // Las etiquetas de reserva no guardan año. Buscar únicamente dentro del
  // horizonte que la API ya valida, y nunca interpretar una etiqueta suelta.
  const local = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Montevideo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const val = (kind: string) => Number(local.find(part => part.type === kind)?.value);
  const today = Date.UTC(val('year'), val('month')-1, val('day'));
  const week = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const month = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  // Reconocer también el 31/12 desde el 1.º, aunque quede fuera de los 30 días comunes.
  for (let i=0; i<45; i++) {
    const date = new Date(today+i*86400000);
    const label = week[date.getUTCDay()]+' '+date.getUTCDate()+' '+month[date.getUTCMonth()];
    const iso = date.toISOString().slice(0,10);
    if (label === dateString) return isSpecialDate(iso) ? iso : null;
  }
  return null;
}
function minute(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return +value.slice(0,2)*60 + +value.slice(3);
}
export function specialPrice(serviceId: string, date: SpecialDate, habitualPrice: number): number | null {
  if (!Number.isFinite(habitualPrice) || habitualPrice < 0) return null;
  if (isBlockedSpecialService(serviceId)) return null;
  if (serviceId === CUT_SERVICE_ID) return 500;
  if (serviceId === CUT_BEARD_SERVICE_ID) return 600;
  return SPECIAL_DECEMBER_DAYS[date].cutsOnly ? null : habitualPrice;
}
export function canOfferSpecialSlot(date: SpecialDate, offer: SpecialOffer, startTime: string): boolean {
  const spec = SPECIAL_DECEMBER_DAYS[date];
  if (isBlockedSpecialService(offer.serviceId)) return false;
  const start = minute(startTime);
  const first = minute(offer.opensAt), last = minute(offer.closesAt);
  const globalStart = minute(spec.opensAt), globalClose = minute(spec.closesAt);
  if (start === null || first === null || last === null || globalStart === null || globalClose === null) return false;
  if (start % 60 !== 0 || !Number.isInteger(offer.durationMinutes) ||
      offer.durationMinutes < 15 || offer.durationMinutes > 720 ||
      !Number.isFinite(offer.price) || offer.price < 0) return false;
  // Excepción de cierre: los días 23/30 un corte de 60 minutos
  // puede comenzar a las 23:00 y terminar a las 00:00 del día siguiente.
  // No cambia el horario comercial (23:59) ni habilita otros servicios
  // después del cierre, ni concede tolerancia los días 24/31.
  const lastHourCut = (date === '2026-12-23' || date === '2026-12-30') &&
    spec.closesAt === '23:59' && offer.closesAt === '23:59' &&
    startTime === '23:00' && offer.durationMinutes === 60 &&
    (offer.serviceId === CUT_SERVICE_ID || offer.serviceId === CUT_BEARD_SERVICE_ID);
  if (first < globalStart || last > globalClose || first >= last || start < first ||
      (start + offer.durationMinutes > last && !lastHourCut) || start >= last) return false;
  if (spec.cutsOnly && offer.serviceId !== CUT_SERVICE_ID && offer.serviceId !== CUT_BEARD_SERVICE_ID) return false;
  return true;
}
// La grilla de jornadas especiales se deriva de la OFERTA publicada, no del
// horario semanal: así 23:00 queda disponible para cortes (23/30) y 16:00
// para cortes (24/31). Servicios largos no muestran horas imposibles.
export function specialSlotsForOffer(date: SpecialDate, offer: SpecialOffer | null) {
  const morning: string[]=[];
  const afternoon: string[]=[];
  if (!offer) return {morning,afternoon};
  for (let hour=0; hour<24; hour++) {
    const time=String(hour).padStart(2,'0')+':00';
    if (!canOfferSpecialSlot(date,offer,time)) continue;
    if (hour<13) morning.push(time);
    else afternoon.push(time);
  }
  return {morning,afternoon};
}

export function pendingSpecialDays(): SpecialDayAvailability {
  return Object.fromEntries(dates.map(date => [date, {state: 'pending', offers: []}])) as SpecialDayAvailability;
}
