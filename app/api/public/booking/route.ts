import nodemailer from 'nodemailer';
import {buildBookingConfirmationEmail} from '@/lib/booking-email';
import { randomBytes } from 'crypto';
// app/api/public/booking/route.ts
import { NextResponse, after } from 'next/server';
import { getSupabaseServer, SHOP_UUID, SHOP_PREFIX } from '@/lib/supabase-server';
import {
  isSlotAvailable,
  isValidUUID,
  isValidUruguayanPhone,
  sanitizeInput,
  AppointmentItem,
  ServiceItem,
} from '@/lib/booking-store';
import {validateBookingTime, type BusinessSchedule} from '@/lib/appointment-rules';
import {suggestEmailCorrection} from '@/lib/email-validation';
import {resolvedHours} from '@/lib/weekly-hours';
import {businessDayOptions} from '@/lib/appointment-rules';
import {readPublishedSpecialDays} from '@/lib/special-booking-server';
import {specialDateForLabel, canOfferSpecialSlot, isBlockedSpecialService} from '@/lib/december-specials';
import {closedHolidayName, withConfirmedClosures} from '@/lib/shop-holidays';

// Los turnos se guardan como "Mié 21 Oct" (sin año), el mismo formato
// generado por buildRealOpenDays. La agenda publica muestra los siguientes
// 30 dias calendario: no tiene sentido consultar todo el historial.
function getVisibleBookingDates(): string[] {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Montevideo',
    day: '2-digit', month: '2-digit', year: 'numeric',
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value || 0);
  const utcDay = Date.UTC(part('year'), part('month') - 1, part('day'));
  const weekNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const dates: string[] = ['Hoy'];
  // Margen de 2 dias por diferencias de huso horario, 45 hacia adelante.
  for (let offset = -2; offset < 46; offset += 1) {
    const d = new Date(utcDay + offset * 86_400_000);
    dates.push(`${weekNames[d.getUTCDay()]} ${d.getUTCDate()} ${monthNames[d.getUTCMonth()]}`);
  }
  return dates;
}

export async function GET() {
  try {
    const supabase = getSupabaseServer();

    const startedAt = performance.now();
    // Consultas independientes: no encadenar los viajes a Supabase.
    // La disponibilidad sigue siendo privada, sin caché, y se valida al reservar.
    const [appointmentsResult, fixedResult, holidayResult, specialDays] = await Promise.all([
      supabase.from('appointments')
        .select('barber_id,date_string,time_slot,duration_minutes,status')
        .eq('shop_id', SHOP_UUID)
        .neq('status', 'cancelado')
        .in('date_string', getVisibleBookingDates()),
      supabase.from('fixed_bookings')
        .select('barber_id,weekday,time_slot,duration_minutes,start_date,end_date,skipped_dates')
        .eq('shop_id',SHOP_UUID).eq('active',true),
      supabase.from('shop_holidays')
        .select('holiday_date,name').eq('shop_id',SHOP_UUID).eq('is_closed',true),
      readPublishedSpecialDays(),
    ]);
    const {data,error} = appointmentsResult;
    const {data:fixed,error:fixedErr}=fixedResult;
    const {data:holidayRows,error:holidaysError}=holidayResult;

    if (error) {
      console.error('No se pudo consultar la disponibilidad:', error.code);
      return NextResponse.json(
        { error: 'No se pudo consultar la disponibilidad. Intentá nuevamente.' },
        { status: 500 }
      );
    }

    if(fixedErr)return NextResponse.json({error:'No se pudo consultar agenda fija.'},{status:503});
    if(holidaysError)return NextResponse.json({error:'No se pudieron consultar los feriados.'},{status:503});
    const holidays=withConfirmedClosures(Object.fromEntries(
      (holidayRows||[]).map(row=>[row.holiday_date,row.name])));
    const visibleDays=businessDayOptions(new Date(),30);
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Montevideo',
      year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const part=(kind:string)=>parts.find(p=>p.type===kind)?.value||'';
    const todayISO=part('year')+'-'+part('month')+'-'+part('day');
    const startUtc=Date.parse(todayISO+'T00:00:00Z');
    const fixedSlots=(fixed||[]).flatMap(f=>visibleDays.flatMap((day,index)=>{
      const iso=new Date(startUtc+index*86400000).toISOString().slice(0,10);
      return !holidays[iso] && specialDays[iso as keyof typeof specialDays]?.state !== 'active' &&
        f.weekday===day.dayOfWeek && iso>=f.start_date && (!f.end_date||iso<=f.end_date)
        && !(f.skipped_dates||[]).includes(iso)
        ? [{barberId:f.barber_id,dateString:day.dateString,timeSlot:f.time_slot,
            durationMinutes:f.duration_minutes,status:'confirmado'}] : [];
    }));
    // El navegador solo necesita intervalos ocupados, no una estructura
    // completa de turno con campos vacíos ni datos de clientes.
    const sanitizedSlots = (data || []).map((apt) => ({
      barberId: apt.barber_id,
      dateString: apt.date_string,
      timeSlot: apt.time_slot,
      durationMinutes: Number(apt.duration_minutes) || 60,
      status: apt.status || 'confirmado',
    }));

    return NextResponse.json({ appointments: [...sanitizedSlots,...fixedSlots], specialDays, holidays }, {
      headers: {'Cache-Control': 'private, no-store', 'Server-Timing': 'availability;dur='+ (performance.now()-startedAt).toFixed(1)},
    });
  } catch {
    return NextResponse.json(
      { error: 'No se pudo consultar la disponibilidad. Intentá nuevamente.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { serviceId, barberId, dateString, timeSlot, clientName, clientPhone, clientEmail, clientNotes } = body;

    if (!isValidUUID(serviceId) || !isValidUUID(barberId)) {
      return NextResponse.json({ error: 'Servicio o barbero inválido.' }, { status: 400 });
    }

    const cleanName = sanitizeInput(String(clientName || '')).slice(0, 80);
    const cleanPhone = sanitizeInput(String(clientPhone || '')).slice(0, 25);
    const cleanEmail = sanitizeInput(String(clientEmail || '')).slice(0, 100).toLowerCase();
    const cleanNotes = sanitizeInput(String(clientNotes || '')).slice(0, 300);
    const cleanDate = sanitizeInput(String(dateString || '')).slice(0, 30);
    const cleanTime = sanitizeInput(String(timeSlot || '')).slice(0, 10);

    if (cleanName.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return NextResponse.json(
        { error: 'Ingresá tu nombre y un correo electrónico válido.' },
        { status: 400 }
      );
    }

    const suggestedEmail = suggestEmailCorrection(cleanEmail);
    if (suggestedEmail) {
      return NextResponse.json({
        error: `Revisá el correo electrónico: ¿quisiste escribir ${suggestedEmail}?`,
      }, {status: 422});
    }

    if (!/^09[1-9][0-9]{6}$/.test(cleanPhone.replace(/\D/g, '')) ||
        !isValidUruguayanPhone(cleanPhone)) {
      return NextResponse.json({error: 'Ingresá un celular uruguayo válido (09X XXX XXX).'}, {status: 400});
    }

    if (!/^\d{2}:\d{2}$/.test(cleanTime) || !cleanDate) {
      return NextResponse.json({ error: 'Fecha u horario inválido.' }, { status: 400 });
    }

    const specialDate=specialDateForLabel(cleanDate);
    if (specialDate && isBlockedSpecialService(serviceId)) {
      return NextResponse.json({
        error:'No se aceptan nuevas reservas de mechas ni color los días 23, 24, 30 y 31 de diciembre. Elegí otra fecha.',
      },{status:409});
    }
    const supabase = getSupabaseServer();
    // Antes de consultar precios o guardar, rechazar feriados de la barbería.
    // La base vuelve a validar en la transacción de inserción.
    const requestedDay=businessDayOptions(new Date(),45)
      .find(day=>day.dateString===cleanDate);
    if(requestedDay?.serviceDate){
      const knownClosure=closedHolidayName(requestedDay.serviceDate);
      if(knownClosure)return NextResponse.json({error:'La barbería está cerrada por feriado: '+knownClosure+'. Elegí otro día.'},{status:409});
      const {data:holiday,error:holidayError}=await supabase.from('shop_holidays')
        .select('name').eq('shop_id',SHOP_UUID)
        .eq('holiday_date',requestedDay.serviceDate).eq('is_closed',true).maybeSingle();
      if(holidayError)return NextResponse.json({error:'No se pudo verificar si la barbería abre ese día.'},{status:503});
      if(holiday)return NextResponse.json({error:'La barbería está cerrada por feriado: '+holiday.name+'. Elegí otro día.'},{status:409});
    }

    const [{ data: serviceRow, error: srvErr }, { data: barberRow, error: brbErr },
      {data: shopRow, error: shopErr}] =
      await Promise.all([
        supabase
          .from('services')
          .select('id, name, price, duration_minutes, active')
          .eq('id', serviceId)
          .eq('shop_id', SHOP_UUID)
          .maybeSingle(),
        supabase
          .from('barbers')
          .select('id, name, service_ids, active, working_schedule')
          .eq('id', barberId)
          .eq('shop_id', SHOP_UUID)
          .maybeSingle(),
        supabase.from('shops').select('schedule,name,address').eq('id', SHOP_UUID).maybeSingle(),
      ]);

    if (shopErr || !shopRow?.schedule) {
      return NextResponse.json({error: 'No se pudo verificar el horario del local.'}, {status: 503});
    }

    if (srvErr || !serviceRow || !serviceRow.active) {
      return NextResponse.json(
        { error: 'El servicio seleccionado no está disponible.' },
        { status: 400 }
      );
    }

    if (brbErr || !barberRow || !barberRow.active) {
      return NextResponse.json(
        { error: 'El barbero seleccionado no está disponible.' },
        { status: 400 }
      );
    }

    const barberServiceIds: string[] = Array.isArray(barberRow.service_ids)
      ? barberRow.service_ids
      : [];
    if (barberServiceIds.length > 0 && !barberServiceIds.includes(serviceRow.id)) {
      return NextResponse.json(
        { error: 'Este barbero no realiza el servicio seleccionado.' },
        { status: 400 }
      );
    }

    const realDuration = Number(serviceRow.duration_minutes) || 60;
    const specialDays=specialDate?await readPublishedSpecialDays():null;
    const dayState=specialDate?specialDays?.[specialDate]:null;
    const specialOffer=dayState?.state==='active'?
      dayState.offers.find(offer=>offer.barberId===barberRow.id && offer.serviceId===serviceRow.id):null;
    if (specialDate && (!specialOffer || specialOffer.durationMinutes!==realDuration ||
        !canOfferSpecialSlot(specialDate,specialOffer,cleanTime))) {
      return NextResponse.json({error:'El servicio o la hora no está habilitado para esta jornada especial.'},{status:409});
    }
    const realPrice=specialOffer?.price ?? (Number(serviceRow.price) || 0);
    // Nunca permitir que la regla semanal vuelva a rechazar la excepción
    // explícita de las 23:00 ni que permita un servicio prohibido.
    if (!specialDate) {
      const timeError = validateBookingTime({
        dateString: cleanDate,timeSlot: cleanTime,durationMinutes: realDuration,
        schedule: resolvedHours(shopRow.schedule as BusinessSchedule,barberRow.working_schedule),
      });
      if (timeError) return NextResponse.json({error:timeError},{status:400});
    }

    const { data: existingRows, error: aptErr } = await supabase
      .from('appointments')
      .select('id, barber_id, service_id, date_string, time_slot, duration_minutes, status, created_at')
      .eq('shop_id', SHOP_UUID)
      .eq('barber_id', barberRow.id)
      .eq('date_string', cleanDate)
      .neq('status', 'cancelado');

    if (aptErr) {
      return NextResponse.json({ error: 'Error verificando disponibilidad.' }, { status: 500 });
    }

    const existingMapped: AppointmentItem[] = (existingRows || []).map((r) => ({
      id: r.id,
      code: '',
      serviceId: r.service_id,
      serviceName: '',
      servicePrice: 0,
      durationMinutes: Number(r.duration_minutes) || 60,
      barberId: r.barber_id,
      barberName: '',
      dateString: r.date_string,
      timeSlot: r.time_slot,
      clientName: '',
      clientPhone: '',
      clientEmail: '',
      status: r.status || 'confirmado',
      createdAt: r.created_at,
    }));

    const available = isSlotAvailable({
      candidateTime: cleanTime,
      serviceDurationMinutes: realDuration,
      barberId: barberRow.id,
      dateString: cleanDate,
      existingAppointments: existingMapped,
      allServices: [
        {
          id: serviceRow.id,
          name: serviceRow.name,
          price: realPrice,
          durationMinutes: realDuration,
          description: '',
          active: true,
        } as ServiceItem,
      ],
    });

    if (!available) {
      return NextResponse.json(
        {
          error:
            'Este horario acaba de ser ocupado o no cuenta con tiempo suficiente para la duración del servicio elegido. Por favor elegí otro horario.',
        },
        { status: 409 }
      );
    }

    const randomCode = `${SHOP_PREFIX}-` + randomBytes(8).toString('hex').toUpperCase();

    const insertPayload: Record<string, any> = {
      shop_id: SHOP_UUID,
      code: randomCode,
      service_id: serviceRow.id,
      barber_id: barberRow.id,
      date_string: cleanDate,
      time_slot: cleanTime,
      duration_minutes: realDuration,
      client_name: cleanName,
      client_phone: cleanPhone,
      client_email: cleanEmail,
      client_notes: cleanNotes,
      price_snapshot: realPrice,
      status: 'confirmado',
    };

    // El RPC valida precios, fechas, solapes y titularidad de servicio
    // bajo una sola transacción. Nunca insertar fechas especiales por REST.
    const { data: insertedRaw, error: insertErr } = specialDate
      ? await supabase.rpc('create_special_booking_13cut',{
          p_shop_id:SHOP_UUID,p_service_date:specialDate,p_service_id:serviceRow.id,
          p_barber_id:barberRow.id,p_time_slot:cleanTime,p_client_name:cleanName,
          p_client_phone:cleanPhone,p_client_email:cleanEmail,p_client_notes:cleanNotes,
        }).single()
      : await supabase.from('appointments').insert([insertPayload])
          .select('id,code,created_at').single();

    const inserted = insertedRaw as {id:string;code:string;created_at:string} | null;

    if (insertErr?.code === '23514' && insertErr.message?.includes('cerrada por feriado')) {
      return NextResponse.json({error:'La barbería está cerrada por feriado. Elegí otra fecha.'},{status:409});
    }
    if (insertErr?.code === '23505' || insertErr?.code === '23P01') {
      // La restricción SQL es la última defensa contra reservas simultáneas.
      return NextResponse.json(
        {error: 'Este horario acaba de ocuparse. Elegí otro horario.'},
        {status: 409}
      );
    }
    if (insertErr?.code === '23514' &&
        insertErr.message?.includes('Este celular ya tiene un turno activo ese día')) {
      // Un turno ya atendido no bloquea futuras reservas. Sólo queda bloqueado
      // cuando existe otra reserva CONFIRMADA con ese celular y esa fecha.
      return NextResponse.json({
        error: 'Ya tenés una reserva pendiente para ese día con este celular. Podés elegir otra fecha o cancelar la reserva anterior.',
      }, {status: 422});
    }
    if (insertErr || !inserted) {
      // Nunca mostrar excepciones crudas de la base ni datos del cliente.
      console.error('No se pudo insertar el turno:', insertErr?.code);
      return NextResponse.json(
        { error: 'No se pudo guardar el turno. Intentá nuevamente.' },
        { status: 400 }
      );
    }

    const confirmed: AppointmentItem = {
      id: inserted.id,
      code: inserted.code || randomCode,
      serviceId: serviceRow.id,
      serviceName: serviceRow.name,
      servicePrice: realPrice,
      priceSnapshot: realPrice,
      durationMinutes: realDuration,
      barberId: barberRow.id,
      barberName: barberRow.name,
      dateString: cleanDate,
      timeSlot: cleanTime,
      clientName: cleanName,
      clientPhone: cleanPhone,
      clientEmail: cleanEmail, // 👈 Incluido obligatoriamente
      clientNotes: cleanNotes,
      status: 'confirmado',
      createdAt: inserted.created_at || new Date().toISOString(),
    };

    // Registrar el resultado real del intento de email (sin datos personales ni claves).
    // El envío sigue fuera de la respuesta HTTP: la reserva es válida aunque SMTP falle.
    after(async () => {
      const recordStatus = async (action: string, category = '') => {
        try {
          const {error} = await getSupabaseServer().from('audit_logs').insert({
            shop_id: SHOP_UUID,
            action,
            details: category ? confirmed.id + ':' + category : confirmed.id,
          });
          if (error) console.error('No se pudo auditar el correo de reserva:', error.code);
        } catch {
          console.error('No se pudo auditar el correo de reserva.');
        }
      };

      if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
        await recordStatus('BOOKING_EMAIL_UNCONFIGURED');
        console.error('Correo de reservas sin SMTP_USER/SMTP_PASS configurados.');
        return;
      }
      try {
        await recordStatus('BOOKING_EMAIL_ATTEMPT');
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST || 'smtp.zoho.com',
          port: Number(process.env.SMTP_PORT) || 465,
          secure: Number(process.env.SMTP_PORT || 465) === 465,
          connectionTimeout: 5000,
          greetingTimeout: 5000,
          socketTimeout: 10000,
          auth: {user: process.env.SMTP_USER, pass: process.env.SMTP_PASS},
        });
        const email = buildBookingConfirmationEmail({
          clientName: cleanName,
          barberName: barberRow.name,
          serviceName: serviceRow.name,
          dateString: cleanDate,
          timeSlot: cleanTime,
          durationMinutes: realDuration,
          price: realPrice,
          code: confirmed.code,
          shopName: shopRow.name || "13'Cut",
          shopAddress: shopRow.address || '',
        });
        const receipt = await transporter.sendMail({
          from: process.env.SMTP_USER,
          to: cleanEmail,
          subject: email.subject,
          html: email.html,
          text: email.text,
        });
        // Aceptado por SMTP no equivale a entregado en la bandeja del destinatario.
        if (receipt.accepted?.some((address: string) => address.toLowerCase() === cleanEmail)) {
          await recordStatus('BOOKING_EMAIL_ACCEPTED');
        } else {
          await recordStatus('BOOKING_EMAIL_REJECTED');
          console.error('Servidor SMTP no aceptó el destinatario del correo de reserva.');
        }
      } catch (mailError) {
        const code = typeof mailError === 'object' && mailError !== null && 'code' in mailError
          ? String(mailError.code).toUpperCase() : '';
        const category = ['EAUTH','ECONNECTION','ETIMEDOUT','ESOCKET','EENVELOPE','EMESSAGE'].includes(code)
          ? code : 'OTHER';
        await recordStatus('BOOKING_EMAIL_FAILED', category);
        console.error('Falló el correo de confirmación de reserva:', category);
      }
    });

    return NextResponse.json({ appointment: confirmed }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'No se pudo procesar la reserva. Intentá nuevamente.' },
      { status: 500 }
    );
  }
}
