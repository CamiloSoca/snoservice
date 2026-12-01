import {CUT_SERVICE_ID, CUT_BEARD_SERVICE_ID, isSpecialDate} from './december-specials';

// Evaluación pura para el flujo de abonos en el SERVIDOR.
// No acredita identidad: el operador/RPC debe verificar al titular antes de
// vincular period_id con la cita. La BD debe bloquear la fila FOR UPDATE.
export type DecemberPaidPeriod = {
  id: string;
  periodMonth: string;
  paidAt: string | null;
  includedCuts: number;
};

export type MonthlyUsage = {periodId: string};
export type SpecialMonthlyClaim = {
  periodId: string;
  state: 'held' | 'released' | 'consumed';
};

export function remainingPaidMonthlyCuts(input: {
  serviceDate: string;
  serviceId: string;
  period: DecemberPaidPeriod | null;
  // Servicios realmente incluidos según el contrato pagado, verificados
  // del lado servidor; NO conceder barba por defecto por tener un corte.
  coveredServiceIds: readonly string[];
  completedRegularUses: readonly MonthlyUsage[];
  specialClaims: readonly SpecialMonthlyClaim[];
}): number {
  const {serviceDate,serviceId,period,coveredServiceIds,completedRegularUses,specialClaims}=input;
  if (!isSpecialDate(serviceDate) ||
      (serviceId !== CUT_SERVICE_ID && serviceId !== CUT_BEARD_SERVICE_ID) ||
      !coveredServiceIds.includes(serviceId) ||
      !period || period.periodMonth !== serviceDate.slice(0,7)+'-01' ||
      !period.paidAt || !Number.isFinite(Date.parse(period.paidAt)) ||
      !Number.isInteger(period.includedCuts) || period.includedCuts <= 0) return 0;
  const completed=completedRegularUses.filter(use=>use.periodId===period.id).length;
  // Los usos especiales consumidos se contabilizan en specialClaims;
  // NO duplicarlos en fixed_monthly_uses al completar.
  const reserved=specialClaims.filter(claim=>claim.periodId===period.id &&
    (claim.state==='held' || claim.state==='consumed')).length;
  return Math.max(0,period.includedCuts-completed-reserved);
}
