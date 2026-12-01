'use client';

import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {CheckCircle2, Clock3, Mail, MessageCircle, Phone, Scissors, X, XCircle} from 'lucide-react';
import type {AppointmentItem} from '@/lib/booking-store';
import {appointmentTimeState} from '@/lib/appointment-rules';
import {customerWhatsAppLink} from '@/lib/customer-contact';
import type {OnSitePaymentMethod} from '@/lib/payment-method';
import {CUT_SERVICE_ID,CUT_BEARD_SERVICE_ID,specialDateForLabel} from '@/lib/december-specials';

export type AppointmentActionResult = {
  ok: boolean;
  error?: string;
  cancellationEmailStatus?: string;
};

interface Props {
  appointment: AppointmentItem;
  canComplete: boolean;
  getWhatsAppLink?: (appointment: AppointmentItem) => string | null;
  onComplete: (appointment: AppointmentItem, method: OnSitePaymentMethod|null) => Promise<AppointmentActionResult>;
  onCancel: (appointment: AppointmentItem) => Promise<AppointmentActionResult>;
  onSuccess: (message: string) => void;
  onClose: () => void;
}

function notificationMessage(status: string | undefined) {
  switch (status) {
    case 'accepted':
      return 'El correo de cancelación fue aceptado por el servidor de correo.';
    case 'missing_recipient':
      return 'La reserva no tiene un correo válido: contactá al cliente manualmente.';
    case 'unconfigured':
      return 'El correo automático no está configurado: avisá al cliente manualmente.';
    default:
      return 'El turno se canceló, pero el correo no pudo enviarse. Contactá al cliente manualmente.';
  }
}

export default function AppointmentDetailModal({
  appointment, canComplete, getWhatsAppLink, onComplete, onCancel, onSuccess, onClose,
}: Props) {
  const [mounted, setMounted] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<OnSitePaymentMethod | null>(null);
  const [confirmedIdentity,setConfirmedIdentity]=useState(false);
  const [planOptions,setPlanOptions]=useState<Array<{fixedBookingId:string;clientName:string;remaining:number}>>([]);
  const [selectedPlan,setSelectedPlan]=useState('');
  const [plansVisible,setPlansVisible]=useState(false);
  const [plansBusy,setPlansBusy]=useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!mounted) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mounted, busy, onClose]);

  const timeState = appointmentTimeState(appointment);
  const courtesy=appointment.isFixed===true&&appointment.isCourtesy===true;
  const completeAllowed = appointment.status === 'confirmado' && (canComplete||courtesy) && timeState === 'started';
  const cancelAllowed = !appointment.isFixed && appointment.status === 'confirmado' && timeState === 'future';
  const prepaid=appointment.isFixed===true&&appointment.fixedSubscription?.eligible===true;
  const monthlyPaymentDue=appointment.fixedSubscription?.paymentDue===true;
  const specialMonthlyEligible=!appointment.isFixed &&
    (appointment.serviceId===CUT_SERVICE_ID||appointment.serviceId===CUT_BEARD_SERVICE_ID) &&
    Boolean(specialDateForLabel(appointment.dateString,new Date(appointment.createdAt)));
  const whatsappLink = getWhatsAppLink?.(appointment)
    || customerWhatsAppLink(appointment.clientPhone, appointment.clientName, "13'Cut");
  const formattedPrice = new Intl.NumberFormat('es-UY', {
    style: 'currency', currency: 'UYU', maximumFractionDigits: 0,
  }).format(Number(appointment.priceSnapshot ?? appointment.servicePrice ?? 0));
  const phone = appointment.clientPhone?.trim() || '';
  const email = appointment.clientEmail?.trim() || '';

  async function perform(action: 'complete' | 'cancel') {
    if (busy) return;
    if (action === 'complete' && (!completeAllowed || (!paymentMethod&&!prepaid&&!courtesy))) {
      setError('Seleccioná cómo pagó el cliente: efectivo o transferencia.');
      return;
    }
    if (action === 'cancel' && !cancelAllowed) return;
    setError('');
    setBusy(true);
    try {
      const result = action === 'complete'
        ? await onComplete(appointment, paymentMethod) : await onCancel(appointment);
      if (!result.ok) {
        setError(result.error || 'No se pudo actualizar el turno. Intentá nuevamente.');
        return;
      }
      if (action === 'cancel') {
        onSuccess('Horario liberado. ' + notificationMessage(result.cancellationEmailStatus));
      } else {
        onSuccess(courtesy?'Cortesía completada. Se contó un servicio sin generar cobro ni comisión.':prepaid?'Corte descontado del abono. No se generará otro cobro.':'Turno completado. El importe y las comisiones quedaron registrados en la caja abierta.');
      }
      onClose();
    } catch {
      setError('Hubo un problema al actualizar el turno. Revisá la agenda antes de reintentar.');
    } finally {
      setBusy(false);
    }
  }

  async function loadMonthlyPlans() {
    if(plansBusy)return;
    setPlansBusy(true);setError('');
    try {
      const response=await fetch(
        '/api/barber/special-monthly?appointmentId='+encodeURIComponent(appointment.id),
        {cache:'no-store',credentials:'same-origin'},
      );
      const result=await response.json().catch(()=>null);
      if(!response.ok||!Array.isArray(result?.plans)) {
        throw new Error(result?.error||'No se pudieron consultar mensualidades.');
      }
      setPlanOptions(result.plans);
      setSelectedPlan('');
      setPlansVisible(true);
    } catch(error) {
      setError(error instanceof Error?error.message:'No se pudieron consultar los abonos.');
    }finally{setPlansBusy(false);}
  }

  async function redeemMonthlyCut() {
    if(busy||!specialMonthlyEligible||!completeAllowed||!confirmedIdentity||!selectedPlan)return;
    setBusy(true);setError('');
    try {
      const response=await fetch('/api/barber/special-monthly',{
        method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({appointmentId:appointment.id,fixedBookingId:selectedPlan,verifiedInPerson:true}),
      });
      const result=await response.json().catch(()=>null);
      if(!response.ok||!result?.ok){
        setError(result?.error||'No se pudo descontar el corte del abono.');
        return;
      }
      onSuccess('Corte cubierto por la mensualidad de diciembre. No se registró otro cobro ni comisión.');
      onClose();
    }catch{
      setError('No se pudo verificar la mensualidad. Revisá la agenda antes de reintentar.');
    }finally{setBusy(false);}
  }

  if (!mounted) return null;

  // Portal fuera del calendario: ni el overflow-hidden del panel ni
  // la barra móvil de z-50 pueden recortar o tapar este detalle.
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-6"
      aria-label="Detalle del turno">
      <button type="button" onClick={() => {if (!busy) onClose();}}
        className="absolute inset-0 bg-black/85 backdrop-blur-sm"
        aria-label="Cerrar detalle del turno" disabled={busy} />
      <div role="dialog" aria-modal="true" aria-labelledby="appointment-detail-title"
        className="relative z-[121] flex max-h-[calc(100dvh-16px)] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] border border-zinc-700 bg-zinc-950 shadow-2xl sm:max-h-[88dvh] sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-400">Detalle de la reserva</p>
            <h2 id="appointment-detail-title" className="mt-1 truncate text-xl font-extrabold text-white">{appointment.clientName}</h2>
          </div>
          <button type="button" ref={closeButton} disabled={busy} onClick={onClose}
            aria-label="Cerrar" className="rounded-xl bg-zinc-800 p-2.5 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
              <span className="flex items-center gap-1.5 text-[11px] text-zinc-400"><Clock3 className="h-3.5 w-3.5"/> Día y hora</span>
              <p className="mt-1 text-sm font-bold text-white">{appointment.dateString}</p>
              <p className="text-base font-extrabold text-emerald-400">{appointment.timeSlot} hs</p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
              <span className="flex items-center gap-1.5 text-[11px] text-zinc-400"><Scissors className="h-3.5 w-3.5"/> Servicio</span>
              <p className="mt-1 text-sm font-bold text-white">{appointment.serviceName}</p>
              <p className="text-xs text-zinc-400">{appointment.barberName} · {appointment.durationMinutes} min</p>
              <p className="mt-1 text-sm font-bold text-emerald-400">{formattedPrice}</p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400">Contacto del cliente</p>
            <div className="flex items-center gap-2 text-sm text-zinc-200">
              <Phone className="h-4 w-4 shrink-0 text-emerald-400"/>
              {phone ? <a className="break-all underline decoration-zinc-600 underline-offset-4" href={'tel:' + phone.replace(/[^\d+]/g, '')}>{phone}</a>
                : <span className="text-zinc-500">Sin teléfono registrado</span>}
            </div>
            <div className="mt-3 flex items-center gap-2 text-sm text-zinc-200">
              <Mail className="h-4 w-4 shrink-0 text-emerald-400"/>
              {email ? <a className="break-all underline decoration-zinc-600 underline-offset-4" href={'mailto:' + email}>{email}</a>
                : <span className="text-zinc-500">Sin correo registrado</span>}
            </div>
            {appointment.clientNotes && (
              <div className="mt-3 rounded-lg bg-zinc-800 p-3 text-xs leading-relaxed text-zinc-300">
                <span className="font-bold text-zinc-100">Notas: </span>{appointment.clientNotes}
              </div>
            )}
            {whatsappLink ? (
              <a className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-zinc-950"
                href={whatsappLink} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-4 w-4"/> Contactar por WhatsApp
              </a>
            ) : (
              <p className="mt-3 text-xs text-amber-300">No hay un celular uruguayo válido para contactar por WhatsApp.</p>
            )}
          </div>
          {appointment.status === 'confirmado' && timeState === 'started' && !prepaid && !courtesy && (
            <fieldset className="rounded-xl border border-zinc-700 bg-zinc-900 p-3">
              <legend className="px-1 text-xs font-bold text-zinc-200">¿Cómo pagó el cliente? *</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {([{value:'cash',label:'Efectivo'},{value:'transfer',label:'Transferencia'}] as const).map(option => (
                  <button key={option.value} type="button" disabled={busy}
                    aria-pressed={paymentMethod === option.value}
                    onClick={() => {setPaymentMethod(option.value);setError('');}}
                    className={'rounded-xl border px-3 py-3 text-sm font-bold transition-colors ' +
                      (paymentMethod === option.value
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-zinc-700 text-zinc-300 hover:border-zinc-500')}>
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-zinc-400">
                El cobro se realiza en el local. Esta selección queda registrada junto al turno completado.
              </p>
            </fieldset>
          )}
          {specialMonthlyEligible&&appointment.status==='confirmado'&&timeState==='started'&&canComplete&&(
            <section className="rounded-xl border border-[#937153]/50 bg-[#221d1b] p-3">
              <p className="text-sm font-bold text-[#e4c49a]">Mensualidad de diciembre</p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                Si este cliente ya pagó su abono y el corte está incluido, podés descontar un cupo sin volver a cobrarle.
              </p>
              {!plansVisible ? (
                <button type="button" disabled={plansBusy||busy}
                  onClick={()=>{void loadMonthlyPlans();}}
                  className="mt-3 min-h-11 w-full rounded-xl border border-[#b89366] px-3 py-2 text-sm font-semibold text-[#f4ddbd] disabled:opacity-40">
                  {plansBusy?'Consultando mensualidades…':'Consultar abonos pagos de diciembre'}
                </button>
              ) : planOptions.length===0 ? (
                <p className="mt-3 text-xs text-amber-200">
                  No hay mensualidades pagadas y con cupos para este barbero y servicio.
                </p>
              ) : (
                <>
                  <label className="mt-3 block text-xs font-semibold text-zinc-200">Seleccioná el titular del abono
                    <select value={selectedPlan} onChange={event=>{setSelectedPlan(event.target.value);setConfirmedIdentity(false);}}
                      className="mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-3 text-sm text-zinc-100">
                      <option value="">Elegir mensualidad pagada</option>
                      {planOptions.map(option=>(
                        <option key={option.fixedBookingId} value={option.fixedBookingId}>
                          {option.clientName} · {option.remaining} cortes disponibles
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-zinc-200">
                    <input type="checkbox" checked={confirmedIdentity} disabled={!selectedPlan}
                      onChange={event=>{setConfirmedIdentity(event.target.checked);setError('');}}
                      className="mt-0.5 accent-[#c99b6e]"/>
                    <span>Verifiqué presencialmente que este cliente es el titular del abono seleccionado.</span>
                  </label>
                  <button type="button" disabled={busy||!confirmedIdentity||!selectedPlan}
                    onClick={()=>{void redeemMonthlyCut();}}
                    className="mt-3 min-h-11 w-full rounded-xl border border-[#b89366] bg-[#382c24] px-3 py-2 text-sm font-bold text-[#f4ddbd] hover:bg-[#453527] disabled:cursor-not-allowed disabled:opacity-35">
                    Usar 1 corte de este abono
                  </button>
                </>
              )}
              <p className="mt-2 text-[11px] text-zinc-400">El sistema validará el pago, el servicio contratado y los cupos restantes antes de confirmar.</p>
            </section>
          )}
          {error && <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
          {confirmCancel && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-100">
              <p className="font-bold">¿Confirmás la cancelación?</p>
              <p className="mt-1 text-xs leading-relaxed">
                Se liberará el horario y se enviará un correo al cliente avisando que su barbero o la barbería canceló la reserva.
              </p>
            </div>
          )}
          {monthlyPaymentDue&&appointment.status==='confirmado'&&
            <div role="alert" className="rounded-xl border border-amber-500/60 bg-amber-500/15 p-3 text-sm text-amber-100">
              <strong>Mensualidad agotada · cobrar corte individual</strong>
              <p className="mt-1 text-xs">Este turno sigue reservado, pero los 4 cortes incluidos ya se utilizaron. Elegí efectivo o transferencia al completarlo.</p>
              <p className="mt-1 text-xs">Correo al cliente: {appointment.fixedSubscription?.noticeStatus==='accepted'?'aceptado por el servidor de correo':appointment.fixedSubscription?.noticeStatus==='failed'?'falló el envío; requiere revisión':appointment.fixedSubscription?.noticeStatus==='sending'?'procesándose':appointment.fixedSubscription?.noticeStatus==='missing_email'?'sin correo válido; avisar al cliente':'sin confirmación de envío'}.</p>
            </div>}
          {appointment.isFixed && appointment.status === 'confirmado' && (courtesy
             ? <p className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-200">Cortesía · este servicio cuenta como realizado, pero no requiere cobrar ni genera ingresos o comisión.</p>
             : prepaid
            ? <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">Abono del mes pagado · {appointment.fixedSubscription?.used||0}/4 cortes utilizados. Este corte ya está incluido: se registrará sin generar un cobro adicional.</p>
            : <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">{appointment.fixedSubscription?.active
              ? appointment.fixedSubscription.paid?'El abono agotó sus cuatro cortes. Confirmá un cobro individual.':'El abono de este mes está pendiente. Si completás, se cobra este corte individualmente.'
              : 'Cliente de agenda fija. Completar cobra solo este día.'}</p>)}
          {appointment.status === 'confirmado' && !canComplete && !courtesy && (
            <p className="text-xs text-amber-300">Abrí la caja antes de completar turnos.</p>
          )}
          {appointment.status === 'confirmado' && timeState === 'future' && (
            <p className="text-xs text-zinc-400">Completar se habilita cuando comienza el turno. Podés cancelar antes de que empiece.</p>
          )}
          {appointment.status === 'completado' && (
            <p className="text-sm font-semibold text-emerald-400">{courtesy
               ? 'Cortesía completada. Servicio realizado sin cobro ni comisión.'
               : appointment.fixedSubscription?.covered
              ? 'Corte realizado y cubierto por el abono. El abono mensual figura registrado una sola vez, sin cobrar este corte de nuevo.'
              : 'Este turno ya está completado y contabilizado.'}</p>
          )}
        </div>

        <footer className="grid shrink-0 grid-cols-2 gap-2 border-t border-zinc-800 bg-zinc-950 px-4 pt-3 pb-[calc(14px+env(safe-area-inset-bottom))] sm:pb-4">
          {confirmCancel ? (
            <>
              <button type="button" disabled={busy} onClick={() => setConfirmCancel(false)}
                className="rounded-xl border border-zinc-700 px-3 py-3 text-sm font-bold text-zinc-200">Volver</button>
              <button type="button" disabled={busy} onClick={() => {void perform('cancel');}}
                className="rounded-xl bg-rose-600 px-3 py-3 text-sm font-bold text-white disabled:opacity-50">
                {busy ? 'Cancelando…' : 'Sí, cancelar turno'}
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy || !cancelAllowed}
                onClick={() => setConfirmCancel(true)}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 px-2 py-3 text-sm font-bold text-rose-300 disabled:cursor-not-allowed disabled:opacity-35">
                <XCircle className="h-4 w-4"/> Cancelar
              </button>
              <button type="button" disabled={busy || !completeAllowed || (!paymentMethod&&!prepaid&&!courtesy)}
                onClick={() => {void perform('complete');}}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-2 py-3 text-sm font-bold text-zinc-950 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500">
                <CheckCircle2 className="h-4 w-4"/> {busy ? 'Guardando…' : courtesy?'Completar cortesía':prepaid?'Usar corte abonado':'Completar'}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
