import { ComboItem, StoreSettings } from '../types';

export const getComboItems = (comboItems: any): ComboItem[] => {
  if (!comboItems) return [];
  if (Array.isArray(comboItems)) return comboItems;
  if (typeof comboItems === 'string') {
    try {
      const parsed = JSON.parse(comboItems);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

export const normalizeDigits = (val: string): string => (val || '').replace(/\D/g, '');

export const formatPhoneMask = (val: string): string => {
  const digits = normalizeDigits(val).slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
};

export const formatDateMask = (val: string): string => {
  const digits = normalizeDigits(val).slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
};

export const getPhoneDetails = (rawPhone: string) => {
  const digits = normalizeDigits(rawPhone);
  const cleanLocalDigits = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  const formattedLocal = formatPhoneMask(cleanLocalDigits);
  const with55Formatted = cleanLocalDigits ? `+55 ${formattedLocal}` : '';
  const with55Raw = cleanLocalDigits ? `+55${cleanLocalDigits}` : '';
  const raw55 = cleanLocalDigits ? `55${cleanLocalDigits}` : '';
  const candidates = Array.from(
    new Set([with55Formatted, with55Raw, raw55, formattedLocal, cleanLocalDigits, rawPhone?.trim()])
  ).filter(Boolean) as string[];

  return {
    digits,
    cleanLocalDigits,
    formattedLocal,
    with55Formatted,
    with55Raw,
    raw55,
    candidates,
  };
};

export const getCardFeeRate = (
  settings: StoreSettings,
  method: string,
  installments: number = 1
): number => {
  if (!settings.applyCardFeesOnLocalPayment) return 0;
  if (method === 'CARTAO') {
    if (settings.creditInstallmentFees && settings.creditInstallmentFees[String(installments)] !== undefined) {
      return Number(settings.creditInstallmentFees[String(installments)]);
    }
    return installments === 1 ? 2.99 : +(2.99 + (installments - 1) * 0.6).toFixed(2);
  }
  if (method === 'DEBITO') {
    return Number(settings.debitFeePercent || 0);
  }
  return 0;
};
