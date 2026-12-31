import { OrderItem, Product, StoreSettings } from '../types';

/**
 * Normaliza um CNPJ mantendo letras (A-Z) e números (0-9) em maiúsculo,
 * conforme o padrão alfanumérico da Receita Federal (IN RFB 2229/2024 / NT 2026.004).
 */
export const normalizeCnpj = (val: string | undefined | null): string => {
  return String(val || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 14);
};

/**
 * Aplica a máscara XX.XXX.XXX/XXXX-XX permitindo letras e números nas 12 primeiras
 * posições e apenas dígitos nos 2 dígitos verificadores finais.
 */
export const formatCnpjMask = (val: string | undefined | null): string => {
  const raw = String(val || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 14);
  const base = raw.slice(0, 12);
  const dv = raw.slice(12).replace(/\D/g, '').slice(0, 2);
  const clean = base + dv;

  if (clean.length <= 2) return clean;
  if (clean.length <= 5) return `${clean.slice(0, 2)}.${clean.slice(2)}`;
  if (clean.length <= 8) return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5)}`;
  if (clean.length <= 12) return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8)}`;
  return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8, 12)}-${clean.slice(12, 14)}`;
};

/**
 * Valida CNPJ numérico tradicional ou novo CNPJ alfanumérico usando Módulo 11
 * com conversão ASCII (charCode - 48) definida pela Receita Federal.
 */
export const isValidCnpj = (val: string | undefined | null): boolean => {
  const clean = normalizeCnpj(val);
  if (!/^[A-Z0-9]{12}\d{2}$/.test(clean)) return false;
  if (/^([A-Z0-9])\1{13}$/.test(clean)) return false;

  const toVal = (ch: string) => ch.charCodeAt(0) - 48;
  const calcDv = (slice: string, weights: number[]): number => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += toVal(slice[i]) * weights[i];
    }
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };

  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  const d1 = calcDv(clean.slice(0, 12), w1);
  if (d1 !== Number(clean[12])) return false;

  const d2 = calcDv(clean.slice(0, 13), w2);
  return d2 === Number(clean[13]);
};

export const normalizeCpfCnpj = (val: string | undefined | null): string => {
  return String(val || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 14);
};

export const buildRecipientPayload = (
  customerName?: string | null,
  rawDoc?: string | null
): { nome: string; cpf?: string; cnpj?: string } | undefined => {
  const cleanDoc = normalizeCpfCnpj(rawDoc);
  if (!cleanDoc && !customerName) return undefined;

  const nome = (customerName || 'Consumidor').trim() || 'Consumidor';
  if (/^[A-Z0-9]{12}\d{2}$/.test(cleanDoc)) {
    return { nome, cnpj: cleanDoc };
  }
  const digitsOnly = cleanDoc.replace(/\D/g, '');
  if (digitsOnly.length === 11) {
    return { nome, cpf: digitsOnly };
  }
  return { nome };
};

export const getEffectiveIbsAliquots = (settings: StoreSettings) => {
  const ibsUf = Number(
    settings.focusNfeIbsUfAliquot ?? settings.focusNfeIbsAliquot ?? 0.10
  );
  const ibsMun = Number(settings.focusNfeIbsMunAliquot ?? 0);
  const cbs = Number(settings.focusNfeCbsAliquot ?? 0.90);
  return {
    ibsUf: Number.isFinite(ibsUf) && ibsUf >= 0 ? ibsUf : 0,
    ibsMun: Number.isFinite(ibsMun) && ibsMun >= 0 ? ibsMun : 0,
    cbs: Number.isFinite(cbs) && cbs >= 0 ? cbs : 0,
  };
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const buildIbsCbsItemFields = (
  settings: StoreSettings,
  product: Product | undefined,
  baseCalculo: number,
  isFreeItem?: boolean
): Record<string, string | number> => {
  if (!settings.focusNfeTaxReformActive) return {};
  if (isFreeItem || baseCalculo <= 0) return {};

  const { ibsUf, ibsMun, cbs } = getEffectiveIbsAliquots(settings);
  const cstRaw = (
    product?.ibs_cbs_situacao_tributaria ||
    settings.focusNfeIbsCbsCstDefault ||
    '000'
  ).replace(/\D/g, '');
  const classTribRaw = (
    product?.ibs_cbs_classificacao_tributaria ||
    settings.focusNfeIbsCbsClassTribDefault ||
    '000001'
  ).replace(/\D/g, '');

  const cst = cstRaw.padStart(3, '0').slice(0, 3);
  const classTrib = classTribRaw.padStart(6, '0').slice(0, 6);

  const bc = round2(Math.max(0, baseCalculo));
  const cbsValor = round2((bc * cbs) / 100);
  const ibsUfValor = round2((bc * ibsUf) / 100);
  const ibsMunValor = round2((bc * ibsMun) / 100);
  const ibsValorTotal = round2(ibsUfValor + ibsMunValor);

  return {
    ibs_cbs_situacao_tributaria: cst,
    ibs_cbs_classificacao_tributaria: classTrib,
    ibs_cbs_base_calculo: bc,
    cbs_aliquota: cbs,
    cbs_valor: cbsValor,
    ibs_uf_aliquota: ibsUf,
    ibs_uf_valor: ibsUfValor,
    ibs_mun_aliquota: ibsMun,
    ibs_mun_valor: ibsMunValor,
    ibs_valor_total: ibsValorTotal,
  };
};

interface BuildNfceParams {
  settings: StoreSettings;
  products: Product[];
  items: (OrderItem & { originalProductId?: string; isFree?: boolean })[];
  discountAmount?: number;
  paymentMethod?: string;
  total: number;
  customerName?: string;
  customerCpf?: string;
}

export const buildNfcePayload = ({
  settings,
  products,
  items,
  discountAmount = 0,
  paymentMethod,
  total,
  customerName,
  customerCpf,
}: BuildNfceParams): Record<string, any> => {
  const cnpjEmitente = normalizeCnpj(settings.cnpj);
  const itemsSubtotal = items.reduce(
    (s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
    0
  );
  const totalDiscount = Math.min(itemsSubtotal, Math.max(0, Number(discountAmount || 0)));

  const positiveIndices = items
    .map((it, idx) => (Number(it.price || 0) * Number(it.quantity || 0) > 0 ? idx : -1))
    .filter((idx) => idx >= 0);
  const lastPositiveIdx = positiveIndices.length > 0 ? positiveIndices[positiveIndices.length - 1] : -1;

  let distributedDiscount = 0;

  const nfceItems = items.map((item, index) => {
    const product = products.find(
      (p) => p.id === (item.originalProductId || item.productId)
    );
    const qty = Number(item.quantity || 0);
    const unitPrice = Number(item.price || 0);
    const itemBruto = round2(unitPrice * qty);

    let itemDiscount = 0;
    if (totalDiscount > 0 && itemsSubtotal > 0 && itemBruto > 0) {
      if (index === lastPositiveIdx) {
        itemDiscount = Math.min(itemBruto, Math.max(0, round2(totalDiscount - distributedDiscount)));
      } else {
        itemDiscount = Math.min(itemBruto, round2((itemBruto / itemsSubtotal) * totalDiscount));
        distributedDiscount = round2(distributedDiscount + itemDiscount);
      }
    }

    const baseCalculo = Math.max(0, round2(itemBruto - itemDiscount));
    const isFreeItem = Boolean(item.isFree) || itemBruto <= 0;

    return {
      numero_item: index + 1,
      codigo_produto: String(item.originalProductId || item.productId).substring(0, 60),
      descricao: item.name,
      quantidade_comercial: qty,
      quantidade_tributavel: qty,
      unidade_comercial: item.isByWeight ? 'KG' : 'UN',
      unidade_tributavel: item.isByWeight ? 'KG' : 'UN',
      valor_unitario_comercial: unitPrice,
      valor_unitario_tributavel: unitPrice,
      valor_bruto: itemBruto,
      ...(itemDiscount > 0 ? { valor_desconto: itemDiscount } : {}),
      codigo_barras_comercial: product?.barcode || 'SEM GTIN',
      codigo_barras_tributavel: product?.barcode || 'SEM GTIN',
      codigo_ncm: (product?.ncm || '21069090').replace(/\D/g, ''),
      cfop: product?.cfop || '5102',
      icms_origem: 0,
      icms_situacao_tributaria: product?.icms_situacao_tributaria || '102',
      ...buildIbsCbsItemFields(settings, product, baseCalculo, isFreeItem),
    };
  });

  const payload: Record<string, any> = {
    cnpj_emitente: cnpjEmitente,
    data_emissao: new Date().toISOString(),
    indicador_inscricao_estadual_destinatario: 9,
    modalidade_frete: 9,
    local_destino: 1,
    presenca_comprador: 1,
    items: nfceItems,
    formas_pagamento: [
      {
        forma_pagamento:
          paymentMethod === 'DINHEIRO'
            ? '01'
            : paymentMethod === 'CARTAO'
              ? '03'
              : paymentMethod === 'DEBITO'
                ? '04'
                : paymentMethod === 'PIX'
                  ? '17'
                  : '99',
        valor_pagamento: round2(Number(total || 0)),
      },
    ],
  };

  const destinatario = buildRecipientPayload(customerName, customerCpf);
  if (destinatario) {
    payload.destinatario = destinatario;
  }

  return payload;
};
