// app/barbero/barbero.tsx
'use client';

import { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Scissors,
  Calendar as CalendarIcon,
  CheckCircle2,
  XCircle,
  LogOut,
  KeyRound,
  AlertCircle,
  Coins,
  Plus,
  Trash2,
  BarChart3,
  ChevronDown,
  ShoppingBag,
} from 'lucide-react';
import {
  AppointmentItem,
  TipItem,
  ManualChargeItem,
  FixedMonthlyUseItem,
  MonthlyCommissionItem,
  ExternalMonthlyReceiptItem,
  FixedCourtesyUseItem,
  unlockBarberPanelWithPin,
  getBarberDashboardSnapshot,
  getLiveAgendaSnapshot,
  getMontevideoDateKey,
  updateAppointmentStatus,
  createTip,
  deleteTip,
  createManualCharge,
  deleteManualCharge,
  sortAppointmentsChronologically,
  generateUUID,
} from '@/lib/booking-store';
import { appointmentTimeState } from '@/lib/appointment-rules';
import { InitialShopSkeleton, PanelLoading } from '@/components/InitialShopState';
import type { PublicShopData } from '@/lib/public-shop-data';
import { splitBusinessRevenue } from '@/lib/financial-allocations';
import AgendaCalendar from '@/components/AgendaCalendar';
import FinanceLedgerCard from '@/components/FinanceLedgerCard';
import RetailSalesPanel from '@/components/RetailSalesPanel';
import type {OnSitePaymentMethod} from '@/lib/payment-method';
import {customerWhatsAppLink} from '@/lib/customer-contact';
import {useAgendaAutoSync} from '@/hooks/useAgendaAutoSync';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function getRecentMonths(count = 12): { value: string; label: string }[] {
  const result: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    result.push({
      value: `${yyyy}-${mm}`,
      label: `${MONTH_NAMES[d.getMonth()]} ${yyyy}`,
    });
  }
  return result;
}

function isWithinSelectedMonth(isoOrDateStr: string, selectedMonthYear: string): boolean {
  if (!isoOrDateStr) return true;
  const target = new Date(isoOrDateStr);
  if (isNaN(target.getTime())) return true;
  const [selYear, selMonth] = selectedMonthYear.split('-').map(Number);
  if (!selYear || !selMonth) return true;
  return getMontevideoDateKey(target).slice(0, 7) === selectedMonthYear;
}

function BarberPortalContent({initialShop}: {initialShop: PublicShopData}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const profileSlug = searchParams.get('perfil');

  const availableMonths = getRecentMonths(12);
  const [selectedMonth, setSelectedMonth] = useState<string>(availableMonths[0].value);
  const [auditDate, setAuditDate] = useState<string>(getMontevideoDateKey());
  const [appointmentsView, setAppointmentsView] = useState<'pendientes' | 'historial'>('pendientes');

  const shopConfig = initialShop.shopConfig;
  const barbers = useMemo(
    () => initialShop.barbers.filter(b => b.active !== false),
    [initialShop.barbers],
  );

  const [selectedBarberId, setSelectedBarberId] = useState<string>('');
  const [pin, setPin] = useState<string>('');
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [cashOpen, setCashOpen] = useState<boolean>(false);
  const [barberAppointments, setBarberAppointments] = useState<AppointmentItem[]>([]);
  const [barberTips, setBarberTips] = useState<TipItem[]>([]);
  const [barberCharges, setBarberCharges] = useState<ManualChargeItem[]>([]);
  const [fixedMonthlyUses, setFixedMonthlyUses] = useState<FixedMonthlyUseItem[]>([]);
  const [monthlyCommissions,setMonthlyCommissions]=useState<MonthlyCommissionItem[]>([]);
  const [externalMonthlyReceipts,setExternalMonthlyReceipts]=useState<ExternalMonthlyReceiptItem[]>([]);
  const [fixedCourtesyUses,setFixedCourtesyUses]=useState<FixedCourtesyUseItem[]>([]);
  const [commissionRate, setCommissionRate] = useState<number>(50);
  const [isOwner, setIsOwner] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [panelLoading, setPanelLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [newTipAmount, setNewTipAmount] = useState<string>('');
  const [newTipNote, setNewTipNote] = useState<string>('');
  const [newTipPayment,setNewTipPayment] = useState<OnSitePaymentMethod | ''>('');
  const [savingTip, setSavingTip] = useState<boolean>(false);
  const tipAttempt = useRef<{fingerprint: string; id: string; pending: boolean} | null>(null);

  const [newChargeAmount, setNewChargeAmount] = useState<string>('');
  const [newChargeService, setNewChargeService] = useState<string>('');
  const [statsPeriod, setStatsPeriod] = useState<'dia' | 'semana' | 'mes'>('mes');
  const [newChargeNote, setNewChargeNote] = useState<string>('');
  const [newChargePayment,setNewChargePayment] = useState<OnSitePaymentMethod | ''>('');
  const [savingCharge, setSavingCharge] = useState<boolean>(false);
  const [chargeFeedback, setChargeFeedback] = useState<{
    kind: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const chargeAttempt = useRef<{fingerprint: string; id: string; pending: boolean} | null>(null);

  useEffect(() => {
    if (!profileSlug || barbers.length === 0) return;
    const found = barbers.find(
      b => (b.slug || b.name.toLowerCase()) === profileSlug.toLowerCase()
    );
    if (found) setSelectedBarberId(found.id);
  }, [profileSlug, barbers]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBarberId || !pin.trim()) {
      setErrorMsg('Seleccioná tu tarjeta e ingresá tu PIN.');
      return;
    }

    try {
      setLoading(true);
      setErrorMsg('');
      const res = await unlockBarberPanelWithPin(selectedBarberId, pin.trim());
      // Autenticación terminada: abrir el panel sin esperar todas las finanzas.
      setCommissionRate(res.commissionRate);
      setIsUnlocked(true);
      setPin('');
      setLoading(false);
      setPanelLoading(true);

      // Una única API privada trae los turnos, movimientos y caja en paralelo.
      const snapshot = await getBarberDashboardSnapshot();
      setCashOpen(snapshot.cashOpen);
      setCommissionRate(snapshot.commissionRate);
      setIsOwner(snapshot.isOwner);
      setBarberAppointments(sortAppointmentsChronologically(snapshot.appointments));
      setBarberTips(snapshot.tips);
      setBarberCharges(snapshot.manualCharges);
      setFixedMonthlyUses(snapshot.fixedMonthlyUses);
        setMonthlyCommissions(snapshot.monthlyCommissions);
        setExternalMonthlyReceipts(snapshot.externalMonthlyReceipts);
      setFixedCourtesyUses(snapshot.fixedCourtesyUses);
    } catch (err: any) {
      // Ante una lectura incompleta no mostrar cifras vacías como reales.
      setIsUnlocked(false);
      setErrorMsg(err?.message || 'No se pudo ingresar al panel.');
    } finally {
      setLoading(false);
      setPanelLoading(false);
    }
  };

  const {syncState: agendaSyncState, lastUpdatedAt: agendaUpdatedAt, refresh: refreshAgenda} =
    useAgendaAutoSync({
      enabled: isUnlocked && !panelLoading,
      refreshData: async () => {
        const live = await getLiveAgendaSnapshot('barber');
        setBarberAppointments(sortAppointmentsChronologically(live.appointments));
        setCashOpen(live.cashOpen);
      },
      onUnauthorized: () => {
        setIsUnlocked(false);
        setErrorMsg('Tu sesión venció. Ingresá tu PIN nuevamente.');
      },
    });

  // No traer todas las finanzas cada 4,5 s. Actualizar el estado contable del
  // barbero regularmente y al volver a su panel, sin cambiar turnos pendientes.
  useEffect(() => {
    if (!isUnlocked || panelLoading) return;
    let mounted = true;
    let busy = false;
    const reconcile = async () => {
      if (!mounted || busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const financial = await getBarberDashboardSnapshot();
        if (!mounted) return;
        setBarberAppointments(sortAppointmentsChronologically(financial.appointments));
        setBarberTips(financial.tips);
        setBarberCharges(financial.manualCharges);
        setFixedMonthlyUses(financial.fixedMonthlyUses);
        setMonthlyCommissions(financial.monthlyCommissions);
        setExternalMonthlyReceipts(financial.externalMonthlyReceipts);
        setFixedCourtesyUses(financial.fixedCourtesyUses);
        setCashOpen(financial.cashOpen);
        setCommissionRate(financial.commissionRate);
        setIsOwner(financial.isOwner);
      } catch {
        console.warn('No se pudieron actualizar las finanzas del barbero.');
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => {void reconcile();}, 60_000);
    const focus = () => {void reconcile();};
    window.addEventListener('focus', focus);
    return () => {mounted = false; window.clearInterval(timer); window.removeEventListener('focus', focus);};
  }, [isUnlocked, panelLoading]);

  const handleStatusChange = async (appointmentId: string, status: AppointmentItem['status'], paymentMethod?: OnSitePaymentMethod) => {
    try {
      setErrorMsg('');
      const persisted = await updateAppointmentStatus(appointmentId, status, paymentMethod);
      setBarberAppointments((current) => current.map((appointment) =>
        appointment.id === appointmentId ? {...appointment, ...persisted} : appointment
      ));
      // El cambio confirmado nunca debe devolverse como error sólo porque
      // la recarga financiera haya demorado o perdido conexión.
      try {
        const fresh = await getBarberDashboardSnapshot();
        setBarberAppointments(sortAppointmentsChronologically(fresh.appointments));
        setBarberTips(fresh.tips);
        setBarberCharges(fresh.manualCharges);
        setFixedMonthlyUses(fresh.fixedMonthlyUses);
        setMonthlyCommissions(fresh.monthlyCommissions);
        setExternalMonthlyReceipts(fresh.externalMonthlyReceipts);
        setFixedCourtesyUses(fresh.fixedCourtesyUses);
        setCashOpen(fresh.cashOpen);
      } catch {
        console.warn('Turno guardado; no se pudieron refrescar las finanzas.');
      }
      refreshAgenda();
      return {ok: true, cancellationEmailStatus: persisted.cancellationEmailStatus};
    } catch (err: any) {
      const message = err?.message || 'No se pudo actualizar el estado del turno.';
      setErrorMsg(message);
      return {ok: false, error: message};
    }
  };

  const handleAddMyTip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBarberId || !newTipAmount || Number(newTipAmount) <= 0 || !newTipPayment) return;
    const fingerprint = JSON.stringify([selectedBarberId, Number(newTipAmount), newTipNote.trim(), newTipPayment]);
    if (tipAttempt.current?.pending) return;
    if (tipAttempt.current?.fingerprint !== fingerprint) {
      tipAttempt.current = {fingerprint, id: generateUUID(), pending: false};
    }
    tipAttempt.current!.pending = true;
    try {
      setSavingTip(true);
      setErrorMsg('');
      const updatedTips = await createTip({
        barberId: selectedBarberId,
        amount: Number(newTipAmount),
        paymentMethod:newTipPayment,
        note: newTipNote.trim(),
        requestId: tipAttempt.current!.id,
        scope: 'barber',
      });
      setBarberTips(Array.isArray(updatedTips) ? updatedTips : []);
      setNewTipAmount('');
      setNewTipNote('');
      tipAttempt.current = null;
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo guardar la propina.');
    } finally {
      if (tipAttempt.current) tipAttempt.current.pending = false;
      setSavingTip(false);
    }
  };

  const handleDeleteMyTip = async (tipId: string) => {
    try {
      setErrorMsg('');
      const updatedTips = await deleteTip(tipId, selectedBarberId, 'barber');
      setBarberTips(Array.isArray(updatedTips) ? updatedTips : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo borrar la propina.');
    }
  };

  const handleAddMyCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBarberId || !newChargeService || !newChargeAmount || Number(newChargeAmount) <= 0 || !newChargePayment) return;
    const fingerprint = JSON.stringify([selectedBarberId, newChargeService, Number(newChargeAmount), newChargeNote.trim(), newChargePayment]);
    if (chargeAttempt.current?.pending) return;
    if (chargeAttempt.current?.fingerprint !== fingerprint) {
      chargeAttempt.current = {fingerprint, id: generateUUID(), pending: false};
    }
    chargeAttempt.current!.pending = true;
    try {
      setSavingCharge(true);
      setErrorMsg('');
      setChargeFeedback(null);
      const result = await createManualCharge({
        barberId: selectedBarberId,
        amount: Number(newChargeAmount),
        paymentMethod:newChargePayment,
        note: newChargeNote.trim() || 'Cliente',
        ...(newChargeService === 'barba_local'
          ? {manualServiceType: 'barba_local' as const}
          : {serviceId: newChargeService}),
        requestId: chargeAttempt.current!.id,
        scope: 'barber',
      });
      if (result.charges !== null) {
        setBarberCharges(result.charges);
      }
      setChargeFeedback(result.charges !== null
        ? {kind: 'success', message: 'Ingreso guardado correctamente.'}
        : {kind: 'warning', message: 'Ingreso guardado, pero todavía no se pudo actualizar la lista. No lo ingreses de nuevo: se mostrará al actualizar.'});
      setNewChargeAmount('');
      setNewChargeService('');
      setNewChargeNote('');
      chargeAttempt.current = null;
    } catch (err: any) {
      // Un error de conexión puede ocurrir después de enviar el POST: no afirmar
      // que el dinero no se registró ni perder el ID idempotente del intento.
      setChargeFeedback({
        kind: 'error',
        message: err?.status
          ? (err.message || 'No se pudo guardar el ingreso.')
          : 'No se pudo confirmar el ingreso. Revisá la lista antes de volver a sumar.',
      });
    } finally {
      if (chargeAttempt.current) chargeAttempt.current.pending = false;
      setSavingCharge(false);
    }
  };

  const handleDeleteMyCharge = async (chargeId: string) => {
    try {
      setErrorMsg('');
      const updatedCharges = await deleteManualCharge(chargeId, selectedBarberId, 'barber');
      setBarberCharges(Array.isArray(updatedCharges) ? updatedCharges : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo borrar el cobro.');
    }
  };

  // Corte y Barba cuenta como un servicio combinado, no como dos trabajos.
  // Cada registro completado y cada ingreso manual clasificado se cuenta una sola vez.
  const periodIncludes = (dateValue: string) => {
    if (!dateValue) return false;
    const key = getMontevideoDateKey(dateValue);
    if (statsPeriod === 'mes') return key.slice(0, 7) === selectedMonth;
    if (statsPeriod === 'dia') return key === auditDate;
    const parts = auditDate.split('-').map(Number);
    const reference = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    const dow = reference.getUTCDay();
    reference.setUTCDate(reference.getUTCDate() - dow);
    const sunday = reference.toISOString().slice(0, 10);
    reference.setUTCDate(reference.getUTCDate() + 6);
    const saturday = reference.toISOString().slice(0, 10);
    return key >= sunday && key <= saturday;
  };

  const periodAppointments = barberAppointments.filter(a =>
    a.status === 'completado' && periodIncludes(a.completedAt || a.createdAt));
  const periodCharges = barberCharges.filter(c => periodIncludes(c.createdAt));
  const periodTips = barberTips.filter(t => periodIncludes(t.createdAt));
  const periodCourtesyUses=fixedCourtesyUses.filter(u=>periodIncludes(u.occurrence_date+'T12:00:00-03:00'));
  const periodSubscriptionCommission=monthlyCommissions
    .filter(item=>periodIncludes(item.earned_at))
    .reduce((sum,item)=>sum+Number(item.amount||0),0);
  const periodExternalReceipts=externalMonthlyReceipts
    .filter(item=>periodIncludes(item.paid_at))
    .reduce((sum,item)=>sum+Number(item.price_snapshot||0),0);
  const periodCommission = periodAppointments.reduce((sum, a) =>
    sum + splitBusinessRevenue(Number(a.priceSnapshot ?? a.servicePrice), {commissionRate,isOwner}, a).barber, 0)
    + periodCharges.reduce((sum, c) =>
      sum + splitBusinessRevenue(Number(c.amount), {commissionRate,isOwner}, c).barber, 0)
    + periodSubscriptionCommission;
  const periodGross = periodAppointments.reduce((sum, a) => sum + Number(a.priceSnapshot ?? a.servicePrice), 0)
    + periodCharges.reduce((sum, c) => sum + Number(c.amount), 0)
    + periodExternalReceipts;
  const periodTipsAmount = periodTips.reduce((sum, t) => sum + Number(t.amount), 0);
  const periodEarnings = (isOwner ? periodGross : periodCommission) + periodTipsAmount;
  const serviceCounts = new Map<string, number>();
  for (const a of periodAppointments) {
    const name = a.serviceName || initialShop.services.find(s => s.id === a.serviceId)?.name || 'Sin clasificar';
    serviceCounts.set(name, (serviceCounts.get(name) || 0) + 1);
  }
  for (const c of periodCharges) {
    const name = c.serviceNameSnapshot || 'Sin clasificar';
    serviceCounts.set(name, (serviceCounts.get(name) || 0) + 1);
  }
  for (const use of periodCourtesyUses) {
    const name=use.service_name_snapshot||'Cortesía';
    serviceCounts.set(name,(serviceCounts.get(name)||0)+1);
  }
  const countedServices = [...serviceCounts.entries()].filter(([name]) => name !== 'Sin clasificar')
    .sort((a,b) => b[1] - a[1]);
  const uncategorizedCount = serviceCounts.get('Sin clasificar') || 0;
  const categorizedCount = countedServices.reduce((sum, [,count]) => sum + count, 0);
  const formatAmount = (n: number) => n.toLocaleString('es-UY', {maximumFractionDigits: 2});

  const selectedBarberObj = barbers.find((b) => b.id === selectedBarberId);

  const completedAppointments = barberAppointments.filter(
    (a) => a.status === 'completado' && isWithinSelectedMonth(a.completedAt || a.createdAt, selectedMonth)
  );

  const monthlyTips = barberTips.filter((t) =>
    isWithinSelectedMonth(t.createdAt, selectedMonth)
  );

  const monthlyCharges = barberCharges.filter((c) =>
    isWithinSelectedMonth(c.createdAt, selectedMonth)
  );
  const monthlyFixedUses = fixedMonthlyUses.filter((use) => !use.special_appointment_id &&
    isWithinSelectedMonth(`${use.occurrence_date}T12:00:00-03:00`,selectedMonth));
  const dailyFixedUses = fixedMonthlyUses.filter((use) => !use.special_appointment_id && (!auditDate || use.occurrence_date===auditDate));

  const grossFromAppointments = completedAppointments.reduce(
    (sum, a) => sum + Number(a.priceSnapshot ?? a.servicePrice),
    0
  );

  const grossFromCharges = monthlyCharges.reduce((sum, c) => sum + Number(c.amount), 0);
  const totalGrossMonthly = grossFromAppointments + grossFromCharges
    + externalMonthlyReceipts.filter(item=>isWithinSelectedMonth(item.paid_at,selectedMonth))
      .reduce((sum,item)=>sum+Number(item.price_snapshot||0),0);

  const totalEarned = completedAppointments.reduce((sum, a) => sum + splitBusinessRevenue(Number(a.priceSnapshot ?? a.servicePrice), {commissionRate, isOwner}, a).barber, 0) +
    monthlyCharges.reduce((sum, c) => sum + splitBusinessRevenue(Number(c.amount), {commissionRate, isOwner}, c).barber, 0)
    + monthlyCommissions.filter(item=>isWithinSelectedMonth(item.earned_at,selectedMonth))
      .reduce((sum,item)=>sum+Number(item.amount||0),0);
  const totalToBusiness = totalGrossMonthly - totalEarned;
  const totalTipsAmount = monthlyTips.reduce((sum, t) => sum + Number(t.amount), 0);

  const dailyAppointments = barberAppointments.filter((a) => {
    if (a.status !== 'completado') return false;
    if (auditDate) {
      const aDate = getMontevideoDateKey(a.completedAt || a.createdAt);
      if (aDate !== auditDate) return false;
    }
    return true;
  });

  const dailyCharges = barberCharges.filter((c) => {
    if (auditDate) {
      const cDate = getMontevideoDateKey(c.createdAt);
      if (cDate !== auditDate) return false;
    }
    return true;
  });

  const dailyTips = barberTips.filter((t) => {
    if (auditDate) {
      const tDate = getMontevideoDateKey(t.createdAt);
      if (tDate !== auditDate) return false;
    }
    return true;
  });

  const dailyGross = 
    dailyAppointments.reduce((sum, a) => sum + Number(a.priceSnapshot ?? a.servicePrice), 0) +
    dailyCharges.reduce((sum, c) => sum + Number(c.amount), 0)
    + externalMonthlyReceipts.filter(item=>getMontevideoDateKey(item.paid_at)===auditDate)
      .reduce((sum,item)=>sum+Number(item.price_snapshot||0),0);

  const dailyCommission = dailyAppointments.reduce((sum, a) => sum + splitBusinessRevenue(Number(a.priceSnapshot ?? a.servicePrice), {commissionRate, isOwner}, a).barber, 0) +
    dailyCharges.reduce((sum, c) => sum + splitBusinessRevenue(Number(c.amount), {commissionRate, isOwner}, c).barber, 0)
    + monthlyCommissions.filter(item=>getMontevideoDateKey(item.earned_at)===auditDate)
      .reduce((sum,item)=>sum+Number(item.amount||0),0);
  const dailyTipsTotal = dailyTips.reduce((sum, t) => sum + Number(t.amount), 0);
  const dailyClassifiedCharges = dailyCharges.filter(c => Boolean(c.serviceNameSnapshot));
  const dailyUnclassifiedChargesCount = dailyCharges.length - dailyClassifiedCharges.length;
  const dailyCourtesyUses=fixedCourtesyUses.filter(u=>!auditDate||u.occurrence_date===auditDate);
  const dailyWorkCount = dailyAppointments.length + dailyClassifiedCharges.length + dailyFixedUses.length + dailyCourtesyUses.length;
  const dailyToBusiness = dailyAppointments.reduce((sum, a) =>
    sum + splitBusinessRevenue(Number(a.priceSnapshot ?? a.servicePrice), {commissionRate,isOwner}, a).business, 0)
    + dailyCharges.reduce((sum, c) =>
      sum + splitBusinessRevenue(Number(c.amount), {commissionRate,isOwner}, c).business, 0)
    + externalMonthlyReceipts.filter(item=>getMontevideoDateKey(item.paid_at)===auditDate)
      .reduce((sum,item)=>sum+Number(item.price_snapshot||0),0)
    - monthlyCommissions.filter(item=>getMontevideoDateKey(item.earned_at)===auditDate)
      .reduce((sum,item)=>sum+Number(item.amount||0),0);
  const historicEstimateCount = [...completedAppointments,...monthlyCharges].filter(
    item => item.barberEarningsSnapshot == null || item.businessEarningsSnapshot == null
  ).length;
  const visibleAppointments = barberAppointments.filter(apt =>
    appointmentsView === 'pendientes' ? apt.status === 'confirmado' : apt.status !== 'confirmado'
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-28 sm:pb-16 relative">
      <header className="sticky top-0 z-30 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/80 px-4 pt-[max(0.75rem,calc(env(safe-area-inset-top)+0.5rem))] pb-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-100 shrink-0">
              <Scissors className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-bold text-sm sm:text-base tracking-tight">
                {shopConfig.name} • Portal de Barberos
              </h1>
            </div>
          </div>

        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 space-y-6 pt-6">
        {!isUnlocked ? (
          <div className="max-w-xl mx-auto bg-zinc-900/90 border border-zinc-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-xl backdrop-blur-sm">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-zinc-950 border border-zinc-800 flex items-center justify-center mx-auto text-emerald-400">
                <KeyRound className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-extrabold tracking-tight">Acceso Barbero</h2>
              <p className="text-xs text-zinc-400">
                Seleccioná tu tarjeta e ingresá tu PIN de 4 a 6 dígitos para ver tus turnos, comisiones y propinas.
              </p>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleUnlock} className="space-y-5">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-2">Elegí tu perfil</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {barbers.map((b) => {
                    const isSelected = selectedBarberId === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setSelectedBarberId(b.id)}
                        className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center space-x-3 ${
                          isSelected
                            ? 'bg-zinc-100 text-zinc-950 border-white font-bold shadow-md'
                            : 'bg-zinc-950/80 border-zinc-800 text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-xl overflow-hidden flex items-center justify-center font-bold text-sm shrink-0 ${
                            isSelected ? 'bg-zinc-950 text-white' : 'bg-zinc-800 text-zinc-100'
                          }`}
                        >
                          {b.imageUrl ? (
                            <img src={b.imageUrl} alt={'Foto de ' + b.name} loading="lazy" className="w-full h-full object-cover" />
                          ) : b.name.charAt(0)}
                        </div>
                        <div className="truncate">
                          <p className="text-sm font-bold truncate">{b.name}</p>
                          <p
                            className={`text-[11px] truncate ${
                              isSelected ? 'text-zinc-700' : 'text-zinc-400'
                            }`}
                          >
                            Barbero
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">PIN de Acceso</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="PIN de 4 a 6 dígitos"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full px-3.5 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-center font-mono text-lg tracking-widest outline-none text-zinc-100"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 px-4 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-extrabold text-xs tracking-wide uppercase transition-transform active:scale-[0.98] cursor-pointer"
              >
                {loading ? 'Verificando...' : 'Ingresar a mi Panel'}
              </button>
            </form>
          </div>
        ) : panelLoading ? (
          <PanelLoading label="PIN validado. Preparando tus turnos y finanzas..." />
        ) : (
          <div className="space-y-6">
            {!cashOpen && (
              <div role="status" className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-sm text-amber-300">
                Caja cerrada: podés consultar tus turnos e historial, pero no registrar ni eliminar cobros o propinas, ni completar turnos. Al abrir una nueva caja, volvé a ingresar para actualizar el estado.
              </div>
            )}
            {errorMsg && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-semibold flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMsg('')}
                  className="text-rose-300 hover:text-white text-xs underline cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            )}

            <div className="bg-zinc-900/90 border border-zinc-800 rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center space-x-3.5">
                <div className="w-12 h-12 rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 flex items-center justify-center font-extrabold text-lg text-emerald-400 shrink-0">
                  {selectedBarberObj?.imageUrl ? (
                    <img src={selectedBarberObj.imageUrl} alt={'Foto de ' + selectedBarberObj.name} className="w-full h-full object-cover" />
                  ) : (selectedBarberObj?.name.charAt(0) || 'B')}
                </div>
                <div>
                  <h2 className="text-lg font-extrabold">{selectedBarberObj?.name}</h2>
                  <p className="text-xs text-zinc-400">{isOwner ? 'Sos dueño: el dinero de tus cortes va al negocio, no a una comisión personal.' : `Tu comisión configurada es del ${commissionRate}%`}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-bold text-emerald-400 outline-none cursor-pointer"
                >
                  {availableMonths.map((m) => (
                    <option key={m.value} value={m.value}>
                      📅 {m.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setIsUnlocked(false)}
                  className="px-4 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Salir</span>
                </button>
              </div>
            </div>

            {historicEstimateCount > 0 && (
              <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                {historicEstimateCount} movimientos anteriores no guardaron su comisión histórica. Estos importes son estimados.
              </div>
            )}
            <details className="group/earnings overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 open:border-zinc-700">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm font-bold hover:bg-zinc-800/60 focus-visible:outline-2 focus-visible:outline-emerald-400 [&::-webkit-details-marker]:hidden">
                <Coins className="h-5 w-5 text-emerald-400" />
                <span className="flex-1">Mis ganancias y retiros</span>
                <ChevronDown className="h-4 w-4 text-zinc-400 transition-transform group-open/earnings:rotate-180" />
              </summary>
              <div className="border-t border-zinc-800 p-3 sm:p-4">
                <FinanceLedgerCard mode="barber" />
              </div>
            </details>

            <details className="group/retail overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 open:border-zinc-700">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm font-bold hover:bg-zinc-800/60">
                <ShoppingBag className="h-5 w-5 text-emerald-400"/>
                <span className="flex-1">Vender cera · stock y cobro</span>
                <ChevronDown className="h-4 w-4 text-zinc-400 transition-transform group-open/retail:rotate-180"/>
              </summary>
              <div className="border-t border-zinc-800 p-3">
                <RetailSalesPanel scope="barber"/>
              </div>
            </details>

            <AgendaCalendar
              mode="barber"
              appointments={barberAppointments.filter(appointment => appointment.barberId === selectedBarberId)}
              barbers={selectedBarberObj ? [{id: selectedBarberObj.id, name: selectedBarberObj.name}] : []}
              canComplete={cashOpen}
              onComplete={(appointment, method) => handleStatusChange(appointment.id, 'completado', method)}
              onCancel={(appointment) => handleStatusChange(appointment.id, 'cancelado')}
              getWhatsAppLink={(appointment) => customerWhatsAppLink(
                appointment.clientPhone, appointment.clientName, "13'Cut"
              )}
              syncState={agendaSyncState}
              lastUpdatedAt={agendaUpdatedAt}
              onRefresh={refreshAgenda}
            />

            <details className="group/history overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 open:border-zinc-700">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm font-bold hover:bg-zinc-800/60 focus-visible:outline-2 focus-visible:outline-emerald-400 [&::-webkit-details-marker]:hidden">
                <CalendarIcon className="h-5 w-5 text-emerald-400" />
                <span className="flex-1">Listado de turnos e historial</span>
                <ChevronDown className="h-4 w-4 text-zinc-400 transition-transform group-open/history:rotate-180" />
              </summary>
            <div className="space-y-4 border-t border-zinc-800 p-4 sm:p-6">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <CalendarIcon className="w-4 h-4 text-emerald-400" />
                  Mis turnos
                </h3>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setAppointmentsView('pendientes')}
                  className={'rounded-xl px-4 py-2 text-xs font-bold '+(appointmentsView==='pendientes'?'bg-emerald-400 text-zinc-950':'border border-zinc-700 bg-zinc-950 text-zinc-300')}>
                  Pendientes ({barberAppointments.filter(a => a.status === 'confirmado').length})
                </button>
                <button type="button" onClick={() => setAppointmentsView('historial')}
                  className={'rounded-xl px-4 py-2 text-xs font-bold '+(appointmentsView==='historial'?'bg-emerald-400 text-zinc-950':'border border-zinc-700 bg-zinc-950 text-zinc-300')}>
                  Historial
                </button>
              </div>
              {visibleAppointments.length === 0 ? (
                <div className="p-12 text-center bg-zinc-950 border border-zinc-800 rounded-2xl space-y-2">
                  <CalendarIcon className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="text-xs text-zinc-400">{appointmentsView === 'pendientes' ? 'No tenés turnos pendientes.' : 'Todavía no hay turnos en el historial.'}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleAppointments.map((apt) => (
                    <div
                      key={apt.id}
                      className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-bold text-emerald-400">
                            {apt.dateString} • {apt.timeSlot} hs
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded capitalize ${
                              apt.status === 'completado'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {apt.status}
                          </span>
                        </div>
                        <h4 className="font-bold text-sm sm:text-base">
                          {apt.clientName}{' '}
                          <span className="font-normal text-xs text-zinc-400">
                            ({apt.clientPhone})
                          </span>
                        </h4>
                        <p className="text-xs text-zinc-400">
                          {apt.serviceName} (${apt.priceSnapshot ?? apt.servicePrice})
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {apt.status === 'confirmado' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (appointmentTimeState(apt) !== 'started') {
                                alert('Podés completar el turno cuando llegue su hora de inicio.');
                                return;
                              }
                              const answer = window.prompt('¿Cómo pagó en el local? Escribí EFECTIVO o TRANSFERENCIA.');
                              if (answer === null) return;
                              const method = answer.trim().toLowerCase();
                              if (method !== 'efectivo' && method !== 'transferencia') {
                                alert('Elegí efectivo o transferencia para completar el turno.');
                                return;
                              }
                              void handleStatusChange(apt.id, 'completado', method === 'efectivo' ? 'cash' : 'transfer');
                            }}
                            disabled={!cashOpen}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Completar</span>
                          </button>
                        )}
                        {apt.status === 'confirmado' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (appointmentTimeState(apt) !== 'future') {
                              alert('Este turno ya comenzó o pasó y no se puede cancelar.');
                              return;
                            }
                            handleStatusChange(apt.id, 'cancelado');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-rose-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancelar</span>
                        </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            </details>

<details className="group/day overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 open:border-zinc-700">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm font-bold hover:bg-zinc-800/60 focus-visible:outline-2 focus-visible:outline-emerald-400 [&::-webkit-details-marker]:hidden">
                <BarChart3 className="h-5 w-5 text-emerald-400" />
                <span className="flex-1">{isOwner ? 'Mis ingresos por día' : 'Mis ganancias por día'}</span>
                <ChevronDown className="h-4 w-4 text-zinc-400 transition-transform group-open/day:rotate-180" />
              </summary>
              <div className="space-y-4 border-t border-zinc-800 p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-3">
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-400" />
                  {isOwner ? 'Mis ingresos para el negocio' : 'Mis ganancias por día'}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setAuditDate(getMontevideoDateKey())}
                    className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-bold hover:border-emerald-400">Hoy</button>
                  <button type="button" onClick={() => setAuditDate(getMontevideoDateKey(new Date(Date.now() - 86400000)))}
                    className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-bold hover:border-emerald-400">Ayer</button>
                <input
                  type="date"
                  value={auditDate}
                  onChange={(e) => setAuditDate(e.target.value)}
                  className="px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-bold text-emerald-400 outline-none cursor-pointer"
                />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-1">
                  <span className="text-xs text-zinc-400">{isOwner ? 'Aporte al negocio en esta fecha' : 'Comisión generada en esta fecha'}</span>
                  <p className="text-2xl font-extrabold text-emerald-400">${isOwner ? dailyToBusiness : dailyCommission}</p>
                  <span className="text-[11px] text-zinc-500">{dailyWorkCount} trabajos realizados (agenda + manuales + abonos){dailyUnclassifiedChargesCount > 0 ? ' · ' + dailyUnclassifiedChargesCount + ' cobros sin clasificar' : ''}</span>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 space-y-1">
                  <span className="text-xs text-zinc-400">Propinas de la fecha</span>
                  <p className="text-2xl font-extrabold text-amber-400">+${dailyTipsTotal}</p>
                </div>
              </div>
              </div>
            </details>

            <section aria-label="Estadísticas de mis servicios y ganancias" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold">Mis estadísticas</h3>
                <div className="inline-flex rounded-xl border border-zinc-700 bg-zinc-950 p-1" role="group" aria-label="Período de estadísticas">
                  {([['dia','Día'],['semana','Semana'],['mes','Mes']] as const).map(([value,label]) => (
                    <button key={value} type="button" aria-pressed={statsPeriod === value}
                      onClick={() => setStatsPeriod(value)}
                      className={['rounded-lg px-3 py-2 text-xs font-bold transition-colors', statsPeriod === value
                        ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'].join(' ')}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {statsPeriod === 'mes' ? (
                <select aria-label="Elegir mes de estadísticas" value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value)}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200">
                  {availableMonths.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              ) : (
                <input aria-label="Fecha para estadísticas" type="date" value={auditDate}
                  onChange={e => setAuditDate(e.target.value)}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200"/>
              )}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4">
                  <span className="text-xs text-zinc-400">Servicios realizados</span>
                  <p className="mt-1 text-2xl font-extrabold">{categorizedCount}</p>
                  <p className="text-[11px] text-zinc-500">Agenda + manuales + cortesías</p>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4">
                  <span className="text-xs font-bold text-emerald-400">{isOwner ? 'Ingresos generados' : 'Comisiones generadas'}</span>
                  <p className="mt-1 text-2xl font-extrabold text-emerald-400">${formatAmount(isOwner ? periodGross : periodCommission)}</p>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4">
                  <span className="text-xs font-bold text-amber-400">Propinas</span>
                  <p className="mt-1 text-2xl font-extrabold text-amber-400">+${formatAmount(periodTipsAmount)}</p>
                </div>
                <div className="rounded-2xl border border-emerald-700/40 bg-zinc-900/90 p-4">
                  <span className="text-xs font-bold text-zinc-200">{isOwner ? 'Total generado + propinas' : 'Ganancia total'}</span>
                  <p className="mt-1 text-2xl font-extrabold text-white">${formatAmount(periodEarnings)}</p>
                  <p className="text-[11px] text-zinc-500">Generado, no necesariamente cobrado</p>
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
                <h4 className="mb-3 text-xs font-bold text-zinc-300">Servicios por tipo</h4>
                <div className="flex flex-wrap gap-2">
                  {countedServices.length === 0 && uncategorizedCount === 0 &&
                    <span className="text-xs text-zinc-500">No hay servicios completados en este período.</span>}
                  {countedServices.map(([name,count]) => (
                    <span key={name} className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200">
                      {name} <strong className="ml-1 text-white">{count}</strong>
                    </span>
                  ))}
                  {uncategorizedCount > 0 && <span className="rounded-xl border border-amber-800/30 px-3 py-2 text-xs text-amber-200">
                    Sin clasificar: {uncategorizedCount}
                  </span>}
                </div>
              </div>
            </section>

<details className="group/charges overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 open:border-zinc-700">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm font-bold hover:bg-zinc-800/60 focus-visible:outline-2 focus-visible:outline-emerald-400 [&::-webkit-details-marker]:hidden">
                <Coins className="h-5 w-5 text-emerald-400" />
                <span className="flex-1">Cobros adicionales y cortes fijos</span>
                <ChevronDown className="h-4 w-4 text-zinc-400 transition-transform group-open/charges:rotate-180" />
              </summary>
              <div className="space-y-4 border-t border-zinc-800 p-4 sm:p-6">

              <form onSubmit={handleAddMyCharge} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <label className="sm:col-span-12 text-xs font-semibold text-zinc-300">
                  Servicio realizado
                  <select required value={newChargeService}
                    onChange={e => {
                      const choice = e.target.value;
                      setNewChargeService(choice);
                      setNewChargeAmount(choice === 'barba_local' ? '200'
                        : String(initialShop.services.find(s => s.id === choice)?.price ?? ''));
                      setChargeFeedback(null);
                    }}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-3 text-sm text-white">
                    <option value="">Elegí el servicio</option>
                    {initialShop.services.filter(s => s.active !== false).map(s =>
                      <option key={s.id} value={s.id}>{s.name} · ${s.price}</option>)}
                    <option value="barba_local">Barba (solo en el local) · $200</option>
                  </select>
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="Monto $"
                  value={newChargeAmount}
                  readOnly={newChargeService === 'barba_local'}
                  onChange={(e) => setNewChargeAmount(e.target.value)}
                  className="sm:col-span-4 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-base sm:text-sm outline-none"
                />
                <input
                  type="text"
                  placeholder="Nota..."
                  value={newChargeNote}
                  onChange={(e) => setNewChargeNote(e.target.value)}
                  className="sm:col-span-6 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-base sm:text-sm outline-none"
                />
                <label className="sm:col-span-2 text-[11px] text-zinc-400">Cobro local
                  <select required value={newChargePayment} onChange={e=>setNewChargePayment(e.target.value as OnSitePaymentMethod | '')}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 p-2.5 text-sm text-white">
                    <option value="">Elegir</option><option value="cash">Efectivo</option><option value="transfer">Transferencia</option>
                  </select></label>
                  <button
                  type="submit"
                  disabled={savingCharge || !cashOpen}
                  className="sm:col-span-2 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-extrabold text-xs cursor-pointer flex items-center justify-center gap-1 touch-manipulation"
                >
                  <Plus className="w-4 h-4" />
                  <span>{savingCharge ? '...' : 'Sumar'}</span>
                </button>
              </form>
              {chargeFeedback && (
                <div
                  role={chargeFeedback.kind === 'error' ? 'alert' : 'status'}
                  aria-live="polite"
                  className={[
                    'rounded-xl border px-3.5 py-3 text-sm font-semibold',
                    chargeFeedback.kind === 'success'
                      ? 'border-emerald-700/40 bg-emerald-950/35 text-emerald-200'
                      : chargeFeedback.kind === 'warning'
                        ? 'border-amber-700/40 bg-amber-950/30 text-amber-200'
                        : 'border-rose-700/40 bg-rose-950/30 text-rose-200',
                  ].join(' ')}
                >
                  {chargeFeedback.message}
                </div>
              )}

              {monthlyCharges.length > 0 && (
                <div className="space-y-2 pt-2">
                  {monthlyCharges.map((chg) => (
                    <div
                      key={chg.id}
                      className="bg-zinc-950 border border-zinc-800/80 rounded-xl p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-zinc-400 font-medium">{chg.dateString}</span>
                        {chg.serviceNameSnapshot && <span className="text-emerald-300">• {chg.serviceNameSnapshot}</span>}
                        {chg.note && <span className="text-zinc-200">· {chg.note}</span>}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-bold text-sm text-emerald-400">+${chg.amount}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteMyCharge(chg.id)}
                          disabled={!cashOpen || Boolean(chg.note?.startsWith('Turno fijo ·'))}
                          title={chg.note?.startsWith('Turno fijo ·')?'Corte fijo completado: no se puede eliminar sin conciliación':'Eliminar cobro manual'}
                          className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-rose-400 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              </div>
            </details>

            <details className="group/tips overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/90 open:border-zinc-700">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm font-bold hover:bg-zinc-800/60 focus-visible:outline-2 focus-visible:outline-emerald-400 [&::-webkit-details-marker]:hidden">
                <Coins className="h-5 w-5 text-amber-400" />
                <span className="flex-1">Mis propinas</span>
                <ChevronDown className="h-4 w-4 text-zinc-400 transition-transform group-open/tips:rotate-180" />
              </summary>
              <div className="space-y-4 border-t border-zinc-800 p-4 sm:p-6">

              <form onSubmit={handleAddMyTip} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="number"
                  placeholder="Monto propina $"
                  value={newTipAmount}
                  onChange={(e) => setNewTipAmount(e.target.value)}
                  className="sm:col-span-4 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-base sm:text-sm outline-none"
                />
                <input
                  type="text"
                  placeholder="Nota opcional..."
                  value={newTipNote}
                  onChange={(e) => setNewTipNote(e.target.value)}
                  className="sm:col-span-6 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-base sm:text-sm outline-none"
                />
                <label className="sm:col-span-2 text-[11px] text-zinc-400">Cobro local
                  <select required value={newTipPayment} onChange={e=>setNewTipPayment(e.target.value as OnSitePaymentMethod | '')}
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 p-2.5 text-sm text-white">
                    <option value="">Elegir</option><option value="cash">Efectivo</option><option value="transfer">Transferencia</option>
                  </select></label>
                  <button
                  type="submit"
                  disabled={savingTip || !cashOpen}
                  className="sm:col-span-2 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-extrabold text-xs cursor-pointer flex items-center justify-center gap-1 touch-manipulation"
                >
                  <Plus className="w-4 h-4" />
                  <span>{savingTip ? '...' : 'Sumar'}</span>
                </button>
              </form>

              {monthlyTips.length > 0 && (
                <div className="space-y-2 pt-2">
                  {monthlyTips.map((tp) => (
                    <div
                      key={tp.id}
                      className="bg-zinc-950 border border-zinc-800/80 rounded-xl p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-zinc-400 font-medium">{tp.dateString}</span>
                        {tp.note && <span className="text-zinc-200">• {tp.note}</span>}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-bold text-sm text-amber-400">+${tp.amount}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteMyTip(tp.id)}
                          disabled={!cashOpen}
                          className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-rose-400 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              </div>
            </details>

          </div>
        )}
      </main>
    </div>
  );
}

export default function BarberClient({initialShop}: {initialShop: PublicShopData}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center">
          Cargando...
        </div>
      }
    >
      <BarberPortalContent initialShop={initialShop} />
    </Suspense>
  );
}
