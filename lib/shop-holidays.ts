// Cierres excepcionales confirmados para 13 CUT.
// Son garantías mínimas en el cliente aunque falle la consulta de feriados.
// La tabla public.shop_holidays permite incorporar más cierres sin desplegar.
export const CONFIRMED_CLOSED_DATES: Readonly<Record<string,string>> = Object.freeze({
  '2026-12-25': 'Navidad',
  '2027-01-01': 'Año Nuevo',
});

export function closedHolidayName(date: string | undefined, dynamic: Record<string,string> = {}): string | null {
  if (!date) return null;
  return CONFIRMED_CLOSED_DATES[date] || dynamic[date] || null;
}

export function withConfirmedClosures(dynamic: Record<string,string> = {}): Record<string,string> {
  return {...dynamic, ...CONFIRMED_CLOSED_DATES};
}
