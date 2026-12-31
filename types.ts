
export type OrderStatus = 'AGUARDANDO' | 'AGUARDANDO_PAGAMENTO' | 'PAGO' | 'PENDENTE' | 'PREPARANDO' | 'PRONTO' | 'ENVIADO_PARA_ENTREGA' | 'CHEGUEI_NA_ORIGEM' | 'SAIU_PARA_ENTREGA' | 'ENTREGUE' | 'CANCELADO';
export type OrderType = 'MESA' | 'BALCAO' | 'ENTREGA' | 'COMANDA';
export type PaymentMethod = 'PIX' | 'CARTAO' | 'DINHEIRO' | 'DEBITO' | 'VALES' | 'CASHBACK' | 'MISTO' | 'A_PAGAR' | 'ONLINE' | 'MAQUININHA';

export interface StoreProfile {
  id: string;
  slug: string;
  name: string;
  logoUrl: string;
  bannerUrl?: string;
  address: string;
  whatsapp: string;
  isActive: boolean;
  createdAt: number;
  dbUrl?: string;
  dbAuthToken?: string;
  settings: StoreSettings;
}

export interface Waitstaff {
  id: string;
  store_id?: string;
  name: string;
  password?: string;
  phone?: string;
  role: 'GERENTE' | 'ATENDENTE' | 'ENTREGADOR';
}

export interface DriverLocation {
  id: string;
  store_id: string;
  driver_id: string;
  driver_name: string;
  latitude: number;
  longitude: number;
  accuracy?: number;
  speed?: number | null;
  heading?: number | null;
  is_tracking: boolean;
  updated_at: number;
}

export interface ComplementItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  imageUrl?: string;
}

export interface ComplementCategory {
  id: string;
  name: string;
  isRequired: boolean;
  minQuantity: number;
  maxQuantity: number;
  items: ComplementItem[];
}

export interface CartComplementItem {
  categoryId: string;
  categoryName: string;
  itemId: string;
  name: string;
  description?: string;
  price: number;
  quantity: number;
}

export interface ComboItem {
  productId: string;
  name: string;
  quantity: number;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  imageUrl: string;
  imageUrl2?: string;
  isActive: boolean;
  showInMenu?: boolean;
  featuredDay?: number;
  featuredDays?: number[];
  isByWeight?: boolean;
  store_id?: string;
  barcode?: string;
  stock?: number;
  fractions?: number;
  units?: number;
  minOrderQuantity?: number;
  fractionPrice?: number;
  ncm?: string;
  cfop?: string;
  icms_situacao_tributaria?: string;
  ibs_cbs_situacao_tributaria?: string;
  ibs_cbs_classificacao_tributaria?: string;
  complements?: ComplementCategory[];
  isCombo?: boolean;
  comboItems?: ComboItem[];
  costPrice?: number;
  isFeatured?: boolean;
  isHighlight?: boolean;
  discountPercentage?: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  description?: string;
  observation?: string;
  quantity: number;
  price: number;
  isByWeight?: boolean;
  isPersisted?: boolean;
  originalQuantity?: number;
  isFractional?: boolean;
  fractions?: number;
  originalProductId?: string;
  isCombo?: boolean;
  comboItems?: ComboItem[];
  fractionProducts?: {
    productId: string;
    name: string;
    price: number;
  }[];
  complements?: CartComplementItem[];
  returnedQuantity?: number;
  isRoulettePrize?: boolean;
  originalPrice?: number;
}

export interface Order {
  id: string;
  store_id?: string;
  type: OrderType;
  tableNumber?: string;
  customerName?: string;
  customerPhone?: string;
  customerId?: string;
  items: OrderItem[];
  status: OrderStatus;
  total: number;
  createdAt: number;
  paymentMethod?: PaymentMethod;
  deliveryAddress?: string;
  originAddress?: string;
  referencePoint?: string;
  notes?: string;
  changeFor?: number;
  waitstaffName?: string;
  couponApplied?: string;
  discountAmount?: number;
  deliveryFee?: number;
  serviceFee?: number;
  isSynced?: boolean;
  deliveryDriverId?: string;
  displayId?: string;
  paymentDetails?: string; // JSON string of { method: string, amount: number }[]
  session_id?: string;
  stockDeducted?: boolean;
  nfce_reference?: string;
  nfce_status?: string;
  customerCpf?: string;
  scheduledTime?: string;
  cardFee?: number;
  installments?: number;
  hasReturn?: boolean | number;
  returnStatus?: 'PENDING' | 'RETORNANDO' | 'RETURNED';
}

export interface CashMovement {
  id: string;
  store_id: string;
  type: 'SANGRIA' | 'SUPRIMENTO' | 'ABERTURA_CAIXA' | 'FECHAMENTO_CAIXA';
  amount: number;
  description: string;
  waitstaffName: string;
  createdAt: number;
  session_id?: string;
}

export interface RegisterSession {
  id: string;
  store_id: string;
  waitstaff_id: string;
  waitstaff_name: string;
  opened_at: number;
  closed_at?: number;
  initial_amount: number;
  closed_amount?: number;
  status: 'OPEN' | 'CLOSED';
}

export interface Customer {
  id: string;
  store_id: string;
  name: string;
  phone: string;
  address?: string;
  referencePoint?: string;
  cpf?: string;
  points: number;
  isLoyaltyParticipant?: boolean;
  createdAt: number;
}

export interface StoreSettings {
  id?: string;
  slug?: string;
  isStoreOpen?: boolean;
  isDeliveryActive: boolean;
  isTableOrderActive: boolean;
  isCommandOrderActive?: boolean;
  isCounterPickupActive: boolean;
  isKitchenActive?: boolean;
  isTvPanelActive?: boolean;
  isCashbackActive?: boolean;
  shiftAutomation?: boolean;
  operatingHours?: {
    [day: number]: {
      isOpen: boolean;
      openTime: string;
      closeTime: string;
    };
  };
  businessHours?: string;
  cashbackPercentage?: number;
  minCashbackToUse?: number;
  storeName: string;
  cnpj?: string;
  logoUrl: string;
  bannerUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  tableCount?: number;
  commandCount?: number;
  canWaitstaffFinishOrder: boolean;
  canWaitstaffCancelItems: boolean;
  canWaitstaffEditOrders?: boolean;
  canWaitstaffRefund?: boolean;
  canWaitstaffGiveDiscount?: boolean;
  waitstaffMaxDiscountPercent?: number;
  thermalPrinterWidth: '80mm' | '58mm';
  printWidthPx?: number;
  address?: string;
  cep?: string;
  whatsapp?: string;
  phone?: string;
  deliveryFee?: number;
  deliveryFeeType?: 'FREE' | 'FIXED' | 'DISTANCE' | 'NEIGHBORHOOD';
  neighborhoodFees?: { name: string; fee: number }[];
  freeDeliveryMinimumAmount?: number;
  estimatedDeliveryTime?: string;
  couponName?: string;
  couponDiscount?: number;
  isCouponActive?: boolean;
  isCouponForAllProducts?: boolean;
  applicableProductIds?: string[];
  cashbackScope?: 'all' | 'selected';
  cashbackProductIds?: string[];
  productSpecificDiscounts?: Record<string, number>;
  lastUpdate?: number;
  pixQrCodeUrl?: string;
  usbPrinterVendorId?: number;
  usbPrinterProductId?: number;
  minDeliveryOrderValue?: number;
  minOrderQuantity?: number;
  enforceMinQuantityInPos?: boolean;
  requirePosFinalization?: boolean;
  autoApproveDeliveries?: boolean;
  waitstaffCommissions?: Record<string, number>;
  waitstaffLastPaidAt?: Record<string, number>;
  isDeliveryFeeActive?: boolean;
  freeDeliveryToleranceKm?: number;
  deliveryFeeRules?: { upToKm: number; fee: number }[];
  returnFeePercent?: number;
  digitalMenuPaymentMethods?: PaymentMethod[];
  allowSchedulingWhenClosed?: boolean;
  
  // Roleta de Sorteios
  isRouletteActive?: boolean;
  isRouletteActivePos?: boolean;
  rouletteMinPurchaseValue?: number;
  roulettePrizes?: RoulettePrize[];
  
  // Taxas de Pagamento no Local (Débito e Crédito Parcelado)
  applyCardFeesOnLocalPayment?: boolean;
  debitFeePercent?: number;
  creditInstallmentFees?: Record<string, number>;
  maxCreditInstallments?: number;
  
  // Integrações
  focusNfeToken?: string;
  focusNfeEnvironment?: 'production' | 'homologation';
  focusNfeCertificate?: string;
  focusNfeTaxReformActive?: boolean;
  focusNfeTaxRegime?: 'SIMPLES' | 'REGIME_NORMAL';
  focusNfeIbsAliquot?: number;
  focusNfeIbsUfAliquot?: number;
  focusNfeIbsMunAliquot?: number;
  focusNfeCbsAliquot?: number;
  focusNfeIbsCbsCstDefault?: string;
  focusNfeIbsCbsClassTribDefault?: string;
  onlinePaymentProvider?: 'mercado_pago';
  onlinePaymentAccessToken?: string;
  onlinePaymentPublicKey?: string;
  mercadoPagoWebhookSecret?: string;
  isOnlinePaymentActive?: boolean;
  mercadoPagoPointDeviceId?: string;
  syncIntervals?: {
    pos?: number;
    waitress?: number;
    kitchen?: number;
    delivery?: number;
    tv?: number;
    admin?: number;
  };
  
  // Limites do Ecossistema
  maxOrdersPerMonth?: number;
  maxProducts?: number;
  maxUsers?: number;
  dataRetentionDays?: number;
  lockedFeatures?: ('ONLINE_PAYMENT' | 'NFE')[];

  // Automação de Cobrança do Ecossistema
  billing?: StoreBillingConfig;
}

export type EcosystemBillingCycle = 'MONTHLY' | 'ANNUAL';
export type EcosystemPaymentMethod = 'PIX' | 'LINK_CHECKOUT' | 'BOTH';

export interface StoreBillingConfig {
  isAutoBillingActive: boolean;
  paymentMethod: EcosystemPaymentMethod;
  monthlyFee: number;
  billingCycle: EcosystemBillingCycle;
  annualDiscountPercent: number;
  dueDay: number;
  nextDueAt?: number;
  lastPaidAt?: number;
  lastPaymentId?: string;
}

export interface RoulettePrize {
  id: string;
  label: string;
  type: 'discount' | 'item' | 'try_again';
  value: number; // percentage value if discount
  productId?: string; // product id if free item
  probability: number; // percentage probability, e.g. 20 for 20%
}
