import { EcosystemBillingCycle, StoreBillingConfig, StoreSettings } from '../types';

export const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

export interface BillingChargeSummary {
  monthlyFee: number;
  billingCycle: EcosystemBillingCycle;
  annualDiscountPercent: number;
  grossAmount: number;
  discountAmount: number;
  finalAmount: number;
}

export const normalizeBillingConfig = (billing?: Partial<StoreBillingConfig> | null): StoreBillingConfig => {
  const dueDayNum = Math.min(31, Math.max(1, Math.floor(Number(billing?.dueDay || 10))));
  const annualDiscount = Math.min(100, Math.max(0, Number(billing?.annualDiscountPercent || 0)));
  const monthlyFee = Math.max(0, Number(billing?.monthlyFee || 0));
  const billingCycle: EcosystemBillingCycle = billing?.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
  const paymentMethod =
    billing?.paymentMethod === 'PIX' || billing?.paymentMethod === 'LINK_CHECKOUT' || billing?.paymentMethod === 'BOTH'
      ? billing.paymentMethod
      : 'BOTH';

  return {
    isAutoBillingActive: Boolean(billing?.isAutoBillingActive),
    paymentMethod,
    monthlyFee,
    billingCycle,
    annualDiscountPercent: annualDiscount,
    dueDay: dueDayNum,
    nextDueAt: billing?.nextDueAt ? Number(billing.nextDueAt) : undefined,
    lastPaidAt: billing?.lastPaidAt ? Number(billing.lastPaidAt) : undefined,
    lastPaymentId: billing?.lastPaymentId ? String(billing.lastPaymentId) : undefined,
  };
};

export const calculateBillingCharge = (billing?: Partial<StoreBillingConfig> | null): BillingChargeSummary => {
  const norm = normalizeBillingConfig(billing);
  if (norm.billingCycle === 'ANNUAL') {
    const grossAmount = Number((norm.monthlyFee * 12).toFixed(2));
    const discountAmount = Number((grossAmount * (norm.annualDiscountPercent / 100)).toFixed(2));
    const finalAmount = Number(Math.max(0, grossAmount - discountAmount).toFixed(2));
    return {
      monthlyFee: norm.monthlyFee,
      billingCycle: 'ANNUAL',
      annualDiscountPercent: norm.annualDiscountPercent,
      grossAmount,
      discountAmount,
      finalAmount,
    };
  }

  return {
    monthlyFee: norm.monthlyFee,
    billingCycle: 'MONTHLY',
    annualDiscountPercent: norm.annualDiscountPercent,
    grossAmount: norm.monthlyFee,
    discountAmount: 0,
    finalAmount: norm.monthlyFee,
  };
};

const clampDayInMonth = (year: number, monthIndex: number, dueDay: number): Date => {
  const lastDayOfMonth = new Date(year, monthIndex + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, Math.floor(dueDay)), lastDayOfMonth);
  return new Date(year, monthIndex, safeDay, 23, 59, 59, 999);
};

/**
 * Computes the initial due timestamp for a newly created store or newly activated billing cycle.
 * Picks the next valid occurrence of `dueDay` in the future (or next cycle for annual if chosen).
 */
export const computeInitialNextDueAt = (
  dueDay: number,
  billingCycle: EcosystemBillingCycle = 'MONTHLY',
  fromTs: number = Date.now()
): number => {
  const base = new Date(fromTs);
  let targetYear = base.getFullYear();
  let targetMonth = base.getMonth();

  let candidate = clampDayInMonth(targetYear, targetMonth, dueDay);
  if (candidate.getTime() <= fromTs || candidate.getDate() <= base.getDate()) {
    targetMonth += 1;
    candidate = clampDayInMonth(targetYear, targetMonth, dueDay);
  }

  if (billingCycle === 'ANNUAL') {
    // Advance 11 extra months so an annual plan starts with a full year from its due day
    candidate = clampDayInMonth(candidate.getFullYear(), candidate.getMonth() + 11, dueDay);
  }

  return candidate.getTime();
};

/**
 * Advances `nextDueAt` after a confirmed payment while preserving the configured `dueDay`.
 */
export const computeNextDueAtAfterPayment = (
  dueDay: number,
  billingCycle: EcosystemBillingCycle = 'MONTHLY',
  currentNextDueAt?: number,
  paidAt: number = Date.now()
): number => {
  const anchorMs = currentNextDueAt && currentNextDueAt > paidAt ? currentNextDueAt : paidAt;
  const anchor = new Date(anchorMs);
  const monthsToAdd = billingCycle === 'ANNUAL' ? 12 : 1;

  let next = clampDayInMonth(anchor.getFullYear(), anchor.getMonth() + monthsToAdd, dueDay);
  // Ensure the renewed due date is strictly ahead of paidAt by at least one cycle
  if (next.getTime() <= paidAt) {
    next = clampDayInMonth(next.getFullYear(), next.getMonth() + monthsToAdd, dueDay);
  }
  return next.getTime();
};

export interface StoreBillingStatus {
  isAutoBillingActive: boolean;
  isConfigured: boolean;
  isOverdue: boolean;
  isBlockedByBilling: boolean;
  isExpiringSoon: boolean;
  daysRemaining: number | null;
  nextDueAt: number | null;
  charge: BillingChargeSummary;
  formattedDueDate: string;
  cycleLabel: string;
  billing: StoreBillingConfig;
}

export const getStoreBillingStatus = (
  settings?: Partial<StoreSettings> | null,
  isStoreActive: boolean = true,
  now: number = Date.now()
): StoreBillingStatus => {
  const billing = normalizeBillingConfig(settings?.billing);
  const charge = calculateBillingCharge(billing);
  const nextDueAt = billing.nextDueAt && billing.nextDueAt > 0 ? billing.nextDueAt : null;
  const isConfigured = billing.isAutoBillingActive && charge.finalAmount > 0 && nextDueAt !== null;

  const isOverdue = isConfigured && nextDueAt !== null ? now > nextDueAt : false;
  const isBlockedByBilling = isOverdue || (!isStoreActive && billing.isAutoBillingActive && charge.finalAmount > 0);

  let daysRemaining: number | null = null;
  let isExpiringSoon = false;
  if (isConfigured && nextDueAt !== null) {
    const diffMs = nextDueAt - now;
    daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    isExpiringSoon = diffMs > 0 && diffMs <= TWO_DAYS_MS;
  }

  const formattedDueDate = nextDueAt
    ? new Date(nextDueAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    : `Dia ${billing.dueDay}`;

  return {
    isAutoBillingActive: billing.isAutoBillingActive,
    isConfigured,
    isOverdue,
    isBlockedByBilling,
    isExpiringSoon,
    daysRemaining,
    nextDueAt,
    charge,
    formattedDueDate,
    cycleLabel: billing.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensal',
    billing,
  };
};

export const timestampToDateInput = (ts?: number): string => {
  if (!ts || ts <= 0) return '';
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

export const dateInputToEndOfDayTimestamp = (val: string): number | undefined => {
  if (!val || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return undefined;
  const [y, m, d] = val.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
};
