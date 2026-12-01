const TIME_ZONE = 'America/Montevideo';
const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const SCHEDULE_KEYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

type BookingHours = {
  isOpen?: boolean;
  openTime?: string;
  closeTime?: string;
};

export type BusinessSchedule = Record<string, BookingHours>;

function businessParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return {year: value('year'), month: value('month'), day: value('day'),
    hour: value('hour'), minute: value('minute')};
}

function dayNumber(date: Date): number {
  const {year, month, day} = businessParts(date);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

function dateForDay(day: number): Date {
  return new Date(day * 86_400_000);
}

function labelForDay(date: Date): string {
  return `${DAY_NAMES[date.getUTCDay()]} ${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]}`;
}

function minutes(time: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

export function slotsOverlap(firstTime: string, firstDuration: number,
  secondTime: string, secondDuration: number): boolean {
  const first = minutes(firstTime);
  const second = minutes(secondTime);
  if (first === null || second === null || firstDuration <= 0 || secondDuration <= 0) return true;
  return first < second + secondDuration && second < first + firstDuration;
}

// Para nuevas reservas, cualquier solapamiento se rechaza en ambos sentidos.
// Las reservas anteriores conservan su horario: esta función solo consulta disponibilidad.
export function bookingIntervalsConflict(
  firstTime: string, firstDuration: number, secondTime: string, secondDuration: number,
): boolean {
  return slotsOverlap(firstTime, firstDuration, secondTime, secondDuration);
}

export function businessDayOptions(now = new Date(), count = 30) {
  const firstDay = dayNumber(now);
  return Array.from({length: count}, (_, offset) => {
    const date = dateForDay(firstDay + offset);
    return {serviceDate: date.toISOString().slice(0, 10), dateString: labelForDay(date), dayOfWeek: date.getUTCDay(),
      dayNumber: String(date.getUTCDate()), monthName: MONTH_NAMES[date.getUTCMonth()],
      dayName: DAY_NAMES[date.getUTCDay()]};
  });
}

type BookingTimeInput = {
  timeSlot: string;
  durationMinutes: number;
  now?: Date;
} & (
  {dateString: string; schedule: BusinessSchedule} |
  {serviceDate: string; hours: BookingHours | null}
);

export function validateBookingTime(input: BookingTimeInput): string | null {
  const now = input.now ?? new Date();
  const options = businessDayOptions(now);
  const option = 'serviceDate' in input
    ? options.find(day => day.serviceDate === input.serviceDate)
    : options.find(day => day.dateString === input.dateString);
  if (!option) return 'Elegí una fecha disponible dentro de los próximos 30 días.';
  const rule = 'hours' in input ? input.hours : input.schedule[SCHEDULE_KEYS[option.dayOfWeek]];
  if (!rule || rule.isOpen !== true) return 'El local está cerrado ese día.';
  const start = minutes(input.timeSlot);
  const open = minutes(rule.openTime || '');
  const close = minutes(rule.closeTime || '');
  const duration = input.durationMinutes;
  if (start === null || open === null || close === null || start % 60 !== 0 ||
      !Number.isInteger(duration) || duration < 15 || duration > 720 ||
      start < open || start >= close ||
      // Todos los servicios deben terminar dentro del horario del local/barbero.
      start + duration > close) {
    return 'El horario no está disponible dentro del horario del local.';
  }
  const today = businessParts(now);
  if (option.serviceDate === options[0]?.serviceDate &&
      start <= today.hour * 60 + today.minute) {
    return 'Ese horario ya comenzó o pasó.';
  }
  return null;
}

// date_string no guarda el año. Se resuelve desde created_at, cuando la
// reserva sólo podía hacerse dentro de los siguientes 30 días. Ante datos
// heredados ambiguos, se rechaza la transición para proteger el turno.
export function resolveAppointmentServiceDate(dateString: string, createdAt: string): string | null {
  const created = new Date(createdAt);
  if (!Number.isFinite(created.getTime())) return null;
  const firstDay = dayNumber(created);
  for (let offset = 0; offset <= 30; offset++) {
    const date = dateForDay(firstDay + offset);
    if (labelForDay(date) === dateString) return date.toISOString().slice(0, 10);
  }
  return null;
}

export function appointmentTimeState(input: {
  dateString: string;
  timeSlot: string;
  createdAt: string;
  now?: Date;
}): 'future' | 'started' | 'invalid' {
  const now = input.now ?? new Date();
  const start = minutes(input.timeSlot);
  if (start === null) return 'invalid';
  const serviceDate = resolveAppointmentServiceDate(input.dateString, input.createdAt);
  if (!serviceDate) return 'invalid';
  const today = dateForDay(dayNumber(now)).toISOString().slice(0, 10);
  if (serviceDate !== today) return serviceDate > today ? 'future' : 'started';
  const current = businessParts(now);
  return start > current.hour * 60 + current.minute ? 'future' : 'started';
}
