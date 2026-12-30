import React, { useState, useEffect, useRef } from 'react';
import { 
  Truck, 
  MapPin, 
  Phone, 
  CheckCircle2, 
  Navigation, 
  Clock, 
  Package,
  LogOut,
  RefreshCw,
  UserCheck,
  MessageCircle,
  AlertCircle
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Order, Waitstaff, StoreSettings } from '../types';
import InstallPrompt from '../components/InstallPrompt';

interface DeliveryPanelProps {
  storeId: string;
  user: Waitstaff;
  settings: StoreSettings;
  orders: Order[];
  storeSlug?: string;
  onLogout: () => void;
}

export default function DeliveryPanel({ storeId, user, settings, orders, storeSlug, onLogout }: DeliveryPanelProps) {
  const [deliveries, setDeliveries] = useState<Order[]>([]);
  const [dbDeliveries, setDbDeliveries] = useState<Order[]>([]);
  const [historyDeliveries, setHistoryDeliveries] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'available' | 'mine' | 'history' | 'all'>('mine');
  const [couriers, setCouriers] = useState<Waitstaff[]>([]);
  const [showBulkFinalizeModal, setShowBulkFinalizeModal] = useState(false);
  const [bulkDeliveries, setBulkDeliveries] = useState<Order[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const hasAutoSelectedTabRef = useRef(false);

  // Mandatory economical GPS tracking for delivery drivers (managers stay unblocked on desktop)
  const isGpsMandatory = user.role === 'ENTREGADOR';
  const [gpsGateState, setGpsGateState] = useState<'idle' | 'requesting' | 'active' | 'denied' | 'unsupported' | 'unavailable'>(
    isGpsMandatory ? 'requesting' : 'idle'
  );
  const [gpsLastSentAt, setGpsLastSentAt] = useState<number | null>(null);
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string | null>(null);
  const [gpsRetryCount, setGpsRetryCount] = useState(0);
  const lastSavedCoordsRef = useRef<{ lat: number; lng: number; time: number } | null>(null);
  const hasGpsFixRef = useRef(false);
  const isSendingGpsRef = useRef(false);
  const isLoggingOutRef = useRef(false);

  const calcDistanceMeters = (lat1: number, lng1: number, lat2: number, lng2: number) => {
    const R = 6371000;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  useEffect(() => {
    if (!storeId || !user?.id || !isGpsMandatory) {
      setGpsGateState('idle');
      setGpsErrorMsg(null);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsGateState('unsupported');
      setGpsErrorMsg('GPS não suportado neste dispositivo ou navegador.');
      return;
    }

    let cancelled = false;
    let permStatus: PermissionStatus | null = null;
    const MIN_WRITE_INTERVAL_MS = 45 * 1000; // max 1 write every 45s
    const MIN_DISTANCE_METERS = 40; // only write if moved >= 40m
    const HEARTBEAT_MS = 5 * 60 * 1000; // or 1 heartbeat every 5min if stationary

    setGpsErrorMsg(null);
    if (!hasGpsFixRef.current) {
      setGpsGateState('requesting');
    }

    const sendCoordsIfNeeded = async (pos: GeolocationPosition) => {
      if (cancelled) return;
      hasGpsFixRef.current = true;
      setGpsGateState('active');
      setGpsErrorMsg(null);

      if (isSendingGpsRef.current) return;
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const now = Date.now();
      const prev = lastSavedCoordsRef.current;

      if (prev) {
        const elapsed = now - prev.time;
        const moved = calcDistanceMeters(prev.lat, prev.lng, lat, lng);
        const shouldWrite =
          (elapsed >= MIN_WRITE_INTERVAL_MS && moved >= MIN_DISTANCE_METERS) ||
          elapsed >= HEARTBEAT_MS;
        if (!shouldWrite) return;
      }

      isSendingGpsRef.current = true;
      try {
        await (supabase as any).upsertDriverLocation({
          store_id: storeId,
          driver_id: String(user.id),
          driver_name: user.name,
          latitude: lat,
          longitude: lng,
          accuracy: pos.coords.accuracy,
          speed: pos.coords.speed,
          heading: pos.coords.heading,
          is_tracking: true,
          updated_at: now,
        });
        if (!cancelled) {
          lastSavedCoordsRef.current = { lat, lng, time: now };
          setGpsLastSentAt(now);
          setGpsErrorMsg(null);
        }
      } catch (err) {
        console.error('Erro ao enviar localização do entregador:', err);
        if (!cancelled) {
          setGpsErrorMsg('Falha temporária ao enviar GPS.');
        }
      } finally {
        isSendingGpsRef.current = false;
      }
    };

    const handleGeoError = (geoErr: GeolocationPositionError) => {
      if (cancelled) return;
      console.warn('Geolocation warning:', geoErr);
      if (geoErr.code === 1) {
        hasGpsFixRef.current = false;
        setGpsGateState('denied');
        setGpsErrorMsg('Permissão de GPS negada. Libere a localização para continuar.');
      } else if (geoErr.code === 2) {
        if (!hasGpsFixRef.current) {
          setGpsGateState('unavailable');
          setGpsErrorMsg('Sinal de GPS indisponível. Verifique se a localização do aparelho está ativada.');
        } else {
          setGpsErrorMsg('Sinal de GPS temporariamente indisponível...');
        }
      } else {
        if (!hasGpsFixRef.current) {
          setGpsGateState('unavailable');
          setGpsErrorMsg('Tempo esgotado ao buscar localização. Ative o GPS e tente novamente.');
        } else {
          setGpsErrorMsg('Reestabelecendo sinal de GPS...');
        }
      }
    };

    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (cancelled) return;
          permStatus = status;
          if (status.state === 'denied') {
            hasGpsFixRef.current = false;
            setGpsGateState('denied');
            setGpsErrorMsg('Permissão de GPS bloqueada no navegador.');
          }
          status.onchange = () => {
            if (cancelled) return;
            if (status.state === 'denied') {
              hasGpsFixRef.current = false;
              setGpsGateState('denied');
              setGpsErrorMsg('Permissão de GPS negada. Libere a localização para continuar.');
            } else if (status.state === 'granted' && !hasGpsFixRef.current) {
              setGpsRetryCount((c) => c + 1);
            }
          };
        })
        .catch(() => {});
    }

    const watchId = navigator.geolocation.watchPosition(sendCoordsIfNeeded, handleGeoError, {
      enableHighAccuracy: true,
      maximumAge: 20000,
      timeout: 20000,
    });

    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
      if (permStatus) {
        permStatus.onchange = null;
      }
    };
  }, [isGpsMandatory, gpsRetryCount, storeId, user?.id, user?.name]);

  const handleRetryGps = () => {
    hasGpsFixRef.current = false;
    setGpsErrorMsg(null);
    setGpsGateState('requesting');
    setGpsRetryCount((c) => c + 1);
  };

  const handleLogoutWithGps = async () => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;
    const last = lastSavedCoordsRef.current;
    if (last && storeId && user?.id) {
      try {
        await (supabase as any).upsertDriverLocation({
          store_id: storeId,
          driver_id: String(user.id),
          driver_name: user.name,
          latitude: last.lat,
          longitude: last.lng,
          is_tracking: false,
          updated_at: Date.now(),
        });
      } catch {}
    }
    onLogout();
  };

  const fetchActiveDeliveries = async () => {
    if (!storeId) return;
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('store_id', storeId)
        .eq('type', 'ENTREGA')
        .in('status', ['ENVIADO_PARA_ENTREGA', 'SAIU_PARA_ENTREGA', 'CHEGUEI_NA_ORIGEM'])
        .order('createdAt', { ascending: false });

      if (!error && data) {
        const mapped = data.map((d: any) => ({
          ...d,
          id: String(d.id),
          items: typeof d.items === 'string' ? (() => { try { return JSON.parse(d.items); } catch { return []; } })() : (d.items || []),
          total: Number(d.total || 0),
          deliveryFee: Number(d.deliveryFee || 0),
          createdAt: Number(d.createdAt || Date.now()),
          deliveryDriverId: d.deliveryDriverId || d.deliverydriverid || d.delivery_driver_id
        })) as Order[];
        setDbDeliveries(mapped);
      }
    } catch (err) {
      console.error("Erro ao buscar entregas ativas:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const intervalMs = Math.max(15, Number(settings.syncIntervals?.delivery || 30)) * 1000;
    fetchActiveDeliveries();
    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchActiveDeliveries();
      }
    }, intervalMs);
    const handleVisibility = () => {
      if (!document.hidden) fetchActiveDeliveries();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [storeId, settings.syncIntervals?.delivery]);

  useEffect(() => {
    if (user.role === 'GERENTE') {
        fetchCouriers();
    }
  }, [user.role]);

  const fetchCouriers = async () => {
      const { data } = await supabase.from('waitstaff').select('*').eq('store_id', storeId).eq('role', 'ENTREGADOR');
      if (data) setCouriers(data);
  };
  const [weeklyCount, setWeeklyCount] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previousCountRef = useRef(0);

  useEffect(() => {
    fetchWeeklyCount();
  }, [storeId]);

  useEffect(() => {
      if (activeTab === 'history') {
          fetchHistory();
      }
  }, [activeTab]);

  useEffect(() => {
      const mergedMap = new Map<string, Order>();
      orders.forEach(o => mergedMap.set(String(o.id), o));
      dbDeliveries.forEach(o => mergedMap.set(String(o.id), o));

      const computedDeliveries = Array.from(mergedMap.values()).filter(o => 
          o.type === 'ENTREGA' && 
          o.deliveryDriverId !== 'OUTROS_MEIOS' &&
          ['ENVIADO_PARA_ENTREGA', 'SAIU_PARA_ENTREGA', 'CHEGUEI_NA_ORIGEM'].includes(o.status)
      ).sort((a, b) => b.createdAt - a.createdAt);
      
      setDeliveries(computedDeliveries);

      const avail = computedDeliveries.filter((o: Order) => 
          ['ENVIADO_PARA_ENTREGA', 'SAIU_PARA_ENTREGA'].includes(o.status) && (!o.deliveryDriverId || o.deliveryDriverId === '' || o.deliveryDriverId === 'null' || o.deliveryDriverId === 'undefined')
      );
      const mine = computedDeliveries.filter((o: Order) => 
          String(o.deliveryDriverId) === String(user.id) && o.status !== 'ENTREGUE' && o.status !== 'CANCELADO'
      );

      if (!hasAutoSelectedTabRef.current && computedDeliveries.length > 0) {
          hasAutoSelectedTabRef.current = true;
          if (mine.length === 0 && avail.length > 0) {
              setActiveTab('available');
          } else if (user.role === 'GERENTE' && mine.length === 0) {
              setActiveTab('all');
          }
      }

      const newAvailableCount = avail.length;
      if (newAvailableCount > previousCountRef.current) {
        playSound();
      }
      previousCountRef.current = newAvailableCount;
      setLoading(false);
  }, [orders, dbDeliveries, user.id, user.role]);

  const fetchWeeklyCount = async () => {
      if (!storeId || !user.id) return;
      
      const now = new Date();
      const startOfWeek = new Date(now.setDate(now.getDate() - now.getDay())).setHours(0,0,0,0);
      
      try {
          const { data, error } = await supabase
              .from('orders')
              .select('COUNT(*) as count')
              .eq('store_id', storeId)
              .eq('type', 'ENTREGA')
              .eq('deliveryDriverId', user.id)
              .eq('status', 'ENTREGUE')
              .gte('createdAt', startOfWeek);
              
          if (!error && data && data[0]) {
              setWeeklyCount(data[0].count);
          }
      } catch (err) {
          console.error("Erro ao buscar contador semanal:", err);
      }
  };

  const fetchHistory = async () => {
      if (!storeId || !user.id) return;
      setLoading(true);
      
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const startOfDay = today.getTime();

      try {
          const { data, error } = await supabase
              .from('orders')
              .select('*')
              .eq('store_id', storeId)
              .eq('type', 'ENTREGA')
              .eq('deliveryDriverId', user.id)
              .eq('status', 'ENTREGUE')
              .gte('createdAt', startOfDay)
              .order('createdAt', { ascending: false });
              
          if (!error && data) {
              setHistoryDeliveries(data as Order[]);
          }
      } catch (err) {
          console.error("Erro ao buscar histórico:", err);
      } finally {
          setLoading(false);
      }
  };

  const playSound = () => {
    const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3');
    audio.play().catch(e => console.log("Audio blocked", e));
  };

  const resolveOpenSessionId = async () => {
    const { data: openSessions } = await supabase
      .from('register_sessions')
      .select('id')
      .eq('store_id', storeId)
      .eq('status', 'OPEN')
      .order('opened_at', { ascending: false })
      .limit(1);
    return openSessions && openSessions.length > 0 ? openSessions[0].id : 'FECHADO';
  };

  const updateStatus = async (orderId: string, newStatus: string) => {
    if (!orderId) return;

    const updatePayload: any = { status: newStatus };
    if (newStatus === 'ENTREGUE') {
      updatePayload.session_id = await resolveOpenSessionId();
    }

    await supabase
      .from('orders')
      .eq('id', orderId)
      .update(updatePayload);

    setDbDeliveries(prev => newStatus === 'ENTREGUE' ? prev.filter(o => String(o.id) !== String(orderId)) : prev.map(o => String(o.id) === String(orderId) ? { ...o, ...updatePayload } : o));
    if (newStatus === 'ENTREGUE') fetchWeeklyCount();
  };

  const updateReturnStatus = async (orderId: string, returnStatus: string, newStatus?: string) => {
    if (!orderId) return;
    const updatePayload: any = { returnStatus };
    if (newStatus) {
      updatePayload.status = newStatus;
      if (newStatus === 'ENTREGUE') {
        updatePayload.session_id = await resolveOpenSessionId();
      }
    }
    await supabase
      .from('orders')
      .eq('id', orderId)
      .update(updatePayload);

    setDbDeliveries(prev => newStatus === 'ENTREGUE' ? prev.filter(o => String(o.id) !== String(orderId)) : prev.map(o => String(o.id) === String(orderId) ? { ...o, ...updatePayload } : o));
    if (newStatus === 'ENTREGUE') fetchWeeklyCount();
  };

  const acceptDelivery = async (orderId: string) => {
    if (!orderId) return;
    
    // Check if it's already accepted
    const { data: currentOrder } = await supabase
      .from('orders')
      .select('deliveryDriverId')
      .eq('id', orderId)
      .single();
      
    if (currentOrder && currentOrder.deliveryDriverId && currentOrder.deliveryDriverId !== '' && currentOrder.deliveryDriverId !== 'null' && currentOrder.deliveryDriverId !== 'undefined') {
      setErrorMsg("Ops! Esta entrega já foi aceita por outro entregador.");
      fetchActiveDeliveries();
      return;
    }

    await supabase
      .from('orders')
      .eq('id', orderId)
      .update({ deliveryDriverId: user.id });

    setDbDeliveries(prev => prev.map(o => String(o.id) === String(orderId) ? { ...o, deliveryDriverId: user.id } : o));
    fetchActiveDeliveries();
    setActiveTab('mine');
  };

    const openMap = (address: string) => {
        if (!address) return;
        const encoded = encodeURIComponent(address);
        window.open(`https://www.google.com/maps/search/?api=1&query=${encoded}`, '_blank');
    };

    const startBulkRoute = () => {
        const outForDelivery = myDeliveries.filter(o => o.status === 'SAIU_PARA_ENTREGA');
        if (outForDelivery.length < 2) return;

        const destinations = outForDelivery.map(o => o.deliveryAddress).filter(Boolean) as string[];
        if (destinations.length > 0) {
            const destination = encodeURIComponent(destinations[destinations.length - 1]);
            const waypoints = destinations.slice(0, -1).map(d => encodeURIComponent(d)).join('%7C');
            const url = `https://www.google.com/maps/dir/?api=1&destination=${destination}&waypoints=${waypoints}`;
            window.open(url, '_blank');
        }

        setBulkDeliveries(outForDelivery);
        setShowBulkFinalizeModal(true);
    };

    const finalizeBulk = async () => {
        setLoading(true);
        const sessionValue = await resolveOpenSessionId();

        await Promise.all(
          bulkDeliveries.map(order => {
            const updates: any = { status: 'ENTREGUE', session_id: sessionValue };
            if (order.hasReturn) {
              updates.returnStatus = 'RETURNED';
            }
            return supabase
              .from('orders')
              .eq('id', order.id)
              .update(updates);
          })
        );
        const finalizedIds = new Set(bulkDeliveries.map(o => String(o.id)));
        setDbDeliveries(prev => prev.filter(o => !finalizedIds.has(String(o.id))));
        setShowBulkFinalizeModal(false);
        setLoading(false);
        fetchWeeklyCount();
    };

  const formatCurrency = (val: number) => 
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

  const formatDate = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const availableDeliveries = deliveries.filter(o => 
    ['ENVIADO_PARA_ENTREGA', 'SAIU_PARA_ENTREGA'].includes(o.status) && (!o.deliveryDriverId || o.deliveryDriverId === '' || o.deliveryDriverId === 'null' || o.deliveryDriverId === 'undefined')
  );

  const myDeliveries = deliveries.filter(o => 
    String(o.deliveryDriverId) === String(user.id) && o.status !== 'ENTREGUE' && o.status !== 'CANCELADO'
  );

  const displayedDeliveries = activeTab === 'available' 
    ? availableDeliveries 
    : activeTab === 'history' 
        ? historyDeliveries 
        : activeTab === 'all'
            ? deliveries.filter(o => ['ENVIADO_PARA_ENTREGA', 'SAIU_PARA_ENTREGA', 'CHEGUEI_NA_ORIGEM'].includes(o.status) || String(o.deliveryDriverId) === String(user.id))
            : myDeliveries;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20">
      <header className="bg-slate-900 text-white sticky top-0 z-10 border-b border-slate-800">
        <div className="max-w-5xl mx-auto px-4 py-3 flex justify-between items-center gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 bg-white/10 rounded-lg flex items-center justify-center shrink-0">
              <Truck size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="font-semibold text-sm sm:text-base leading-tight truncate">Entregas</h1>
              <p className="text-xs text-slate-300 truncate">
                {user.name} · {settings.storeName}{storeSlug ? ` (${storeSlug})` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden md:flex flex-col items-end">
              <span className="text-xs text-slate-400 leading-none">Na semana</span>
              <span className="text-base font-bold tabular-nums leading-tight mt-0.5">{weeklyCount}</span>
            </div>
            <div className="flex items-center gap-1">
              <InstallPrompt appType="entregador" />
              <button
                onClick={() => { setLoading(true); fetchActiveDeliveries(); fetchWeeklyCount(); }}
                aria-label="Atualizar entregas"
                className="w-10 h-10 flex items-center justify-center hover:bg-white/10 rounded-lg transition-colors"
              >
                <RefreshCw size={18} />
              </button>
              <button
                onClick={handleLogoutWithGps}
                aria-label="Sair"
                title="Sair"
                className="w-10 h-10 flex items-center justify-center hover:bg-red-500/20 rounded-lg transition-colors text-slate-300 hover:text-red-200"
              >
                <LogOut size={18} />
              </button>
            </div>
          </div>
        </div>

        {/* Status Bar (GPS / Visão Gerência) */}
        <div className="bg-slate-800/80 border-t border-white/10">
          <div className="max-w-5xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 md:hidden text-slate-300">
              <span>Semana:</span>
              <span className="font-bold text-white tabular-nums">{weeklyCount}</span>
            </div>
            {isGpsMandatory ? (
              <div className="ml-auto md:ml-0 flex flex-wrap items-center gap-2">
                <div
                  className={`inline-flex items-center gap-1.5 font-medium ${
                    gpsGateState === 'active'
                      ? 'text-emerald-300'
                      : gpsGateState === 'requesting'
                        ? 'text-amber-300'
                        : 'text-red-300'
                  }`}
                  title="O compartilhamento de GPS é obrigatório para entregadores (envio econômico a cada 45s se houver deslocamento de 40m)"
                >
                  <MapPin size={14} className={gpsGateState === 'active' || gpsGateState === 'requesting' ? 'animate-pulse' : ''} />
                  {gpsGateState === 'active'
                    ? 'GPS obrigatório ativo'
                    : gpsGateState === 'requesting'
                      ? 'Ativando GPS...'
                      : 'GPS obrigatório'}
                </div>
                {gpsGateState === 'active' && gpsLastSentAt && (
                  <span className="text-slate-400 tabular-nums">
                    · Enviado às {new Date(gpsLastSentAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
                {gpsErrorMsg && (
                  <span className="text-amber-200 font-medium">{gpsErrorMsg}</span>
                )}
              </div>
            ) : (
              <span className="ml-auto md:ml-0 text-slate-300 font-medium">
                Visão de gerência
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-5 space-y-5">
        {/* Segmented Tabs */}
        <div className="inline-flex w-full bg-slate-200/70 p-1 rounded-xl border border-slate-200 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab('mine')}
            className={`flex-1 min-h-[42px] py-2 px-3 rounded-lg font-medium text-sm transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
              activeTab === 'mine'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Truck size={15} />
            <span>Minhas</span>
            <span className="text-xs text-slate-500 tabular-nums">({myDeliveries.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('available')}
            className={`flex-1 min-h-[42px] py-2 px-3 rounded-lg font-medium text-sm transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
              activeTab === 'available'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package size={15} />
            <span>Disponíveis</span>
            <span className="text-xs text-slate-500 tabular-nums">({availableDeliveries.length})</span>
          </button>
          {user.role === 'GERENTE' && (
            <button
              onClick={() => setActiveTab('all')}
              className={`flex-1 min-h-[42px] py-2 px-3 rounded-lg font-medium text-sm transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeTab === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Truck size={15} />
              <span>Todas</span>
              <span className="text-xs text-slate-500 tabular-nums">({deliveries.length})</span>
            </button>
          )}
          <button
            onClick={() => setActiveTab('history')}
            className={`flex-1 min-h-[42px] py-2 px-3 rounded-lg font-medium text-sm transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock size={15} />
            <span>Histórico</span>
          </button>
        </div>

        {loading && deliveries.length === 0 ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin rounded-full h-7 w-7 border-2 border-slate-300 border-t-slate-900"></div>
          </div>
        ) : displayedDeliveries.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl text-center py-16 px-6">
            <Package size={40} className="mx-auto mb-3 text-slate-300" />
            <p className="text-base font-semibold text-slate-700">
              {activeTab === 'available'
                ? 'Nenhuma entrega disponível'
                : activeTab === 'history'
                  ? 'Nenhuma entrega no histórico recente'
                  : 'Você não tem entregas ativas'}
            </p>
            {activeTab === 'mine' && availableDeliveries.length > 0 && (
              <button
                onClick={() => setActiveTab('available')}
                className="mt-4 min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-medium text-sm transition-colors inline-flex items-center gap-2"
              >
                <Package size={16} />
                Ver {availableDeliveries.length} entrega(s) disponível(is)
              </button>
            )}
          </div>
        ) : (
          <>
            {activeTab === 'mine' && myDeliveries.filter(o => o.status === 'SAIU_PARA_ENTREGA').length > 1 && (
              <button
                onClick={startBulkRoute}
                className="w-full min-h-[48px] py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                <Navigation size={18} />
                Iniciar rota múltipla ({myDeliveries.filter(o => o.status === 'SAIU_PARA_ENTREGA').length} destinos)
              </button>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {displayedDeliveries.map(order => {
                const isReady = order.status === 'ENVIADO_PARA_ENTREGA';
                const isPreparing = order.status === 'PREPARANDO';
                const isWaiting = order.status === 'AGUARDANDO';
                const isDelivered = order.status === 'ENTREGUE';

                let statusTextColor = 'text-blue-700';
                if (isReady) statusTextColor = 'text-emerald-700';
                else if (isPreparing) statusTextColor = 'text-amber-700';
                else if (isWaiting) statusTextColor = 'text-amber-700';
                else if (isDelivered) statusTextColor = 'text-slate-500';

                const statusLabel = order.status.replace(/_/g, ' ').toLowerCase();

                return (
                  <div key={order.id} className={`bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col ${isDelivered ? 'opacity-80' : ''}`}>
                    {/* Card Header */}
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                          #{order.displayId || String(order.id).slice(0, 8)}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className={`font-semibold capitalize ${statusTextColor}`}>{statusLabel}</span>
                        {order.hasReturn ? (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="font-semibold text-purple-700">
                              {order.returnStatus === 'RETORNANDO' ? 'Retornando' : 'Requer retorno'}
                            </span>
                          </>
                        ) : null}
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums shrink-0">{formatDate(order.createdAt)}</span>
                    </div>

                    {activeTab === 'all' && order.deliveryDriverId && (
                      <div className="px-4 py-2 bg-amber-50/60 border-b border-amber-100 flex items-center gap-2 text-xs text-amber-900">
                        <Truck size={14} className="text-amber-600 shrink-0" />
                        <span>
                          Entregador: <strong>{couriers.find(c => c.id === order.deliveryDriverId)?.name || 'Desconhecido'}</strong>
                        </span>
                      </div>
                    )}

                    {/* Card Body */}
                    <div className="p-4 sm:p-5 space-y-4 flex-1 flex flex-col">
                      <div className="space-y-3">
                        <div className="flex items-start gap-2.5">
                          <MapPin className="text-slate-400 mt-0.5 shrink-0" size={17} />
                          <div className="min-w-0">
                            <p className="text-xs text-slate-500">Entregar em</p>
                            <p className="font-semibold text-slate-900 text-sm leading-snug">{order.deliveryAddress || 'Endereço não informado'}</p>
                            {order.referencePoint && (
                              <p className="text-xs text-slate-600 mt-0.5">Ref: {order.referencePoint}</p>
                            )}
                            {order.customerName && (
                              <p className="text-xs text-slate-500 mt-0.5">{order.customerName}</p>
                            )}
                          </div>
                        </div>

                        {order.originAddress && (
                          <div className="flex items-start gap-2.5 pt-2.5 border-t border-slate-100">
                            <Navigation className="text-slate-400 mt-0.5 shrink-0" size={17} />
                            <div>
                              <p className="text-xs text-slate-500">Retirar em</p>
                              <p className="font-medium text-slate-800 text-sm leading-snug">{order.originAddress}</p>
                            </div>
                          </div>
                        )}

                        {order.customerPhone && (
                          <div className="flex items-center gap-2.5 pt-1">
                            <Phone className="text-slate-400 shrink-0" size={16} />
                            <div className="flex items-center gap-3">
                              <a href={`tel:${order.customerPhone}`} className="text-sm font-medium text-slate-800 hover:underline tabular-nums">
                                {order.customerPhone}
                              </a>
                              <a
                                href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800"
                                title="Abrir WhatsApp"
                                onClick={e => e.stopPropagation()}
                              >
                                <MessageCircle size={15} />
                                WhatsApp
                              </a>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Values & Payment */}
                      <div className="pt-3 border-t border-slate-100 space-y-3 mt-auto">
                        <div className="flex justify-between items-end gap-3">
                          <div>
                            <span className="text-xs text-slate-500 block">Taxa de entrega</span>
                            <span className="text-xl font-bold text-slate-900 tabular-nums leading-tight">
                              {Number(order.deliveryFee) > 0 ? formatCurrency(Number(order.deliveryFee)) : 'Grátis'}
                            </span>
                            {(settings.waitstaffCommissions?.[user.id] || 0) > 0 && (
                              <span className="block text-xs text-emerald-700 font-medium tabular-nums mt-0.5">
                                Comissão {formatCurrency(settings.waitstaffCommissions?.[user.id] || 0)}
                              </span>
                            )}
                          </div>
                          <div className="text-right">
                            <span className="text-xs text-slate-500 block">Total do pedido</span>
                            <span className="text-base font-bold text-slate-900 tabular-nums leading-tight">{formatCurrency(order.total)}</span>
                          </div>
                        </div>

                        <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-2">
                          <span className="text-xs font-medium text-slate-500 block">Cobrança</span>
                          <div className="space-y-1.5">
                            {(() => {
                              let payments: { method: string; amount: number }[] = [];
                              if (order.paymentDetails) {
                                try {
                                  payments = JSON.parse(order.paymentDetails);
                                } catch (e) {
                                  payments = [{ method: order.paymentMethod || 'A_PAGAR', amount: order.total }];
                                }
                              } else {
                                payments = [{ method: order.paymentMethod || 'A_PAGAR', amount: order.total }];
                              }

                              return payments.map((p, idx) => {
                                const isCashback = p.method === 'CASHBACK';
                                const isOnline = p.method === 'ONLINE';
                                let methodLabel = p.method;
                                if (p.method === 'A_PAGAR') methodLabel = 'Cobrar na entrega';
                                if (p.method === 'CARTAO') methodLabel = 'Cobrar no cartão';
                                if (p.method === 'DINHEIRO') methodLabel = 'Cobrar em dinheiro';
                                if (p.method === 'ONLINE') methodLabel = 'Pago online';
                                const label = isCashback ? 'Cashback' : methodLabel;

                                return (
                                  <div key={idx} className="space-y-1">
                                    <div className="flex justify-between items-center text-sm">
                                      <span className={`font-semibold ${isOnline ? 'text-emerald-700' : isCashback ? 'text-slate-700' : 'text-red-700'}`}>
                                        {label}
                                      </span>
                                      <span className={`font-bold tabular-nums ${isOnline ? 'text-emerald-700' : 'text-slate-900'}`}>
                                        {formatCurrency(p.amount || 0)}
                                      </span>
                                    </div>
                                    {p.method === 'DINHEIRO' && order.changeFor && order.changeFor > 0 && (
                                      <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200/80 px-2.5 py-1 rounded tabular-nums">
                                        Troco p/ {formatCurrency(order.changeFor)} · Devolver {formatCurrency(order.changeFor - p.amount)}
                                      </p>
                                    )}
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {activeTab === 'available' ? (
                          <button
                            onClick={() => acceptDelivery(order.id)}
                            className={`col-span-2 min-h-[46px] py-2.5 text-white rounded-lg font-semibold text-sm transition-colors flex items-center justify-center gap-2 ${
                              isReady || order.status === 'SAIU_PARA_ENTREGA'
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : 'bg-slate-900 hover:bg-slate-800'
                            }`}
                          >
                            <UserCheck size={17} />
                            {isReady || order.status === 'SAIU_PARA_ENTREGA' ? 'Aceitar entrega' : 'Aceitar e aguardar'}
                          </button>
                        ) : (
                          <>
                            {(isReady || isPreparing || isWaiting) ? (
                              <>
                                {order.originAddress && (
                                  <button
                                    onClick={() => openMap(order.originAddress || '')}
                                    className="min-h-[44px] py-2 bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 rounded-lg font-medium text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5"
                                  >
                                    <Navigation size={15} />
                                    Rota origem
                                  </button>
                                )}
                                <button
                                  onClick={() => updateStatus(order.id, 'CHEGUEI_NA_ORIGEM')}
                                  className={`${order.originAddress ? 'col-span-1' : 'col-span-2'} min-h-[44px] py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5`}
                                >
                                  <MapPin size={15} />
                                  Cheguei na origem
                                </button>
                              </>
                            ) : order.status === 'CHEGUEI_NA_ORIGEM' ? (
                              <button
                                onClick={() => updateStatus(order.id, 'SAIU_PARA_ENTREGA')}
                                className="col-span-2 min-h-[46px] py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                              >
                                <Truck size={17} />
                                Iniciar entrega
                              </button>
                            ) : order.status === 'ENTREGUE' ? (
                              <div className="col-span-2 py-2.5 text-center text-slate-500 text-xs font-medium flex items-center justify-center gap-1.5 bg-slate-50 rounded-lg border border-slate-200">
                                <CheckCircle2 size={15} className="text-emerald-600" />
                                Entrega concluída
                              </div>
                            ) : (
                              <>
                                {order.hasReturn ? (
                                  order.returnStatus === 'RETORNANDO' ? (
                                    <>
                                      <button
                                        onClick={() => openMap(order.originAddress || settings.address || '')}
                                        className="min-h-[44px] py-2 bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 rounded-lg font-medium text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5"
                                      >
                                        <Navigation size={15} />
                                        Rota origem
                                      </button>
                                      <button
                                        onClick={() => updateReturnStatus(order.id, 'RETURNED', 'ENTREGUE')}
                                        className="min-h-[44px] py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5"
                                      >
                                        <CheckCircle2 size={15} />
                                        Confirmar retorno
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        onClick={() => openMap(order.deliveryAddress || '')}
                                        className="min-h-[44px] py-2 bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 rounded-lg font-medium text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5"
                                      >
                                        <Navigation size={15} />
                                        Rota destino
                                      </button>
                                      <button
                                        onClick={() => updateReturnStatus(order.id, 'RETORNANDO')}
                                        className="min-h-[44px] py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5"
                                      >
                                        <CheckCircle2 size={15} />
                                        Iniciar retorno
                                      </button>
                                    </>
                                  )
                                ) : (
                                  <>
                                    <button
                                      onClick={() => openMap(order.deliveryAddress || '')}
                                      className="min-h-[44px] py-2 bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 rounded-lg font-medium text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5"
                                    >
                                      <Navigation size={15} />
                                      Rota destino
                                    </button>
                                    <button
                                      onClick={() => updateStatus(order.id, 'ENTREGUE')}
                                      className="min-h-[44px] py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5"
                                    >
                                      <CheckCircle2 size={15} />
                                      Finalizar
                                    </button>
                                  </>
                                )}
                              </>
                            )}

                            {order.status !== 'ENTREGUE' && (
                              <button
                                onClick={async () => {
                                  if (window.confirm('Tem certeza que deseja cancelar esta entrega? O pedido voltará para a lista de disponíveis.')) {
                                    await supabase
                                      .from('orders')
                                      .eq('id', order.id)
                                      .update({ deliveryDriverId: null, status: 'ENVIADO_PARA_ENTREGA' });
                                  }
                                }}
                                className="col-span-2 min-h-[40px] py-2 bg-white border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-600 hover:text-red-700 rounded-lg font-medium text-xs transition-colors"
                              >
                                Cancelar entrega
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {showBulkFinalizeModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 p-6 w-full max-w-md shadow-xl animate-sheet-up sm:animate-scale-up pb-safe">
            <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 size={24} />
            </div>
            <h3 className="text-lg font-bold text-center text-slate-900">Finalizar rota múltipla?</h3>
            <p className="text-center text-sm text-slate-500 mt-1.5 mb-5">
              Você abriu a rota para {bulkDeliveries.length} destinos. Deseja finalizar todas essas entregas agora?
            </p>
            <div className="space-y-2.5">
              <button
                onClick={finalizeBulk}
                className="w-full min-h-[46px] py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm transition-colors"
              >
                Sim, finalizar todas
              </button>
              <button
                onClick={() => setShowBulkFinalizeModal(false)}
                className="w-full min-h-[44px] py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-medium text-sm transition-colors"
              >
                Não, finalizar manualmente
              </button>
            </div>
          </div>
        </div>
      )}

      {isGpsMandatory && gpsGateState !== 'active' && (
        <div className="fixed inset-0 z-[600] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 sm:p-7 w-full max-w-md shadow-2xl text-center space-y-5 border border-slate-200">
            <div
              className={`mx-auto w-14 h-14 rounded-xl flex items-center justify-center ${
                gpsGateState === 'requesting'
                  ? 'bg-slate-100 text-slate-700'
                  : 'bg-red-50 text-red-600'
              }`}
            >
              {gpsGateState === 'requesting' ? (
                <MapPin size={28} className="animate-pulse" />
              ) : (
                <AlertCircle size={28} />
              )}
            </div>

            <div className="space-y-2">
              <h2 className="text-xl font-bold text-slate-900 leading-tight">
                {gpsGateState === 'requesting'
                  ? 'Ative o GPS para acessar'
                  : gpsGateState === 'denied'
                    ? 'Permissão de GPS obrigatória'
                    : gpsGateState === 'unsupported'
                      ? 'GPS não suportado'
                      : 'Sinal de GPS indisponível'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {gpsGateState === 'requesting'
                  ? 'O compartilhamento de localização em tempo real é obrigatório no portal do entregador. Aceite a solicitação do navegador para continuar.'
                  : gpsGateState === 'denied'
                    ? 'Você bloqueou o acesso à localização. Abra as permissões do navegador (ícone de cadeado ao lado do endereço), permita a Localização e toque em Tentar novamente.'
                    : gpsGateState === 'unsupported'
                      ? 'Este dispositivo ou navegador não oferece suporte à geolocalização. Acesse o portal por um celular ou navegador compatível.'
                      : (gpsErrorMsg || 'Não foi possível obter sua localização agora. Certifique-se de que o GPS do aparelho está ligado e tente novamente.')}
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600">
              Sua posição é atualizada de forma econômica apenas para acompanhamento das entregas pela loja.
            </div>

            <div className="space-y-2.5 pt-1">
              {gpsGateState !== 'unsupported' && (
                <button
                  type="button"
                  onClick={handleRetryGps}
                  className="w-full min-h-[48px] py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <RefreshCw size={16} className={gpsGateState === 'requesting' ? 'animate-spin' : ''} />
                  {gpsGateState === 'requesting' ? 'Verificar GPS novamente' : 'Tentar novamente'}
                </button>
              )}
              <button
                type="button"
                onClick={handleLogoutWithGps}
                className="w-full min-h-[44px] py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-medium text-sm transition-colors flex items-center justify-center gap-2"
              >
                <LogOut size={16} />
                Sair do portal
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="fixed inset-0 z-[500] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={() => setErrorMsg(null)}>
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xl text-center space-y-4 max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <div className="mx-auto w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center">
              <AlertCircle size={24} />
            </div>
            <p className="font-semibold text-slate-900 text-sm leading-snug">{errorMsg}</p>
            <button
              onClick={() => setErrorMsg(null)}
              className="w-full min-h-[44px] py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-semibold text-sm transition-colors"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
