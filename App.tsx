
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { HashRouter, Routes, Route, Link, useLocation, Navigate, Outlet, useSearchParams } from 'react-router-dom';
import { 
  LayoutDashboard, 
  ShoppingCart, 
  Settings, 
  PlusCircle, 
  LogOut,
  Loader2,
  UserRound,
  ExternalLink,
  Utensils,
  Tv,
  Users,
  Zap,
  ChefHat,
  Wifi,
  WifiOff,
  RefreshCw,
  Bell,
  ShieldAlert,
  MessageCircle,
  AlertTriangle,
  Truck,
  CheckCircle2,
  Tag,
  Clock,
  CreditCard,
  X
} from 'lucide-react';
import { supabase } from './lib/supabase.ts';
import { getComboItems } from './lib/formatters.ts';
import { getStoreBillingStatus, StoreBillingStatus } from './lib/billing.ts';
import { StoreBillingModal } from './components/StoreBillingModal.tsx';
import { Product, Order, StoreSettings, Waitstaff, OrderStatus, StoreProfile } from './types.ts';
import { INITIAL_SETTINGS } from './constants.ts';

// Pages
const AdminDashboard = React.lazy(() => import('./pages/AdminDashboard.tsx'));
const MenuManagement = React.lazy(() => import('./pages/MenuManagement.tsx'));
const OrdersList = React.lazy(() => import('./pages/OrdersList.tsx'));
const StoreSettingsPage = React.lazy(() => import('./pages/StoreSettingsPage.tsx'));
const DigitalMenu = React.lazy(() => import('./pages/DigitalMenu.tsx'));
const TVBoard = React.lazy(() => import('./pages/TVBoard.tsx'));
const AttendantPanel = React.lazy(() => import('./pages/AttendantPanel.tsx'));
const LoginPage = React.lazy(() => import('./pages/LoginPage.tsx'));
const WaitstaffManagement = React.lazy(() => import('./pages/WaitstaffManagement.tsx'));
const CustomerManagement = React.lazy(() => import('./pages/CustomerManagement.tsx').then(module => ({ default: module.CustomerManagement })));
const POS = React.lazy(() => import('./pages/POS.tsx'));
const DeliveryPanel = React.lazy(() => import('./pages/DeliveryPanel.tsx'));
const KitchenBoard = React.lazy(() => import('./pages/KitchenBoard.tsx'));
const SuperAdminPanel = React.lazy(() => import('./pages/SuperAdminPanel.tsx'));
const IntegrationsPage = React.lazy(() => import('./pages/IntegrationsPage.tsx'));
const LabelGenerator = React.lazy(() => import('./pages/LabelGenerator.tsx').then(module => ({ default: module.LabelGenerator })));

const SOUNDS = {
  NEW_ORDER: 'https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3',
  ORDER_READY: 'https://assets.mixkit.co/active_storage/sfx/951/951-preview.mp3'
};

const SESSION_KEY = 'gc-conveniencia-session-v2';
// Removed METADATA_CACHE_KEY as per user request to disable menu cache
const ORDERS_CACHE_KEY = 'gc-orders-cache-v2';

export default function App() {
  return (
    <HashRouter>
      <StoreContext />
    </HashRouter>
  );
}

function StoreContext() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  
  const storeSlug = useMemo(() => {
    const slug = searchParams.get('loja');
    if (slug) {
      try {
        localStorage.setItem('last_store_slug', slug);
        localStorage.setItem('storeSlug', slug);
      } catch (e) {}
      return slug;
    }
    const urlParams = new URLSearchParams(window.location.search);
    const mainSlug = urlParams.get('loja');
    if (mainSlug) {
      try {
        localStorage.setItem('last_store_slug', mainSlug);
        localStorage.setItem('storeSlug', mainSlug);
      } catch (e) {}
      return mainSlug;
    }
    const hashPart = window.location.hash.split('?')[1];
    if (hashPart) {
        const hashParams = new URLSearchParams(hashPart);
        const hashSlug = hashParams.get('loja');
        if (hashSlug) {
          try {
            localStorage.setItem('last_store_slug', hashSlug);
            localStorage.setItem('storeSlug', hashSlug);
          } catch (e) {}
          return hashSlug;
        }
    }
    // Somente usa o cache se um módulo específico (?type=...) foi aberto via atalho sem ?loja=
    const explicitType = urlParams.get('type') || searchParams.get('type');
    if (explicitType) {
      try {
        const cached = localStorage.getItem('last_store_slug') || localStorage.getItem('storeSlug');
        if (cached) return cached;
      } catch (e) {}
    }

    return null;
  }, [searchParams, location]);
  
  useEffect(() => {
    document.title = "Produto DevARO";
  }, []);

  const [currentStore, setCurrentStore] = useState<StoreProfile | null>(null);
  const [loadingStore, setLoadingStore] = useState(!!storeSlug);
  const [storeError, setStoreError] = useState<{message: string, isSuspended: boolean} | null>(null);
  const [isBillingModalOpen, setIsBillingModalOpen] = useState(false);
  const [isBillingReminderDismissed, setIsBillingReminderDismissed] = useState(false);
  const [billingNow, setBillingNow] = useState(() => Date.now());

  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(INITIAL_SETTINGS);
  const [categories, setCategories] = useState<string[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [backendStatus, setBackendStatus] = useState<'checking' | 'ok' | 'fail'>('checking');

  const billingStatus = useMemo<StoreBillingStatus | null>(() => {
    if (!currentStore) return null;
    return getStoreBillingStatus(settings, currentStore.isActive ?? true, billingNow);
  }, [currentStore, settings, billingNow]);

  useEffect(() => {
    if (!billingStatus?.isAutoBillingActive) return;
    const timer = setInterval(() => {
      if (!document.hidden) setBillingNow(Date.now());
    }, 60000);
    return () => clearInterval(timer);
  }, [billingStatus?.isAutoBillingActive]);
  
  // Diagnostic backend check
  useEffect(() => {
    const checkBackend = async () => {
      try {
        const resp = await fetch('/api-health', { 
            method: 'GET',
            headers: { 'Cache-Control': 'no-cache' }
        });
        if (resp.ok) {
            setBackendStatus('ok');
            console.log('%c[BACKEND] OK - Rotas de API ativas.', 'color: #10b981; font-weight: bold;');
        } else {
            setBackendStatus('fail');
            console.error('[BACKEND] Erro 404/Fail - O servidor não está respondendo corretamente.');
        }
      } catch (e) {
        setBackendStatus('fail');
        console.error('[BACKEND] Erro crítico de conexão com o servidor.', e);
      }
    };
    checkBackend();
  }, []);

  const [adminUser, setAdminUser] = useState<Waitstaff | null>(() => {
    try {
      const saved = localStorage.getItem(SESSION_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      console.error("Error parsing session:", e);
      return null;
    }
  });

  const [activeTable, setActiveTable] = useState<string | null>(null);
  const initialLoadRef = useRef(true);
  const ordersRef = useRef<Order[]>([]);
  const syncIntervalRef = useRef<any>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<number>(Date.now());

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleSetUser = (user: Waitstaff | null) => {
    if (user) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
    setAdminUser(user);
  };

  // Security: Ensure user session matches current store
  useEffect(() => {
    if (adminUser && currentStore && adminUser.store_id && adminUser.store_id !== currentStore.id) {
      const protectedPaths = ['/pdv', '/atendimento', '/entregas', '/cozinha', '/tv'];
      const isAdminPath = location.pathname === '/' || location.pathname.startsWith('/pedidos') || location.pathname.startsWith('/cardapio-admin');
      
      if (protectedPaths.includes(location.pathname) || isAdminPath) {
        console.warn("Security: User store mismatch detected. Clearing session.");
        handleSetUser(null);
      }
    }
  }, [adminUser, currentStore, location.pathname]);

  const playAudio = (url: string) => {
    if (location.pathname.startsWith('/cardapio') || location.pathname.startsWith('/pagamento-ok')) return;
    const audio = new Audio(url);
    audio.crossOrigin = "anonymous";
    audio.play().catch(e => console.warn('Som bloqueado:', e));
  };

  const applyColors = useCallback((s: StoreSettings) => {
    document.documentElement.style.setProperty('--primary-color', s.primaryColor || '#001F3F');
    document.documentElement.style.setProperty('--secondary-color', s.secondaryColor || '#FFD700');
  }, []);

  useEffect(() => {
    if (storeSlug) {
      fetchStoreContext(storeSlug);
    } else {
      setLoadingStore(false);
      applyColors(INITIAL_SETTINGS);
      (supabase as any).disconnectStore();
    }
  }, [storeSlug, applyColors]);

  useEffect(() => {
    if (!settings.shiftAutomation || !settings.operatingHours || !currentStore) return;

    const checkAutomation = () => {
      const now = new Date();
      const day = now.getDay();
      const todayConfig = settings.operatingHours![day];

      let isOpen = false;
      if (todayConfig && todayConfig.isOpen) {
        const parseTime = (timeStr: string) => {
          const [h, m] = (timeStr || "00:00").split(':').map(Number);
          return h * 60 + m;
        };

        const nowMins = now.getHours() * 60 + now.getMinutes();
        const openMins = parseTime(todayConfig.openTime || "08:00");
        const closeMins = parseTime(todayConfig.closeTime || "18:00");

        if (closeMins < openMins) {
          // Passes midnight (e.g. 18:00 to 02:00)
          if (nowMins >= openMins || nowMins <= closeMins) isOpen = true;
        } else {
          // Same day (e.g. 08:00 to 18:00)
          if (nowMins >= openMins && nowMins <= closeMins) isOpen = true;
        }
      }

      if (settings.isStoreOpen !== isOpen) {
        // Only update if changed
        setSettings(prev => ({ ...prev, isStoreOpen: isOpen }));
        setEcosystemUsage(prev => ({...prev})); // trigger rerender if needed
      }
    };

    checkAutomation();
    const interval = setInterval(checkAutomation, 60000); // Check every minute
    return () => clearInterval(interval);
  }, [settings.shiftAutomation, settings.operatingHours, settings.isStoreOpen, currentStore]);

  const saveStoreProfileCache = useCallback((slugKey: string, profile: StoreProfile) => {
    const key = `store_profile_${slugKey.toLowerCase()}`;
    const payload = JSON.stringify(profile);
    try {
      localStorage.setItem(key, payload);
      return;
    } catch {
      try {
        // Evict stale profiles for other slugs and heavy order cache to free space on mobile
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('store_profile_') && k !== key) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach(k => localStorage.removeItem(k));
        localStorage.removeItem(ORDERS_CACHE_KEY);
        localStorage.setItem(key, payload);
      } catch {
        // Fallback: store lightweight profile without duplicate image strings, or skip silently
        try {
          const slimProfile = { ...profile, logoUrl: '', bannerUrl: '' };
          localStorage.setItem(key, JSON.stringify(slimProfile));
        } catch {}
      }
    }
  }, []);

  const fetchStoreContext = async (slug: string) => {
    setLoadingStore(true);
    setStoreError(null);
    try {
      // Normalize slug to lowercase and trimmed to avoid whitespace/case-sensitivity issues
      const rawTrimmedSlug = slug.trim();
      const normalizedSlug = rawTrimmedSlug.toLowerCase();

      // Try to get from cache first if offline or just to show something fast
      let cachedStore: string | null = null;
      try {
        cachedStore = localStorage.getItem(`store_profile_${normalizedSlug}`);
      } catch {}
      if (cachedStore) {
          try {
              const parsed = JSON.parse(cachedStore);
              const mergedSettings = { ...INITIAL_SETTINGS, ...(parsed.settings || {}) };
              setCurrentStore(parsed);
              setSettings(mergedSettings);
              applyColors(mergedSettings);
              
              if (parsed.dbUrl && parsed.dbAuthToken) {
                  (supabase as any).connectToStore(parsed.dbUrl, parsed.dbAuthToken);
                  // Run cleanup in background once a day
                  const lastCleanup = localStorage.getItem(`last_cleanup_${parsed.id}`);
                  const today = new Date().toISOString().split('T')[0];
                  if (lastCleanup !== today) {
                      localStorage.setItem(`last_cleanup_${parsed.id}`, today);
                      (supabase as any).cleanupOldData(parsed.id, mergedSettings.dataRetentionDays || 40);
                  }
              } else {
                  (supabase as any).disconnectStore();
              }
          } catch (e) {
              console.error("Error parsing cached store:", e);
          }

          if (!navigator.onLine) {
              setLoadingStore(false);
              return;
          }
      }

      if (!navigator.onLine) {
          if (!cachedStore) setStoreError({message: 'Sem conexão com a internet.', isSuspended: false});
          setLoadingStore(false);
          return;
      }

      console.log(`Fetching store profile for slug: ${normalizedSlug}`);

      let { data, error } = await supabase
        .from('store_profiles')
        .select('*')
        .eq('slug', normalizedSlug)
        .maybeSingle();

      if (!error && !data && rawTrimmedSlug !== normalizedSlug) {
        const fallbackRes = await supabase
          .from('store_profiles')
          .select('*')
          .eq('slug', rawTrimmedSlug)
          .maybeSingle();
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

      if (error) {
          console.error("Error fetching store:", error);
          throw error;
      }
      
      if (!data) {
        console.warn(`Store not found for slug: ${normalizedSlug}`);
        setStoreError({message: `Loja não encontrada (slug: ${normalizedSlug}). Verifique o endereço.`, isSuspended: false});
      } else {
        const storeData = data as any;
        let parsedSettings: any = {};
        if (typeof storeData.settings === 'string') {
            try {
                parsedSettings = JSON.parse(storeData.settings);
            } catch (e) {
                console.error("Error parsing store settings:", e);
            }
        } else if (storeData.settings) {
            parsedSettings = storeData.settings;
        }
        
        let mergedSettings = { ...INITIAL_SETTINGS, ...parsedSettings };
        let isStoreActive = Boolean(storeData.isActive ?? storeData.isactive ?? true);

        let fullStoreData: StoreProfile = { 
          ...storeData, 
          isActive: isStoreActive,
          settings: mergedSettings 
        };

        // Handle Checkout Pro redirect back (?loja=...&billing_payment=success&payment_id=...)
        try {
          const mainParams = new URLSearchParams(window.location.search);
          const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
          const hashParams = new URLSearchParams(hashQuery);
          const billingPaymentFlag = mainParams.get('billing_payment') || hashParams.get('billing_payment');
          const returnedPaymentId = mainParams.get('payment_id') || mainParams.get('collection_id') || hashParams.get('payment_id') || hashParams.get('collection_id');

          if (billingPaymentFlag === 'success' && returnedPaymentId && fullStoreData.id) {
            const verifyResp = await fetch(`/api/ecosystem-billing/verify-payment/${encodeURIComponent(returnedPaymentId)}?storeId=${encodeURIComponent(fullStoreData.id)}`);
            const verifyData = await verifyResp.json();
            if (verifyData?.approved && verifyData?.store) {
              const verifiedSettings = { ...INITIAL_SETTINGS, ...(verifyData.store.settings || {}) };
              fullStoreData = {
                ...fullStoreData,
                ...verifyData.store,
                isActive: true,
                settings: verifiedSettings
              };
              mergedSettings = verifiedSettings;
              isStoreActive = true;
            }
            const cleanUrl = `${window.location.pathname}?loja=${encodeURIComponent(normalizedSlug)}${window.location.hash.split('?')[0] || ''}`;
            window.history.replaceState({}, document.title, cleanUrl);
          }
        } catch (billingErr) {
          console.warn('Erro ao verificar retorno do pagamento da assinatura:', billingErr);
        }

        const resolvedBilling = getStoreBillingStatus(mergedSettings, isStoreActive, Date.now());
        setBillingNow(Date.now());

        if (!isStoreActive && !(resolvedBilling.isAutoBillingActive && resolvedBilling.charge.finalAmount > 0)) {
          setStoreError({message: 'Esta conta está temporariamente suspensa.', isSuspended: true});
          return;
        }

        setStoreError(null);
        setCurrentStore(fullStoreData);
        setSettings(mergedSettings);
        applyColors(mergedSettings);
        
        // Connect to specific DB only when not blocked by overdue billing
        if (!resolvedBilling.isBlockedByBilling) {
          if (fullStoreData.dbUrl && fullStoreData.dbAuthToken) {
              console.log("Connecting to dedicated DB for store:", fullStoreData.name);
              (supabase as any).connectToStore(fullStoreData.dbUrl, fullStoreData.dbAuthToken);
              // Run cleanup in background once a day
              try {
                const lastCleanup = localStorage.getItem(`last_cleanup_${fullStoreData.id}`);
                const today = new Date().toISOString().split('T')[0];
                if (lastCleanup !== today) {
                    localStorage.setItem(`last_cleanup_${fullStoreData.id}`, today);
                    (supabase as any).cleanupOldData(fullStoreData.id, mergedSettings.dataRetentionDays || 40);
                }
              } catch {}
          }
        } else {
          (supabase as any).disconnectStore();
        }

        // Cache store profile safely without crashing on mobile storage quota limits
        saveStoreProfileCache(normalizedSlug, fullStoreData);
        try {
          localStorage.setItem('storeId', fullStoreData.id);
          localStorage.setItem('last_store_slug', normalizedSlug);
          localStorage.setItem('storeSlug', normalizedSlug);
        } catch {}
      }
    } catch (err: any) {
      console.error("Critical error loading store:", err);
      setStoreError({message: 'Erro ao carregar unidade. Tente recarregar a página.', isSuspended: false});
    } finally {
      setLoadingStore(false);
    }
  };

  const mapOrderFromDb = useCallback((dbOrder: any): Order => {
    let items = [];
    if (typeof dbOrder.items === 'string') {
        try {
            items = JSON.parse(dbOrder.items);
        } catch (e) {
            console.error("Error parsing items for order", dbOrder.id, e);
        }
    } else if (Array.isArray(dbOrder.items)) {
        items = dbOrder.items;
    }

    return {
      id: dbOrder.id ? dbOrder.id.toString() : crypto.randomUUID(),
      type: dbOrder.type || 'BALCAO',
      items: items,
      status: dbOrder.status || 'NOVO',
      total: Number(dbOrder.total || 0),
      createdAt: Number(dbOrder.createdAt || dbOrder.createdat || dbOrder.created_at || Date.now()),
      tableNumber: dbOrder.tableNumber || dbOrder.tablenumber || dbOrder.table_number,
      customerName: dbOrder.customerName || dbOrder.customername || dbOrder.customer_name,
      customerPhone: dbOrder.customerPhone || dbOrder.customerphone || dbOrder.customer_phone,
      deliveryAddress: dbOrder.deliveryAddress || dbOrder.deliveryaddress || dbOrder.delivery_address,
      paymentMethod: dbOrder.paymentMethod || dbOrder.paymentmethod || dbOrder.payment_method,
      notes: dbOrder.notes,
      changeFor: Number(dbOrder.changeFor || dbOrder.changefor || dbOrder.change_for || 0),
      waitstaffName: dbOrder.waitstaffName || dbOrder.waitstaffname || dbOrder.waitstaff_name,
      couponApplied: dbOrder.couponApplied || dbOrder.couponapplied || dbOrder.coupon_applied,
      discountAmount: Number(dbOrder.discountAmount || dbOrder.discountamount || dbOrder.discount_amount || 0),
      isSynced: true,
      deliveryDriverId: dbOrder.deliveryDriverId || dbOrder.deliverydriverid || dbOrder.delivery_driver_id,
      displayId: (dbOrder.displayId || dbOrder.displayid || dbOrder.display_id)?.toString(),
      paymentDetails: dbOrder.paymentDetails || dbOrder.paymentdetails || dbOrder.payment_details,
      referencePoint: dbOrder.referencePoint || dbOrder.referencepoint || dbOrder.reference_point,
      session_id: dbOrder.session_id,
      deliveryFee: Number(dbOrder.deliveryFee || dbOrder.deliveryfee || dbOrder.delivery_fee || 0),
      serviceFee: Number(dbOrder.serviceFee || dbOrder.servicefee || dbOrder.service_fee || 0),
      originAddress: dbOrder.originAddress || dbOrder.originaddress || dbOrder.origin_address,
      cardFee: Number(dbOrder.cardFee || dbOrder.cardfee || dbOrder.card_fee || (() => {
        if (dbOrder.paymentDetails) {
          try {
            const parsed = JSON.parse(dbOrder.paymentDetails);
            if (Array.isArray(parsed)) {
              return parsed.reduce((acc: number, p: any) => acc + (Number(p.feeAmount) || 0), 0);
            }
          } catch (e) {}
        }
        return 0;
      })()),
      installments: dbOrder.installments || dbOrder.installments_count || (() => {
        if (dbOrder.paymentDetails) {
          try {
            const parsed = JSON.parse(dbOrder.paymentDetails);
            if (Array.isArray(parsed)) {
              const cardP = parsed.find((p: any) => p.installments);
              if (cardP) return Number(cardP.installments);
            }
          } catch (e) {}
        }
        return undefined;
      })(),
      stockDeducted: dbOrder.stockDeducted === 1 || dbOrder.stockdeducted === 1 || dbOrder.stock_deducted === 1 || dbOrder.stockDeducted === true || dbOrder.stockdeducted === true || dbOrder.stock_deducted === true,
      hasReturn: dbOrder.hasReturn === 1 || dbOrder.hasreturn === 1 || dbOrder.has_return === 1 || dbOrder.hasReturn === true || dbOrder.hasreturn === true || dbOrder.has_return === true,
      returnStatus: dbOrder.returnStatus || dbOrder.returnstatus || dbOrder.return_status,
      scheduledTime: dbOrder.scheduledTime || dbOrder.scheduledtime || dbOrder.scheduled_time,
      nfce_reference: dbOrder.nfce_reference,
      nfce_status: dbOrder.nfce_status,
      customerCpf: dbOrder.customerCpf || dbOrder.customercpf || dbOrder.customer_cpf
    };
  }, []);

  const mapProductFromDb = useCallback((p: any): Product => ({
    id: p.id ? p.id.toString() : (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substr(2, 9)),
    name: p.name || 'Sem nome',
    description: p.description || '',
    price: Number(p.price || 0),
    costPrice: p.costPrice != null ? Number(p.costPrice) : (p.cost_price != null ? Number(p.cost_price) : 0),
    category: p.category || 'Geral',
    imageUrl: p.imageUrl || p.imageurl || p.image_url || '',
    imageUrl2: p.imageUrl2 || p.imageurl2 || p.image_url2 || '',
    isActive: p.isActive ?? p.isactive ?? p.is_active ?? true,
    featuredDay: p.featuredDay ?? p.featuredday ?? p.featured_day,
    featuredDays: (() => {
      const field = p.featuredDays ?? p.featureddays ?? p.featured_days;
      if (!field) return undefined;
      try {
        return typeof field === 'string' ? JSON.parse(field) : field;
      } catch (e) {
        return undefined;
      }
    })(),
    isByWeight: p.isByWeight ?? p.isbyweight ?? p.is_by_weight ?? false,
    showInMenu: p.showInMenu ?? p.showinmenu ?? p.show_in_menu ?? true,
    barcode: p.barcode || undefined,
    stock: p.stock != null ? Number(p.stock) : undefined,
    fractions: p.fractions != null ? Number(p.fractions) : undefined,
    units: p.units != null ? Number(p.units) : undefined,
    minOrderQuantity: p.minOrderQuantity != null ? Number(p.minOrderQuantity) : (p.units != null && Number(p.units) > 0 ? Number(p.units) : undefined),
    fractionPrice: p.fractionPrice != null || p.fractionprice != null || p.fraction_price != null ? Number(p.fractionPrice || p.fractionprice || p.fraction_price) : undefined,
    ncm: p.ncm || undefined,
    cfop: p.cfop || undefined,
    icms_situacao_tributaria: p.icms_situacao_tributaria || p.icms_situacaotributaria || undefined,
    isFeatured: p.isFeatured === 1 || p.isFeatured === true || p.isfeatured === 1 || p.isfeatured === true || p.is_featured === 1 || p.is_featured === true || (p.featuredDays && (Array.isArray(p.featuredDays) ? p.featuredDays.length > 0 : true)) || (p.featuredDay !== null && p.featuredDay !== undefined && p.featuredDay !== -1),
    isHighlight: p.isHighlight === 1 || p.isHighlight === true || p.ishighlight === 1 || p.ishighlight === true || p.is_highlight === 1 || p.is_highlight === true,
    isCombo: p.isCombo === 1 || p.isCombo === true || p.iscombo === 1 || p.iscombo === true,
    comboItems: (() => {
      const field = p.comboItems || p.comboitems || p.combo_items;
      if (!field) return undefined;
      try {
        return typeof field === 'string' ? JSON.parse(field) : field;
      } catch (e) {
        return undefined;
      }
    })(),
    complements: (() => {
      if (!p.complements) return undefined;
      try {
        return typeof p.complements === 'string' ? JSON.parse(p.complements) : p.complements;
      } catch (e) {
        return undefined;
      }
    })()
  }), []);

  const [ecosystemUsage, setEcosystemUsage] = useState({
    ordersThisMonth: 0,
    productsCount: 0,
    usersCount: 0
  });
  const ecosystemLoadedRef = useRef<string | null>(null);

  const isStaffSessionActive = Boolean(
    adminUser && currentStore && (!adminUser.store_id || adminUser.store_id === currentStore.id)
  );

  const loadEcosystemUsage = useCallback(async () => {
    if (!currentStore) return;
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const [ordersRes, productsRes, usersRes] = await Promise.all([
       supabase.from('orders').select('COUNT(*) as count').eq('store_id', currentStore.id).gte('createdAt', startOfMonth),
       supabase.from('products').select('COUNT(*) as count').eq('store_id', currentStore.id),
       supabase.from('waitstaff').select('COUNT(*) as count').eq('store_id', currentStore.id)
    ]);
    
    const ordersCount = ordersRes.data?.[0]?.count || 0;
    const productsCount = productsRes.data?.[0]?.count || 0;
    const usersCount = usersRes.data?.[0]?.count || 0;

    ecosystemLoadedRef.current = currentStore.id;
    setEcosystemUsage({
       ordersThisMonth: ordersCount,
       productsCount: productsCount,
       usersCount: usersCount + 1 // Add 1 for the main store owner account
    });
  }, [currentStore]);

  useEffect(() => {
    // Only fetch dashboard quota usage counts for staff/admin views, not public /cardapio customers or blocked stores
    const isPublicCardapio = location.pathname.startsWith('/cardapio') && !isStaffSessionActive;
    if (!currentStore || isPublicCardapio || billingStatus?.isBlockedByBilling) return;
    if (ecosystemLoadedRef.current === currentStore.id) return;
    loadEcosystemUsage();
  }, [currentStore, isStaffSessionActive, location.pathname, loadEcosystemUsage, billingStatus?.isBlockedByBilling]);

  const lastSyncTimeRef = useRef<number>(0);

  const syncOrders = useCallback(async () => {
    if (!currentStore || billingStatus?.isBlockedByBilling) return;
    if (document.hidden) return; 
    if (!navigator.onLine) return;

    // External non-staff /cardapio visitors fetch only their own orders in DigitalMenu;
    // skipping store-wide orders polling avoids high database read cost.
    if (location.pathname.startsWith('/cardapio') && !isStaffSessionActive) {
      return;
    }

    // Se a automação de funcionamento estiver ativa e a loja estiver fechada, desativa o sincronismo periódico
    if (settings?.shiftAutomation && !settings?.isStoreOpen) {
      return;
    }

    setIsSyncing(true);
    const syncStartTime = Date.now();
    try {
      console.log("Syncing orders for store:", currentStore.id);
      
      let query = supabase.from('orders').select('*').eq('store_id', currentStore.id);
      
      if (initialLoadRef.current || lastSyncTimeRef.current === 0) {
        query = query.gte('createdAt', Date.now() - 24 * 60 * 60 * 1000).order('createdAt', { ascending: false }).limit(200);
      } else {
        query = query.gte('updatedAt', lastSyncTimeRef.current - 5000).order('updatedAt', { ascending: false });
      }

      const { data, error } = await query;

      if (error) {
        console.error("Error syncing orders:", error);
        throw error;
      }
      
      console.log("Orders fetched:", data?.length);

      if (data && data.length > 0) {
        const fetchedOrders = data.map(mapOrderFromDb);
        let finalOrders = fetchedOrders;

        if (!initialLoadRef.current && lastSyncTimeRef.current > 0) {
            // Delta update
            finalOrders = [...ordersRef.current];
            fetchedOrders.forEach(newOrder => {
                const idx = finalOrders.findIndex(o => 
                  String(o.id) === String(newOrder.id) ||
                  (o.displayId && newOrder.displayId && String(o.displayId) === String(newOrder.displayId) && Math.abs((Number(o.createdAt) || 0) - (Number(newOrder.createdAt) || 0)) < 60000)
                );
                if (idx > -1) {
                    const oldStatus = finalOrders[idx].status;
                    finalOrders[idx] = newOrder;
                    if (oldStatus !== 'PRONTO' && newOrder.status === 'PRONTO') playAudio(SOUNDS.ORDER_READY);
                } else {
                    finalOrders.push(newOrder);
                    playAudio(SOUNDS.NEW_ORDER);
                }
            });
            // Sort to maintain newest first
            finalOrders.sort((a, b) => b.createdAt - a.createdAt);
        } else {
             // Initial load: don't play sounds for old orders
        }

        // Global deduplication to strictly guarantee no duplicate orders in memory or storage
        const seenOrderMap = new Map<string, Order>();
        finalOrders.forEach(order => {
          const idKey = String(order.id);
          if (!seenOrderMap.has(idKey)) {
            seenOrderMap.set(idKey, order);
          }
        });
        const dedupedOrders = Array.from(seenOrderMap.values());

        ordersRef.current = dedupedOrders;
        setOrders(dedupedOrders);
        localStorage.setItem(`${ORDERS_CACHE_KEY}_${currentStore.id}`, JSON.stringify(dedupedOrders));
      }

      initialLoadRef.current = false;
      lastSyncTimeRef.current = syncStartTime;
      setLastSyncTime(syncStartTime);
    } catch (err) { console.warn('Erro Sync', err); }
    finally { setIsSyncing(false); }
  }, [currentStore, billingStatus?.isBlockedByBilling, mapOrderFromDb, settings?.shiftAutomation, settings?.isStoreOpen, location.pathname, isStaffSessionActive]);

  useEffect(() => {
    if (!currentStore || billingStatus?.isBlockedByBilling) return;

    // Load products and categories from cache immediately for instant startup
    const cachedProducts = localStorage.getItem(`products_cache_${currentStore.id}`);
    const cachedCategories = localStorage.getItem(`categories_cache_${currentStore.id}`);
    
    if (cachedProducts) {
      try {
        setProducts(JSON.parse(cachedProducts).map(mapProductFromDb));
      } catch (e) {
        console.error("Error parsing cached products:", e);
      }
    }
    if (cachedCategories) {
      try {
        const parsed = JSON.parse(cachedCategories);
        if (Array.isArray(parsed)) {
          const cleanCats = parsed.map((item: any) => typeof item === 'object' && item !== null ? item.name : item).filter(Boolean);
          setCategories(cleanCats);
        }
      } catch (e) {
        console.error("Error parsing cached categories:", e);
      }
    }

    const fetchMetadata = async () => {
      if (!navigator.onLine) return;

      try {
        const [pRes, cRes] = await Promise.all([
          supabase.from('products').select('*').eq('store_id', currentStore.id),
          supabase.from('categories').select('*').eq('store_id', currentStore.id)
        ]);
        
        let productCats: string[] = [];
        if (pRes.error) {
            console.error("Error fetching products:", pRes.error);
        } else if (pRes.data) {
          const mappedP = pRes.data.map(mapProductFromDb);
          setProducts(mappedP);
          localStorage.setItem(`products_cache_${currentStore.id}`, JSON.stringify(pRes.data));
          productCats = mappedP.map((p: any) => (p.category || '').trim()).filter(Boolean);
        }

        let dbCats: string[] = [];
        if (cRes.error) {
            console.error("Error fetching categories:", cRes.error);
        } else if (cRes.data) {
          dbCats = cRes.data.map((c: any) => c.name).filter(Boolean);
        }

        const combinedCats = Array.from(new Set([...dbCats, ...productCats]));
        if (combinedCats.length > 0) {
          setCategories(combinedCats);
          localStorage.setItem(`categories_cache_${currentStore.id}`, JSON.stringify(combinedCats));
        }
      } catch (err: any) {
          console.error("Error fetching metadata:", err);
      }
    };

    fetchMetadata();
  }, [currentStore, billingStatus?.isBlockedByBilling, mapProductFromDb]);

  useEffect(() => {
    if (!currentStore || billingStatus?.isBlockedByBilling) {
      if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
      return;
    }

    const isPublicCardapio = location.pathname.startsWith('/cardapio') && !isStaffSessionActive;
    if (isPublicCardapio) {
      if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
      return;
    }

    // Load orders from cache immediately
    const cachedOrders = localStorage.getItem(`${ORDERS_CACHE_KEY}_${currentStore.id}`);
    if (cachedOrders) {
        try {
            const parsed = JSON.parse(cachedOrders);
            setOrders(parsed);
            ordersRef.current = parsed;
        } catch (e) {
            console.error("Error parsing cached orders:", e);
        }
    }

    syncOrders();

    const startPolling = () => {
      const syncs = settings?.syncIntervals;
      let intervalSec = 30;

      if (location.pathname.includes('/cozinha')) intervalSec = syncs?.kitchen || 60;
      else if (location.pathname.includes('/tv')) intervalSec = syncs?.tv || 60;
      else if (location.pathname.includes('/atendimento')) intervalSec = syncs?.waitress || 60;
      else if (location.pathname.includes('/pdv')) intervalSec = syncs?.pos || 60;
      else if (location.pathname.includes('/entregas')) intervalSec = syncs?.delivery || 60;
      else if (location.pathname === '/' || location.pathname.includes('/pedidos')) intervalSec = syncs?.admin || 60;
      
      const intervalMs = intervalSec * 1000;
      if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
      syncIntervalRef.current = setInterval(syncOrders, intervalMs); 
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
      } else {
        syncOrders();
        startPolling();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    startPolling();

    return () => {
      if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentStore, billingStatus?.isBlockedByBilling, mapOrderFromDb, mapProductFromDb, syncOrders, settings?.syncIntervals, location.pathname, isStaffSessionActive]);

  const addOrder = async (order: Order) => {
    if (settings?.maxOrdersPerMonth && currentStore?.id) {
      let currentOrdersCount = ecosystemUsage.ordersThisMonth;
      if (ecosystemLoadedRef.current !== currentStore.id) {
        const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
        const { data } = await supabase
          .from('orders')
          .select('COUNT(*) as count')
          .eq('store_id', currentStore.id)
          .gte('createdAt', startOfMonth);
        currentOrdersCount = data?.[0]?.count || 0;
        ecosystemLoadedRef.current = currentStore.id;
        setEcosystemUsage(prev => ({ ...prev, ordersThisMonth: currentOrdersCount }));
      }

      if (currentOrdersCount >= settings.maxOrdersPerMonth) {
        alert("Seu limite máximo de pedidos para este mês foi atingido. Entre em contato com seu consultor para fazer um upgrade do seu plano.");
        return false;
      }
    }

    const dbOrder = {
      id: Number(order.id),
      store_id: currentStore?.id,
      type: order.type,
      items: JSON.stringify(order.items),
      status: order.status,
      total: order.total,
      createdAt: order.createdAt,
      notes: order.notes,
      tableNumber: order.tableNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerId: order.customerId,
      deliveryAddress: order.deliveryAddress,
      referencePoint: order.referencePoint,
      paymentMethod: order.paymentMethod,
      waitstaffName: order.waitstaffName,
      changeFor: order.changeFor,
      couponApplied: order.couponApplied,
      discountAmount: order.discountAmount,
      deliveryFee: order.deliveryFee,
      serviceFee: order.serviceFee,
      originAddress: order.originAddress,
      paymentDetails: order.paymentDetails,
      displayId: order.displayId,
      session_id: order.session_id,
      deliveryDriverId: order.deliveryDriverId,
      stockDeducted: order.stockDeducted !== false ? 1 : 0,
      scheduledTime: order.scheduledTime,
      cardFee: order.cardFee,
      installments: order.installments
    };
    await supabase.from('orders').insert([dbOrder]);

    setEcosystemUsage(prev => ({ ...prev, ordersThisMonth: prev.ordersThisMonth + 1 }));

    const mappedOrder = mapOrderFromDb(dbOrder);
    setOrders(prev => {
      const exists = prev.some(o => 
        String(o.id) === String(mappedOrder.id) ||
        (o.displayId && mappedOrder.displayId && String(o.displayId) === String(mappedOrder.displayId) && Math.abs((Number(o.createdAt) || 0) - (Number(mappedOrder.createdAt) || 0)) < 30000)
      );
      if (exists) return prev;
      const updated = [mappedOrder, ...prev];
      ordersRef.current = updated;
      try {
        localStorage.setItem(`${ORDERS_CACHE_KEY}_${currentStore?.id}`, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  };

  const openSessionCacheRef = useRef<{ storeId: string; sessionId: string | null; ts: number; promise?: Promise<string | null> } | null>(null);
  const getCachedOpenSessionId = useCallback(async (storeId: string): Promise<string | null> => {
    const now = Date.now();
    const cached = openSessionCacheRef.current;
    if (cached && cached.storeId === storeId) {
      if (cached.promise) return cached.promise;
      if (now - cached.ts < 5000) return cached.sessionId;
    }
    const promise = (async () => {
      try {
        const { data: openSessions } = await supabase
          .from('register_sessions')
          .select('id')
          .eq('store_id', storeId)
          .eq('status', 'OPEN')
          .order('opened_at', { ascending: false })
          .limit(1);
        const sessionId = openSessions && openSessions.length > 0 ? String(openSessions[0].id) : null;
        openSessionCacheRef.current = { storeId, sessionId, ts: Date.now() };
        return sessionId;
      } catch {
        return null;
      }
    })();
    openSessionCacheRef.current = { storeId, sessionId: null, ts: now, promise };
    return promise;
  }, []);

  const pendingStatusUpdates = useRef(new Set<string>());
  const updateOrderStatus = async (rawId: string, status: OrderStatus, paymentMethod?: string, paymentDetails?: string) => {
    const id = String(rawId);
    if (pendingStatusUpdates.current.has(id + status)) return;
    pendingStatusUpdates.current.add(id + status);

    try {
      console.log("Updating order status:", id, status);
      
      // Always fetch the latest order from the database to ensure we have the correct items
      const { data: latestOrderData, error: fetchError } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
      
      // If the order was deleted from the database (e.g., merged into another order), 
      // we should NOT restore its stock, because the merged order already contains its items.
      if (!latestOrderData && !id.startsWith('local_')) {
          console.warn(`Order ${id} not found in database. It may have been merged and deleted. Skipping stock restoration.`);
          return;
      }

      let order = latestOrderData ? mapOrderFromDb(latestOrderData) : orders.find(o => String(o.id) === id);

      if (order && status === 'CANCELADO' && order.status !== 'CANCELADO') {
        // Prevent race conditions by updating the DB first and checking if it was actually updated
        const { data: updatedOrders, error: updateError } = await supabase
            .from('orders')
            .eq('id', id)
            .neq('status', 'CANCELADO')
            .update({ status: 'CANCELADO' });

        if (updateError) {
            console.error("Error updating order status:", updateError);
            alert("Erro ao atualizar o status do pedido no banco de dados.");
            return;
        }

        const updatedOrder = updatedOrders && updatedOrders.length > 0 ? updatedOrders[0] : null;

        // If updatedOrder is null, it means the order was already CANCELADO in the DB by another process
        if (!updatedOrder && !id.startsWith('local_')) {
            console.warn(`Order ${id} was already cancelled in the database. Skipping stock restoration.`);
            // Still update local state just in case
            setOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o));
            return;
        }

        // Group items by productId to avoid double restoration
        if (order.stockDeducted !== false) {
            const stockRestoration = new Map<string, number>();
            for (const item of order.items) {
                const targetProductId = item.originalProductId || item.productId;
                const prodObj = products.find(p => p.id === targetProductId);
                if (prodObj && prodObj.isCombo && prodObj.comboItems) {
                    const subItems = getComboItems(prodObj.comboItems);
                    for (const comboOf of subItems) {
                        const subProductId = comboOf.productId;
                        const subCurrent = stockRestoration.get(subProductId) || 0;
                        const qtyToAdd = Number(comboOf.quantity || 1) * Number(item.quantity || 1);
                        stockRestoration.set(subProductId, subCurrent + qtyToAdd);
                    }
                } else {
                    const current = stockRestoration.get(targetProductId) || 0;
                    stockRestoration.set(targetProductId, current + Number(item.quantity || 0));
                }

                // Restore complements stock
                if (item.complements && item.complements.length > 0) {
                    for (const cp of item.complements) {
                        const cpCurrent = stockRestoration.get(cp.itemId) || 0;
                        stockRestoration.set(cp.itemId, cpCurrent + (Number(cp.quantity || 0) * Number(item.quantity || 0)));
                    }
                }
            }

            if (stockRestoration.size > 0) {
                const updatedMap = await supabase.batchStockUpdates(stockRestoration);
                if (updatedMap.size > 0) {
                    setProducts(prev => prev.map(p => {
                        const updated = updatedMap.get(p.id);
                        return updated ? { ...p, stock: updated.stock } : p;
                    }));
                }
            }
        }
          
          // Revert cashback if applicable
          if (order.customerId && settings.isCashbackActive) {
              try {
                  const payments = JSON.parse(order.paymentDetails || '[]');
                  const cashbackUsed = payments.find((p: any) => p.method === 'CASHBACK')?.amount || 0;
                  const cashbackPercentage = Number(settings.cashbackPercentage) || 0;
                  const cashbackEarned = Number(order.total) * (cashbackPercentage / 100);
                  
                  if (cashbackEarned > 0 || cashbackUsed > 0) {
                      const { data: customerData } = await supabase.from('customers').eq('id', order.customerId).maybeSingle();
                      if (customerData) {
                          const currentPoints = Number(customerData.points || 0);
                          // Revert: subtract earned, add back used
                          const newPoints = Math.max(0, currentPoints - cashbackEarned + cashbackUsed);
                          await supabase.from('customers').eq('id', order.customerId).update({ points: newPoints });
                      }
                  }
              } catch (e) {
                  console.error("Erro ao reverter cashback:", e);
              }
          }
          
          // Update local state
          setOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o));
      } else if (order && status === 'ENTREGUE' && order.stockDeducted === false) {
          // Deduct stock if it wasn't deducted yet
          let updatePayload: any = { status, stockDeducted: 1 };
          if (paymentMethod) {
              updatePayload.paymentMethod = paymentMethod;
          }
          if (paymentDetails) {
              updatePayload.paymentDetails = paymentDetails;
              try {
                  const parsed = JSON.parse(paymentDetails);
                  if (Array.isArray(parsed)) {
                      const totalFees = parsed.reduce((acc: number, p: any) => acc + (Number(p.feeAmount) || 0), 0);
                      if (totalFees > 0) {
                          updatePayload.cardFee = totalFees;
                          if (order) {
                              updatePayload.total = Number(order.total || 0) + totalFees;
                          }
                      }
                      const cardP = parsed.find((p: any) => p.installments);
                      if (cardP) {
                          updatePayload.installments = Number(cardP.installments);
                      }
                  }
              } catch (e) {}
          }
          
          if (status === 'ENTREGUE' && !id.startsWith('local_') && currentStore?.id) {
              const openSessionId = await getCachedOpenSessionId(currentStore.id);
              updatePayload.session_id = openSessionId || 'FECHADO';
          }

          if (!id.startsWith('local_')) {
              const { data: updatedOrders, error: updateError } = await supabase
                  .from('orders')
                  .eq('id', id)
                  .update(updatePayload);

              if (updateError) {
                  console.error("Error updating order status:", updateError);
                  alert("Erro ao atualizar o status do pedido.");
                  return;
              }
              
              if (!updatedOrders || updatedOrders.length === 0) {
                  console.warn("Nenhum pedido foi atualizado. Ele pode ter sido removido ou modificado por outro usuário.");
              }
          }

          const stockDeduction = new Map<string, number>();
          for (const item of order.items) {
              const targetProductId = item.originalProductId || item.productId;
              const prodObj = products.find(p => p.id === targetProductId);
              if (prodObj && prodObj.isCombo && prodObj.comboItems) {
                  const subItems = getComboItems(prodObj.comboItems);
                  for (const comboOf of subItems) {
                      const subProductId = comboOf.productId;
                      const subCurrent = stockDeduction.get(subProductId) || 0;
                      const qtyToSub = Number(comboOf.quantity || 1) * Number(item.quantity || 1);
                      stockDeduction.set(subProductId, subCurrent - qtyToSub);
                  }
              } else {
                  const current = stockDeduction.get(targetProductId) || 0;
                  stockDeduction.set(targetProductId, current - Number(item.quantity || 0));
              }

              if (item.complements && item.complements.length > 0) {
                  for (const cp of item.complements) {
                      const cpCurrent = stockDeduction.get(cp.itemId) || 0;
                      stockDeduction.set(cp.itemId, cpCurrent - (Number(cp.quantity || 0) * Number(item.quantity || 0)));
                  }
              }
          }

          if (stockDeduction.size > 0) {
              const updatedMap = await supabase.batchStockUpdates(stockDeduction);
              if (updatedMap.size > 0) {
                  setProducts(prev => prev.map(p => {
                      const updated = updatedMap.get(p.id);
                      return updated ? { ...p, stock: updated.stock } : p;
                  }));
              }
          }
          
          setOrders(prev => prev.map(o => o.id === id ? { ...o, ...updatePayload, stockDeducted: true } : o));
      } else {
          // For other statuses, just update normally
          let updatePayload: any = { status };
          if (paymentMethod) {
              updatePayload.paymentMethod = paymentMethod;
          }
          if (paymentDetails) {
              updatePayload.paymentDetails = paymentDetails;
              try {
                  const parsed = JSON.parse(paymentDetails);
                  if (Array.isArray(parsed)) {
                      const totalFees = parsed.reduce((acc: number, p: any) => acc + (Number(p.feeAmount) || 0), 0);
                      if (totalFees > 0) {
                          updatePayload.cardFee = totalFees;
                          if (order) {
                              updatePayload.total = Number(order.total || 0) + totalFees;
                          }
                      }
                      const cardP = parsed.find((p: any) => p.installments);
                      if (cardP) {
                          updatePayload.installments = Number(cardP.installments);
                      }
                  }
              } catch (e) {}
          }
          
          if (status === 'ENTREGUE' && !id.startsWith('local_') && currentStore?.id) {
              const openSessionId = await getCachedOpenSessionId(currentStore.id);
              updatePayload.session_id = openSessionId || 'FECHADO';
          }

          setOrders(prev => prev.map(o => o.id === id ? { ...o, ...updatePayload } : o));
          if (!id.startsWith('local_')) {
              const { error } = await supabase.from('orders').eq('id', id).update(updatePayload);
              if (error) {
                  console.error("Erro ao atualizar status:", error);
                  alert("Erro ao sincronizar atualização de status com o servidor.");
              }
          }
      }
    } finally {
      pendingStatusUpdates.current.delete(id + status);
    }
  };

  const updateOrder = useCallback(async (id: string, updates: Partial<Order>) => {
    try {
      // Local check if ID is local_ but usually we update persisted ones
      if (id.startsWith('local_')) return;

      if (updates.items) {
        const { data: latestOrderData } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
        if (latestOrderData) {
          const existingOrder = mapOrderFromDb(latestOrderData);
          if (existingOrder.stockDeducted !== false && existingOrder.status !== 'CANCELADO') {
            const stockDelta = new Map<string, number>();

            // Restore old items
            for (const oldItem of (existingOrder.items || [])) {
              const targetProductId = oldItem.originalProductId || oldItem.productId;
              const prodObj = products.find(p => p.id === targetProductId);
              const qtyToAdd = Number(oldItem.quantity || 0);
              if (prodObj && prodObj.isCombo && prodObj.comboItems) {
                for (const comboOf of getComboItems(prodObj.comboItems)) {
                  const subId = comboOf.productId;
                  stockDelta.set(subId, (stockDelta.get(subId) || 0) + (Number(comboOf.quantity || 1) * qtyToAdd));
                }
              } else {
                stockDelta.set(targetProductId, (stockDelta.get(targetProductId) || 0) + qtyToAdd);
              }
              if (oldItem.complements && oldItem.complements.length > 0) {
                for (const cp of oldItem.complements) {
                  stockDelta.set(cp.itemId, (stockDelta.get(cp.itemId) || 0) + (Number(cp.quantity || 0) * qtyToAdd));
                }
              }
            }

            // Deduct new items
            for (const newItem of updates.items) {
              const targetProductId = newItem.originalProductId || newItem.productId;
              const prodObj = products.find(p => p.id === targetProductId);
              const qtyToSub = Number(newItem.quantity || 0);
              if (prodObj && prodObj.isCombo && prodObj.comboItems) {
                for (const comboOf of getComboItems(prodObj.comboItems)) {
                  const subId = comboOf.productId;
                  stockDelta.set(subId, (stockDelta.get(subId) || 0) - (Number(comboOf.quantity || 1) * qtyToSub));
                }
              } else {
                stockDelta.set(targetProductId, (stockDelta.get(targetProductId) || 0) - qtyToSub);
              }
              if (newItem.complements && newItem.complements.length > 0) {
                for (const cp of newItem.complements) {
                  stockDelta.set(cp.itemId, (stockDelta.get(cp.itemId) || 0) - (Number(cp.quantity || 0) * qtyToSub));
                }
              }
            }

            for (const [k, v] of Array.from(stockDelta.entries())) {
              if (Math.abs(v) < 0.0001) stockDelta.delete(k);
            }

            if (stockDelta.size > 0) {
              const updatedMap = await supabase.batchStockUpdates(stockDelta);
              if (updatedMap.size > 0) {
                setProducts(prev => prev.map(p => {
                  const updated = updatedMap.get(p.id);
                  return updated ? { ...p, stock: updated.stock } : p;
                }));
              }
            }
          }
        }
      }

      const { error } = await supabase.from('orders').eq('id', id).update(updates);
      if (error) throw error;
      setOrders(prev => {
        const updated = prev.map(o => o.id === id ? { ...o, ...updates } : o);
        ordersRef.current = updated;
        if (currentStore?.id) {
          try {
            localStorage.setItem(`${ORDERS_CACHE_KEY}_${currentStore.id}`, JSON.stringify(updated));
          } catch {}
        }
        return updated;
      });
    } catch (err) {
      console.error("Erro ao atualizar pedido:", err);
      throw err;
    }
  }, [products, currentStore?.id, mapOrderFromDb]);

  const deleteOrder = useCallback(async (rawId: string) => {
    const id = String(rawId);
    try {
      if (!id.startsWith('local_')) {
        const { data: latestOrderData } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
        const order = latestOrderData ? mapOrderFromDb(latestOrderData) : ordersRef.current.find(o => String(o.id) === id);

        const { error } = await supabase.from('orders').eq('id', id).delete();
        if (error) throw error;

        if (order && order.status !== 'CANCELADO') {
          if (order.stockDeducted !== false) {
            const stockRestoration = new Map<string, number>();
            for (const item of (order.items || [])) {
              const targetProductId = item.originalProductId || item.productId;
              const prodObj = products.find(p => p.id === targetProductId);
              if (prodObj && prodObj.isCombo && prodObj.comboItems) {
                for (const comboOf of getComboItems(prodObj.comboItems)) {
                  const subId = comboOf.productId;
                  stockRestoration.set(subId, (stockRestoration.get(subId) || 0) + (Number(comboOf.quantity || 1) * Number(item.quantity || 1)));
                }
              } else {
                stockRestoration.set(targetProductId, (stockRestoration.get(targetProductId) || 0) + Number(item.quantity || 0));
              }
              if (item.complements && item.complements.length > 0) {
                for (const cp of item.complements) {
                  stockRestoration.set(cp.itemId, (stockRestoration.get(cp.itemId) || 0) + (Number(cp.quantity || 0) * Number(item.quantity || 0)));
                }
              }
            }
            if (stockRestoration.size > 0) {
              const updatedMap = await supabase.batchStockUpdates(stockRestoration);
              if (updatedMap.size > 0) {
                setProducts(prev => prev.map(p => {
                  const updated = updatedMap.get(p.id);
                  return updated ? { ...p, stock: updated.stock } : p;
                }));
              }
            }
          }

          if (order.customerId && settings?.isCashbackActive) {
            try {
              const payments = JSON.parse(order.paymentDetails || '[]');
              const cashbackUsed = payments.find((p: any) => p.method === 'CASHBACK')?.amount || 0;
              const cashbackPercentage = Number(settings.cashbackPercentage) || 0;
              const cashbackEarned = Number(order.total) * (cashbackPercentage / 100);

              if (cashbackEarned > 0 || cashbackUsed > 0) {
                const { data: customerData } = await supabase.from('customers').eq('id', order.customerId).maybeSingle();
                if (customerData) {
                  const currentPoints = Number(customerData.points || 0);
                  const newPoints = Math.max(0, currentPoints - cashbackEarned + cashbackUsed);
                  await supabase.from('customers').eq('id', order.customerId).update({ points: newPoints });
                }
              }
            } catch (e) {
              console.error("Erro ao reverter cashback ao excluir pedido:", e);
            }
          }
        }
      }

      setOrders(prev => {
        const updated = prev.filter(o => String(o.id) !== id);
        ordersRef.current = updated;
        if (currentStore?.id) {
          try {
            localStorage.setItem(`${ORDERS_CACHE_KEY}_${currentStore.id}`, JSON.stringify(updated));
          } catch {}
        }
        return updated;
      });
    } catch (err) {
      console.error("Erro ao excluir pedido:", err);
      throw err;
    }
  }, [products, settings?.isCashbackActive, settings?.cashbackPercentage, currentStore?.id, mapOrderFromDb]);

  const handleUpdateSettings = async (newSettings: StoreSettings) => {
    if (currentStore) {
      const { error } = await supabase.from('store_profiles').eq('id', currentStore.id).update({ 
        settings: JSON.stringify(newSettings),
        logoUrl: newSettings.logoUrl,
        bannerUrl: newSettings.bannerUrl,
        name: newSettings.storeName,
        address: newSettings.address,
        whatsapp: newSettings.whatsapp
      });
      if (error) {
        throw error;
      }
      const updatedStore = { 
        ...currentStore, 
        settings: newSettings,
        bannerUrl: newSettings.bannerUrl !== undefined ? newSettings.bannerUrl : currentStore.bannerUrl,
        logoUrl: newSettings.logoUrl || currentStore.logoUrl,
        name: newSettings.storeName || currentStore.name,
        address: newSettings.address || currentStore.address,
        whatsapp: newSettings.whatsapp || currentStore.whatsapp
      };
      setCurrentStore(updatedStore);
      
      // Update cache so reloads don't use stale data
      const normalizedSlug = currentStore.slug?.toLowerCase();
      if (normalizedSlug) {
        saveStoreProfileCache(normalizedSlug, updatedStore);
      }
    }
    setSettings(newSettings);
    applyColors(newSettings);
  };

  const handleBillingPaymentConfirmed = useCallback((updatedStore: StoreProfile) => {
    const nextSettings = { ...INITIAL_SETTINGS, ...(updatedStore.settings || {}) };
    const normalized: StoreProfile = {
      ...(currentStore || ({} as StoreProfile)),
      ...updatedStore,
      isActive: true,
      settings: nextSettings
    };
    setCurrentStore(normalized);
    setSettings(nextSettings);
    applyColors(nextSettings);
    setStoreError(null);
    setIsBillingModalOpen(false);
    setBillingNow(Date.now());
    if (normalized.slug) {
      saveStoreProfileCache(normalized.slug.toLowerCase(), normalized);
    }
    if (normalized.dbUrl && normalized.dbAuthToken) {
      (supabase as any).connectToStore(normalized.dbUrl, normalized.dbAuthToken);
    }
  }, [applyColors, currentStore, saveStoreProfileCache]);

  const pwaTargetRoute = useMemo(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const searchType = urlParams.get('type') || searchParams.get('type');

      if (searchType === 'pdv') return '/pdv';
      if (searchType === 'atendente' || searchType === 'atendimento') return '/atendimento';
      if (searchType === 'entregador' || searchType === 'entregas') return '/entregas';
      if (searchType === 'cardapio') return '/cardapio';
      if (searchType === 'cozinha' || searchType === 'producao') return '/cozinha';
      if (searchType === 'tv') return '/tv';
    } catch (e) {}
    return null;
  }, [searchParams]);

  if (loadingStore) return <div className="min-h-screen bg-slate-900 flex items-center justify-center"><Loader2 className="animate-spin text-secondary" size={48} /></div>;

  const isMasterOrPaymentRoute = location.pathname.startsWith('/master') || location.pathname.startsWith('/pagamento-ok') || !storeSlug;
  const isMenuRoute = location.pathname.startsWith('/cardapio') || (location.pathname === '/' && pwaTargetRoute === '/cardapio');
  const adminManagedPaths = ['/', '/pedidos', '/cardapio-admin', '/equipe', '/clientes', '/etiquetas', '/integracoes', '/configuracoes'];
  const isAdminPath = adminManagedPaths.includes(location.pathname) && !(location.pathname === '/' && pwaTargetRoute && pwaTargetRoute !== '/pdv');
  const isBillingManagementRoute = isAdminPath || location.pathname.startsWith('/pdv') || (location.pathname === '/' && pwaTargetRoute === '/pdv') || location.pathname.startsWith('/login');

  if (!isMasterOrPaymentRoute && billingStatus?.isBlockedByBilling && currentStore) {
    if (isMenuRoute || !isBillingManagementRoute) {
      return (
        <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6 text-center">
          <div className="bg-white p-10 rounded-[3rem] shadow-2xl max-w-sm space-y-5">
            <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center mx-auto">
              <AlertTriangle size={44} className="text-amber-500" />
            </div>
            <h1 className="text-2xl font-brand font-bold text-slate-800">Unidade Indisponível</h1>
            <p className="text-slate-500 text-sm font-medium leading-relaxed">
              {isMenuRoute
                ? 'Esta unidade está temporariamente indisponível para pedidos no momento.'
                : 'Unidade temporariamente indisponível no momento. Consulte o responsável no Painel Administrativo ou PDV.'}
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 overflow-y-auto">
        <StoreBillingModal
          embedded
          store={currentStore}
          billingStatus={billingStatus}
          onPaymentConfirmed={handleBillingPaymentConfirmed}
        />
      </div>
    );
  }

  if (storeError) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6 text-center">
        <div className="bg-white p-10 rounded-[3rem] shadow-2xl max-w-sm space-y-6">
           <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto">
             {storeError.isSuspended ? <AlertTriangle size={48} className="text-red-500" /> : <ShieldAlert size={48} className="text-red-500" />}
           </div>
           <h1 className="text-2xl font-brand font-bold text-slate-800">
             {storeError.isSuspended ? 'Conta Suspensa' : 'Acesso Restrito'}
           </h1>
           <p className="text-slate-400 font-medium leading-relaxed">{storeError.message}</p>
           
           {storeError.isSuspended ? (
             <a 
              href="https://wa.me/5585987582159" 
              target="_blank" 
              rel="noopener noreferrer" 
              className="w-full py-4 bg-green-500 text-white rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-green-600 transition-colors"
             >
               <MessageCircle size={20} /> Falar com o Suporte
             </a>
           ) : (
             <button 
               onClick={() => window.location.href = window.location.origin} 
               className="w-full py-4 bg-primary text-white rounded-2xl font-bold hover:bg-black transition-colors"
             >
               Voltar ao Início
             </button>
           )}
        </div>
      </div>
    );
  }

  const lojaParam = storeSlug ? `?loja=${storeSlug}` : '';
  const loginRedirect = `/login${lojaParam}${lojaParam ? '&' : '?'}view=login`;

  return (
    <React.Suspense fallback={<div className="min-h-screen bg-slate-900 flex items-center justify-center"><Loader2 className="animate-spin text-secondary" size={48} /></div>}>
      <Routes>
      <Route path="/atendimento" element={
        adminUser && (adminUser.role === 'ATENDENTE' || adminUser.role === 'GERENTE') && adminUser.store_id === currentStore?.id ? (
          <AttendantPanel adminUser={adminUser} orders={orders} products={products} settings={settings} onSelectTable={setActiveTable} updateStatus={updateOrderStatus} updateOrder={updateOrder} deleteOrder={deleteOrder} onLogout={() => handleSetUser(null)} isOffline={isOffline} />
        ) : (
          <Navigate to={`/login${lojaParam}${lojaParam ? '&' : '?'}role=atendente&target=/atendimento`} replace />
        )
      } />
      <Route path="/cozinha" element={
        adminUser && (adminUser.role === 'ATENDENTE' || adminUser.role === 'GERENTE') && adminUser.store_id === currentStore?.id ? (
          <KitchenBoard orders={orders} updateStatus={updateOrderStatus} settings={settings} />
        ) : (
          <Navigate to={`${loginRedirect}&target=/cozinha`} replace />
        )
      } />
      <Route path="/tv" element={
        adminUser && (adminUser.role === 'ATENDENTE' || adminUser.role === 'GERENTE') && adminUser.store_id === currentStore?.id ? (
          <TVBoard orders={orders} settings={settings} products={products} />
        ) : (
          <Navigate to={`${loginRedirect}&target=/tv`} replace />
        )
      } />
      <Route path="/cardapio/*" element={<DigitalMenu storeId={currentStore?.id} products={products} categories={categories} settings={settings} orders={orders} addOrder={addOrder} updateOrder={updateOrder} tableNumber={activeTable} onLogout={() => setActiveTable(null)} isWaitstaff={!!adminUser} user={adminUser || undefined} ecosystemUsage={ecosystemUsage} refreshEcosystemUsage={loadEcosystemUsage} />} />
      <Route path="/master" element={<SuperAdminPanel />} />
      <Route path="/login" element={<LoginPage onLoginSuccess={handleSetUser} />} />

      <Route path="/pagamento-ok" element={
        <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
          <div className="bg-white p-8 rounded-2xl shadow-xl max-w-sm w-full text-center space-y-4 border border-gray-100">
            <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <CheckCircle2 size={40} className="text-green-600" />
            </div>
            <h1 className="text-2xl font-bold text-gray-800">Pagamento Autorizado</h1>
            <p className="text-gray-500 text-sm">O processamento foi concluído. Você já pode fechar esta aba e retornar ao PDV principal.</p>
            <button 
              onClick={() => window.close()}
              className="mt-6 w-full py-3 bg-gray-800 text-white font-bold rounded-xl hover:bg-gray-900 transition-colors"
            >
              Fechar Aba
            </button>
          </div>
        </div>
      } />
      <Route path="/pdv" element={
        adminUser && (adminUser.role === 'ATENDENTE' || adminUser.role === 'GERENTE') && adminUser.store_id === currentStore?.id ? (
          <POS 
            storeId={currentStore?.id || ''} 
            user={adminUser} 
            settings={settings}
            orders={orders}
            products={products}
            onLogout={() => handleSetUser(null)}
            updateStatus={updateOrderStatus}
            isOffline={isOffline}
            ecosystemUsage={ecosystemUsage}
            refreshEcosystemUsage={loadEcosystemUsage}
            billingReminder={!isBillingReminderDismissed && billingStatus?.isExpiringSoon && !billingStatus.isBlockedByBilling ? {
              daysRemaining: billingStatus.daysRemaining,
              formattedDueDate: billingStatus.formattedDueDate,
              amount: billingStatus.charge.finalAmount
            } : null}
            onOpenBillingModal={() => setIsBillingModalOpen(true)}
            onDismissBillingReminder={() => setIsBillingReminderDismissed(true)}
          />
        ) : (
          <Navigate to={`/login${lojaParam}${lojaParam ? '&' : '?'}role=atendente&target=/pdv`} replace />
        )
      } />

      <Route path="/entregas" element={
        adminUser && (adminUser.role === 'ENTREGADOR' || adminUser.role === 'GERENTE') && adminUser.store_id === currentStore?.id ? (
          <DeliveryPanel 
            storeId={currentStore?.id || adminUser.store_id || ''} 
            user={adminUser} 
            settings={settings}
            orders={orders}
            storeSlug={storeSlug || ''}
            onLogout={() => handleSetUser(null)}
          />
        ) : (
          <Navigate to={`/login${lojaParam}${lojaParam ? '&' : '?'}role=entregador&target=/entregas`} replace />
        )
      } />

      <Route path="/" element={
        pwaTargetRoute ? (
          <Navigate to={`${pwaTargetRoute}${lojaParam}`} replace />
        ) : !storeSlug ? <SuperAdminPanel /> : (
          adminUser && adminUser.store_id === currentStore?.id ? (
            adminUser.role === 'GERENTE' ? 
              <AdminLayout
                settings={settings}
                onLogout={() => handleSetUser(null)}
                billingStatus={isBillingReminderDismissed ? null : billingStatus}
                onOpenBillingModal={() => setIsBillingModalOpen(true)}
                onDismissBillingReminder={() => setIsBillingReminderDismissed(true)}
              /> : 
              adminUser.role === 'ENTREGADOR' ?
                <Navigate to={`/entregas${lojaParam}`} /> :
                <Navigate to={`/atendimento${lojaParam}`} />
          ) : <Navigate to={loginRedirect} />
        )
      }>
        <Route index element={<AdminDashboard orders={orders} products={products} settings={settings} storeId={currentStore?.id} onLogout={() => handleSetUser(null)} onSave={handleUpdateSettings} />} />
        <Route path="cardapio-admin" element={<MenuManagement ecosystemUsage={ecosystemUsage} refreshEcosystemUsage={loadEcosystemUsage} settings={settings} storeId={currentStore?.id} products={products} saveProduct={async (p) => { 
          const payload: any = { ...p, store_id: currentStore?.id };
          if (payload.complements !== undefined) {
             payload.complements = payload.complements ? JSON.stringify(payload.complements) : null;
          }
          if (payload.comboItems !== undefined) {
             payload.comboItems = payload.comboItems ? JSON.stringify(payload.comboItems) : null;
          }
          if (payload.featuredDays !== undefined) {
             payload.featuredDays = payload.featuredDays ? JSON.stringify(payload.featuredDays) : null;
          }
          if (payload.isCombo !== undefined) {
             payload.isCombo = payload.isCombo ? 1 : 0;
          }
          if (payload.minOrderQuantity !== undefined) {
             payload.units = payload.minOrderQuantity && Number(payload.minOrderQuantity) > 1 ? Number(payload.minOrderQuantity) : null;
             delete payload.minOrderQuantity;
          }
          if (!payload.id) delete payload.id;

          // NeonBridge upsert returns { data: [result], error } directly. No .select() needed.
          const { data, error } = await supabase.from('products').upsert([payload]);
          if (error) {
              alert(`Erro na API ao salvar produto: ${error.message || JSON.stringify(error)}`);
              throw error;
          }

          if (data && data.length > 0) {
            const savedProduct = mapProductFromDb(data[0]);
            setProducts(prev => {
              const exists = prev.find(item => item.id === savedProduct.id);
              if (exists) {
                return prev.map(item => item.id === savedProduct.id ? savedProduct : item);
              }
              return [...prev, savedProduct];
            });
          }
        }} deleteProduct={async (id) => {
          const { error } = await supabase.from('products').eq('id', id).delete();
          if (error) throw error;

          // Update local state immediately
          setProducts(prev => prev.filter(item => item.id !== id));
        }} categories={categories} setCategories={setCategories} onCategoryChange={async () => {
          if (!currentStore) return;
          try {
            const [pRes, cRes] = await Promise.all([
              supabase.from('products').select('*').eq('store_id', currentStore.id),
              supabase.from('categories').select('*').eq('store_id', currentStore.id)
            ]);
            if (pRes.data) {
              setProducts(pRes.data.map(mapProductFromDb));
            }
            if (cRes.data) {
              setCategories(cRes.data.map((c: any) => c.name));
            }
          } catch (err) {
            console.error("Error reloading metadata after category change:", err);
          }
        }} />} />
        <Route path="pedidos" element={<OrdersList orders={orders} updateStatus={updateOrderStatus} products={products} addOrder={addOrder} settings={settings} updateOrder={updateOrder} />} />
        <Route path="equipe" element={<WaitstaffManagement ecosystemUsage={ecosystemUsage} refreshEcosystemUsage={loadEcosystemUsage} currentStore={currentStore!} settings={settings} onUpdateSettings={handleUpdateSettings} />} />
        <Route path="clientes" element={<CustomerManagement storeId={currentStore?.id} />} />
        <Route path="integracoes" element={<IntegrationsPage settings={settings} onSave={handleUpdateSettings} storeId={currentStore?.id} />} />
        <Route path="configuracoes" element={<StoreSettingsPage settings={settings} products={products} onSave={handleUpdateSettings} storeId={currentStore?.id} />} />
        <Route path="etiquetas" element={<LabelGenerator products={products} orders={orders} settings={settings} storeId={currentStore?.id} />} />
      </Route>

      <Route path="*" element={<Navigate to={storeSlug ? `/cardapio${lojaParam}` : "/"} />} />
      </Routes>
      {isBillingModalOpen && currentStore && billingStatus && isBillingManagementRoute && (
        <StoreBillingModal
          store={currentStore}
          billingStatus={billingStatus}
          onClose={() => setIsBillingModalOpen(false)}
          onPaymentConfirmed={handleBillingPaymentConfirmed}
        />
      )}
    </React.Suspense>
  );
}

function AdminLayout({
  settings,
  onLogout,
  billingStatus,
  onOpenBillingModal,
  onDismissBillingReminder
}: {
  settings: StoreSettings;
  onLogout: () => void;
  billingStatus?: StoreBillingStatus | null;
  onOpenBillingModal?: () => void;
  onDismissBillingReminder?: () => void;
}) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const storeSlug = useMemo(() => searchParams.get('loja'), [searchParams]);
  const lojaParam = storeSlug ? `?loja=${storeSlug}` : '';
  const getModuleUrl = (type: string, route: string) => {
    const query = storeSlug ? `?type=${type}&loja=${encodeURIComponent(storeSlug)}` : `?type=${type}`;
    return `/${query}#${route}${lojaParam}`;
  };

  const menuItems = [
    { to: `/${lojaParam}`, label: 'Início', icon: <LayoutDashboard size={20} /> },
    { to: `/pedidos${lojaParam}`, label: 'Pedidos', icon: <ShoppingCart size={20} /> },
    { to: `/cardapio-admin${lojaParam}`, label: 'Menu', icon: <PlusCircle size={20} /> },
    { to: `/equipe${lojaParam}`, label: 'Time', icon: <Users size={20} /> },
    { to: `/clientes${lojaParam}`, label: 'Clientes', icon: <UserRound size={20} /> },
    { to: `/etiquetas${lojaParam}`, label: 'Etiquetas', icon: <Tag size={20} /> },
    { to: `/integracoes${lojaParam}`, label: 'Integrações', icon: <Zap size={20} /> },
    { to: `/configuracoes${lojaParam}`, label: 'Ajustes', icon: <Settings size={20} /> },
  ];

  return (
    <div className="flex flex-col md:flex-row h-screen overflow-hidden bg-gray-50 text-zinc-900 pb-20 md:pb-0">
      {/* Mobile Header */}
      <header className="md:hidden bg-primary text-white p-4 flex items-center justify-between sticky top-0 z-50 shadow-md no-print">
        <div className="flex items-center gap-3">
          <img src={settings.logoUrl || undefined} className="w-8 h-8 rounded-full border border-secondary object-cover" alt="Logo" />
          <span className="font-brand font-bold truncate max-w-[150px]">{settings.storeName}</span>
        </div>
        <button onClick={onLogout} className="p-2 bg-white/10 rounded-xl text-red-400 hover:bg-white/20 transition-all">
          <LogOut size={20} />
        </button>
      </header>

      <aside className="w-64 bg-primary text-white hidden md:flex flex-col border-r border-black/10 no-print">
        <div className="p-6 flex items-center gap-3 border-b border-white/10">
          <img src={settings.logoUrl || undefined} className="w-10 h-10 rounded-full border-2 border-secondary object-cover" alt="Logo" />
          <span className="font-brand text-lg font-bold truncate">{settings.storeName}</span>
        </div>
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto custom-scrollbar">
          {menuItems.map(item => (
            <Link key={item.to} to={item.to} className={`flex items-center gap-3 p-3 rounded-xl transition-all ${location.pathname + location.search === item.to ? 'bg-secondary' : 'hover:bg-white/5'}`}>
              {item.icon} {item.label}
            </Link>
          ))}
          <div className="pt-6 pb-2 px-3 text-[10px] text-white/40 font-bold uppercase tracking-widest">Atalhos Externos</div>
          <a href={getModuleUrl('pdv', '/pdv')} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-green-400 font-bold"><ShoppingCart size={20} /> PDV / Caixa</a>
          <a href={getModuleUrl('entregador', '/entregas')} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-blue-400 font-bold"><Truck size={20} /> Entregas</a>
          <a href={getModuleUrl('atendente', '/atendimento')} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-orange-400 font-bold"><UserRound size={20} /> Atendimento</a>
          <a href={getModuleUrl('cardapio', '/cardapio')} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-secondary"><Utensils size={20} /> Cardápio</a>
          <a href={getModuleUrl('cozinha', '/cozinha')} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-gray-300"><ChefHat size={20} /> Produção</a>
          <a href={getModuleUrl('tv', '/tv')} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 text-gray-300"><Tv size={20} /> Painel TV</a>
        </nav>
        <div className="p-4 border-t border-white/10"><button onClick={onLogout} className="w-full flex items-center gap-3 p-3 text-red-400 font-bold"><LogOut size={18} /> Sair</button></div>
      </aside>
      <main className="flex-1 overflow-y-auto overflow-x-hidden md:p-8 p-4 bg-gray-50">
        {billingStatus && !billingStatus.isBlockedByBilling && billingStatus.isExpiringSoon && onOpenBillingModal && (
          <div className="mb-6 bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm no-print relative">
            <div className="flex items-start sm:items-center gap-3 pr-8 sm:pr-0">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Clock size={20} />
              </div>
              <div>
                <p className="text-sm font-black text-amber-950">
                  Lembrete: sua assinatura ({billingStatus.cycleLabel}) vence {billingStatus.daysRemaining === 1 ? 'amanhã' : `em ${billingStatus.daysRemaining ?? 0} dias`} ({billingStatus.formattedDueDate}).
                </p>
                <p className="text-xs font-bold text-amber-800">
                  Valor: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(billingStatus.charge.finalAmount)} — pague antes do vencimento para evitar bloqueio automático.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenBillingModal}
                className="flex-1 sm:flex-none px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shrink-0 shadow transition-colors"
              >
                <CreditCard size={16} /> Pagar Agora
              </button>
              {onDismissBillingReminder && (
                <button
                  type="button"
                  onClick={onDismissBillingReminder}
                  aria-label="Fechar lembrete de vencimento"
                  title="Fechar lembrete"
                  className="p-2 rounded-xl text-amber-800 hover:bg-amber-200/70 transition-colors absolute top-3 right-3 sm:static"
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </div>
        )}
        <Outlet />
      </main>
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t h-20 md:hidden flex items-center overflow-x-auto no-scrollbar z-50 no-print px-2">
        {menuItems.map(item => (
          <Link key={item.to} to={item.to} className={`flex flex-col items-center justify-center gap-1 flex-shrink-0 min-w-[72px] h-full ${location.pathname + location.search === item.to ? 'text-secondary' : 'text-gray-400'}`}>
            {item.icon}
            <span className="text-[9px] font-bold uppercase truncate w-full text-center px-1">{item.label}</span>
          </Link>
        ))}
        <a href={getModuleUrl('entregador', '/entregas')} target="_blank" rel="noreferrer" className="flex flex-col items-center justify-center gap-1 flex-shrink-0 min-w-[72px] h-full text-blue-500">
          <Truck size={20} />
          <span className="text-[9px] font-bold uppercase truncate w-full text-center px-1">Entregas</span>
        </a>
        <button onClick={onLogout} className="flex flex-col items-center justify-center gap-1 flex-shrink-0 min-w-[72px] h-full text-red-500">
          <LogOut size={20} />
          <span className="text-[9px] font-bold uppercase truncate w-full text-center px-1">Sair</span>
        </button>
      </nav>
    </div>
  );
}
