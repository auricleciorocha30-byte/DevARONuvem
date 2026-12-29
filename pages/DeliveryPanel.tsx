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
    <div className="min-h-screen bg-gray-100 font-sans text-gray-900 pb-20">
      <header className="bg-blue-900 text-white p-4 shadow-lg sticky top-0 z-10">
        <div className="max-w-5xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/10 rounded-xl">
              <Truck size={24} />
            </div>
            <div>
              <h1 className="font-bold text-lg leading-tight">Painel de Entregas</h1>
              <p className="text-xs text-blue-200">Olá, {user.name} ({user.role})</p>
              <p className="text-[10px] text-blue-300 font-bold tracking-wider uppercase mt-0.5">{settings.storeName} {storeSlug ? `(${storeSlug})` : ''}</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden md:flex flex-col items-end">
                <span className="text-[10px] text-blue-200 uppercase font-bold tracking-wider">Entregas na Semana</span>
                <span className="text-xl font-black">{weeklyCount}</span>
            </div>
            <div className="flex gap-2">
              <InstallPrompt appType="entregador" />
              <button onClick={() => { setLoading(true); fetchActiveDeliveries(); fetchWeeklyCount(); }} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                <RefreshCw size={20} />
              </button>
              <button onClick={handleLogoutWithGps} className="p-2 hover:bg-red-500/20 rounded-full transition-colors text-red-200 hover:text-red-100" title="Sair">
                <LogOut size={20} />
              </button>
            </div>
          </div>
        </div>
        <div className="max-w-5xl mx-auto mt-2 flex flex-wrap items-center justify-between gap-2 bg-blue-800/50 p-2 rounded-lg">
            <div className="flex items-center gap-2 md:hidden">
              <span className="text-xs text-blue-200 uppercase font-bold tracking-wider">Semana:</span>
              <span className="text-base font-black">{weeklyCount}</span>
            </div>
            {isGpsMandatory ? (
              <div className="ml-auto md:ml-0 flex flex-wrap items-center gap-2">
                <div
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${
                    gpsGateState === 'active'
                      ? 'bg-emerald-500 text-white shadow-sm'
                      : gpsGateState === 'requesting'
                        ? 'bg-amber-500/90 text-white'
                        : 'bg-red-500 text-white'
                  }`}
                  title="O compartilhamento de GPS é obrigatório para entregadores (envio econômico a cada 45s se houver deslocamento de 40m)"
                >
                  <MapPin size={14} className={gpsGateState === 'active' || gpsGateState === 'requesting' ? 'animate-pulse' : ''} />
                  {gpsGateState === 'active'
                    ? 'GPS Obrigatório Ativo'
                    : gpsGateState === 'requesting'
                      ? 'Ativando GPS...'
                      : 'GPS Obrigatório'}
                </div>
                {gpsGateState === 'active' && gpsLastSentAt && (
                  <span className="text-[10px] text-emerald-200 font-medium">
                    Enviado às {new Date(gpsLastSentAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
                {gpsErrorMsg && (
                  <span className="text-[10px] text-amber-200 font-bold">{gpsErrorMsg}</span>
                )}
              </div>
            ) : (
              <span className="ml-auto md:ml-0 text-[10px] text-blue-200 font-bold uppercase tracking-wider">
                Visão de Gerência
              </span>
            )}
        </div>
      </header>

      <div className="max-w-5xl mx-auto p-4">
        <div className="flex bg-white rounded-xl p-1 shadow-sm mb-6 overflow-x-auto">
            <button 
                onClick={() => setActiveTab('mine')}
                className={`flex-1 py-3 px-4 rounded-lg font-bold text-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                    activeTab === 'mine' 
                    ? 'bg-blue-100 text-blue-700 shadow-sm' 
                    : 'text-gray-500 hover:bg-gray-50'
                }`}
            >
                <Truck size={16} />
                Minhas ({myDeliveries.length})
            </button>
            <button 
                onClick={() => setActiveTab('available')}
                className={`flex-1 py-3 px-4 rounded-lg font-bold text-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                    activeTab === 'available' 
                    ? 'bg-green-100 text-green-700 shadow-sm' 
                    : 'text-gray-500 hover:bg-gray-50'
                }`}
            >
                <Package size={16} />
                Disponíveis ({availableDeliveries.length})
            </button>
            {user.role === 'GERENTE' && (
                <button 
                    onClick={() => setActiveTab('all')}
                    className={`flex-1 py-3 px-4 rounded-lg font-bold text-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                        activeTab === 'all' 
                        ? 'bg-amber-100 text-amber-800 shadow-sm' 
                        : 'text-gray-500 hover:bg-gray-50'
                    }`}
                >
                    <Truck size={16} />
                    Todas ({deliveries.length})
                </button>
            )}
            <button 
                onClick={() => setActiveTab('history')}
                className={`flex-1 py-3 px-4 rounded-lg font-bold text-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                    activeTab === 'history' 
                    ? 'bg-purple-100 text-purple-700 shadow-sm' 
                    : 'text-gray-500 hover:bg-gray-50'
                }`}
            >
                <Clock size={16} />
                Histórico
            </button>
        </div>

        {loading && deliveries.length === 0 ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-900"></div>
          </div>
        ) : displayedDeliveries.length === 0 ? (
          <div className="text-center py-20">
            <Package size={64} className="mx-auto mb-4 text-gray-300" />
            <p className="text-xl font-bold text-gray-400">
                {activeTab === 'available' 
                    ? 'Nenhuma entrega disponível' 
                    : activeTab === 'history'
                        ? 'Nenhuma entrega no histórico recente'
                        : 'Você não tem entregas ativas'}
            </p>
            {activeTab === 'mine' && availableDeliveries.length > 0 && (
              <button
                onClick={() => setActiveTab('available')}
                className="mt-4 px-6 py-3 bg-green-600 text-white rounded-xl font-bold text-sm shadow-lg hover:bg-green-700 transition-all inline-flex items-center gap-2"
              >
                <Package size={18} />
                Ver {availableDeliveries.length} entrega(s) disponível(is)
              </button>
            )}
          </div>
        ) : (
          <>
            {activeTab === 'mine' && myDeliveries.filter(o => o.status === 'SAIU_PARA_ENTREGA').length > 1 && (
                <button 
                    onClick={startBulkRoute}
                    className="w-full mb-4 py-4 bg-purple-600 text-white rounded-xl font-bold shadow-lg hover:bg-purple-700 active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                    <Navigation size={20} />
                    Iniciar Rota Múltipla ({myDeliveries.filter(o => o.status === 'SAIU_PARA_ENTREGA').length} destinos)
                </button>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {displayedDeliveries.map(order => {
              const isReady = order.status === 'ENVIADO_PARA_ENTREGA';
              const isPreparing = order.status === 'PREPARANDO';
              const isWaiting = order.status === 'AGUARDANDO';
              const isDelivered = order.status === 'ENTREGUE';
              
              let borderColor = 'border-blue-100';
              let headerBg = 'bg-blue-50';
              let badgeStyle = 'bg-blue-200 text-blue-800';

              if (isReady) {
                  borderColor = 'border-green-100';
                  headerBg = 'bg-green-50';
                  badgeStyle = 'bg-green-200 text-green-800';
              } else if (isPreparing) {
                  borderColor = 'border-orange-100';
                  headerBg = 'bg-orange-50';
                  badgeStyle = 'bg-orange-200 text-orange-800';
              } else if (isWaiting) {
                  borderColor = 'border-yellow-100';
                  headerBg = 'bg-yellow-50';
                  badgeStyle = 'bg-yellow-200 text-yellow-800';
              } else if (isDelivered) {
                  borderColor = 'border-gray-100 opacity-75';
                  headerBg = 'bg-gray-50';
                  badgeStyle = 'bg-gray-200 text-gray-800';
              }

              return (
              <div key={order.id} className={`bg-white rounded-2xl shadow-sm border-2 overflow-hidden transition-all ${borderColor}`}>
                <div className={`p-4 flex justify-between items-center ${headerBg}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-lg text-gray-700">#{order.displayId || String(order.id).slice(0,8)}</span>
                    <span className={`text-[10px] font-bold px-2 py-1 rounded-full uppercase tracking-wider ${badgeStyle}`}>
                      {order.status.replace(/_/g, ' ')}
                    </span>
                    {order.hasReturn ? (
                        <span className={`text-[10px] font-black px-2 py-1 rounded-full uppercase tracking-wider ${order.returnStatus === 'RETORNANDO' ? 'bg-purple-100 text-purple-700 border border-purple-200' : 'bg-orange-100 text-orange-700 border border-orange-200'}`}>
                            {order.returnStatus === 'RETORNANDO' ? 'RETORNO EM ANDAMENTO' : 'REQUER RETORNO'}
                        </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1 text-xs font-bold text-gray-500">
                    <Clock size={14} />
                    {formatDate(order.createdAt)}
                  </div>
                </div>

                {activeTab === 'all' && order.deliveryDriverId && (
                    <div className="px-4 py-2 bg-yellow-50 border-b border-yellow-100 flex items-center gap-2">
                        <Truck size={14} className="text-yellow-600" />
                        <span className="text-xs font-bold text-yellow-800">
                            Entregador: {couriers.find(c => c.id === order.deliveryDriverId)?.name || 'Desconhecido'}
                        </span>
                    </div>
                )}

                <div className="p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="text-gray-400 mt-1 shrink-0" size={18} />
                    <div>
                      <p className="text-[10px] uppercase font-bold text-gray-400">Entregar em:</p>
                      <p className="font-bold text-gray-800 text-sm">{order.deliveryAddress || 'Endereço não informado'}</p>
                      {order.referencePoint && (
                          <p className="text-xs text-blue-600 font-bold mt-1">Ref: {order.referencePoint}</p>
                      )}
                      <p className="text-xs text-gray-500 mt-1">{order.customerName}</p>
                    </div>
                  </div>

                  {order.originAddress && (
                      <div className="flex items-start gap-3 pt-2 border-t border-gray-50">
                          <Navigation className="text-gray-400 mt-1 shrink-0" size={18} />
                          <div>
                              <p className="text-[10px] uppercase font-bold text-gray-400">Retirar em:</p>
                              <p className="font-bold text-gray-800 text-sm">{order.originAddress}</p>
                          </div>
                      </div>
                  )}
                  
                  {order.customerPhone && (
                    <div className="flex items-center gap-3">
                      <Phone className="text-gray-400 shrink-0" size={18} />
                      <div className="flex items-center gap-2">
                          <a href={`tel:${order.customerPhone}`} className="text-sm font-bold text-blue-600 hover:underline">
                            {order.customerPhone}
                          </a>
                          <a 
                              href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}`} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="text-green-500 hover:text-green-600"
                              title="Abrir WhatsApp"
                              onClick={e => e.stopPropagation()}
                          >
                              <MessageCircle size={16} />
                          </a>
                      </div>
                    </div>
                  )}

                  <div className="pt-4 border-t border-gray-100 flex justify-between items-start flex-col gap-4">
                    
                    <div className="flex justify-between w-full items-center">
                        <div className="flex flex-col">
                            <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider mb-1">Taxa de Entrega</span>
                            <div className="flex items-center gap-2">
                                <span className="text-3xl font-black text-blue-600 leading-none">
                                    {Number(order.deliveryFee) > 0 ? formatCurrency(Number(order.deliveryFee)) : 'GRÁTIS'}
                                </span>
                                {(settings.waitstaffCommissions?.[user.id] || 0) > 0 && (
                                    <span className="bg-green-100 text-green-700 text-[10px] font-black px-2 py-1 rounded-lg border border-green-200">
                                        Sua Comissão: {formatCurrency(settings.waitstaffCommissions?.[user.id] || 0)}
                                    </span>
                                )}
                            </div>
                        </div>
                        <div className="flex flex-col items-end text-right">
                            <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider mb-1">Total do Pedido</span>
                            <span className="text-xl font-black text-gray-900 leading-none">{formatCurrency(order.total)}</span>
                        </div>
                    </div>

                    <div className="flex flex-col w-full bg-gray-50 p-3 rounded-xl border border-gray-100">
                        <span className="text-[10px] text-gray-500 font-bold uppercase mb-2">O que cobrar do cliente</span>
                        <div className="flex flex-col gap-2">
                            {(() => {
                                let payments: { method: string, amount: number }[] = [];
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
                                    const colorClass = isCashback ? 'text-purple-600 bg-purple-100' : p.method === 'ONLINE' ? 'text-green-700 bg-green-100 border border-green-200' : 'text-red-700 bg-red-100 border border-red-200';
                                    
                                    let methodLabel = p.method;
                                    if (p.method === 'A_PAGAR') methodLabel = 'Cobrar na Entrega';
                                    if (p.method === 'CARTAO') methodLabel = 'Cobrar (Cartão)';
                                    if (p.method === 'DINHEIRO') methodLabel = 'Cobrar (Dinheiro)';
                                    if (p.method === 'ONLINE') methodLabel = 'Já Pago (Online)';
                                    
                                    const label = isCashback ? 'Cashback' : methodLabel;
                                    
                                    return (
                                        <div key={idx} className="flex flex-col items-start w-full">
                                            <div className="flex justify-between items-center w-full">
                                                <span className={`font-black uppercase text-sm md:text-base px-3 py-1 rounded shadow-sm ${colorClass}`}>
                                                    {label}
                                                </span>
                                                <span className={`font-black text-lg ${p.method === 'ONLINE' ? 'text-green-600' : 'text-red-600'}`}>
                                                    {formatCurrency(p.amount || 0)}
                                                </span>
                                            </div>
                                            {p.method === 'DINHEIRO' && order.changeFor && order.changeFor > 0 && (
                                                <span className="text-[11px] font-black text-orange-700 uppercase bg-orange-100 border border-orange-200 shadow-sm px-2 py-1 rounded mt-2 inline-block">
                                                    Levar troco para: {formatCurrency(order.changeFor)} (Devolver: {formatCurrency(order.changeFor - p.amount)})
                                                </span>
                                            )}
                                        </div>
                                    );
                                });
                            })()}
                        </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    {activeTab === 'available' ? (
                        <button 
                            onClick={() => acceptDelivery(order.id)}
                            className={`col-span-2 py-3 text-white rounded-xl font-bold shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2 ${isReady || order.status === 'SAIU_PARA_ENTREGA' ? 'bg-green-600 hover:bg-green-700' : 'bg-blue-600 hover:bg-blue-700'}`}
                        >
                            <UserCheck size={18} />
                            {isReady || order.status === 'SAIU_PARA_ENTREGA' ? 'Aceitar Entrega' : 'Aceitar e Aguardar'}
                        </button>
                    ) : (
                        <>
                            {(isReady || isPreparing || isWaiting) ? (
                                <>
                                    {order.originAddress && (
                                        <button 
                                            onClick={() => openMap(order.originAddress || '')}
                                            className="py-3 bg-blue-50 text-blue-600 rounded-xl font-bold hover:bg-blue-100 transition-all flex items-center justify-center gap-2"
                                        >
                                            <Navigation size={18} />
                                            Rota Origem
                                        </button>
                                    )}
                                    <button 
                                        onClick={() => updateStatus(order.id, 'CHEGUEI_NA_ORIGEM')}
                                        className={`${order.originAddress ? 'col-span-1' : 'col-span-2'} py-3 bg-orange-500 text-white rounded-xl font-bold shadow-lg hover:bg-orange-600 active:scale-95 transition-all flex items-center justify-center gap-2`}
                                    >
                                        <MapPin size={18} />
                                        Cheguei na Origem
                                    </button>
                                </>
                            ) : order.status === 'CHEGUEI_NA_ORIGEM' ? (
                                <button 
                                    onClick={() => updateStatus(order.id, 'SAIU_PARA_ENTREGA')}
                                    className="col-span-2 py-3 bg-green-600 text-white rounded-xl font-bold shadow-lg hover:bg-green-700 active:scale-95 transition-all flex items-center justify-center gap-2"
                                >
                                    <Truck size={18} />
                                    Iniciar Entrega
                                </button>
                            ) : order.status === 'ENTREGUE' ? (
                                <div className="col-span-2 py-2 text-center text-gray-400 text-sm font-bold uppercase flex items-center justify-center gap-2 bg-gray-50 rounded-xl border border-gray-100">
                                    <CheckCircle2 size={16} />
                                    Entrega Concluída
                                </div>
                            ) : (
                                <>
                                    {order.hasReturn ? (
                                        order.returnStatus === 'RETORNANDO' ? (
                                            <>
                                                <button 
                                                onClick={() => openMap(order.originAddress || settings.address || '')}
                                                className="py-3 bg-blue-50 text-blue-600 rounded-xl font-bold hover:bg-blue-100 transition-all flex items-center justify-center gap-2"
                                                >
                                                <Navigation size={18} />
                                                Rota Origem
                                                </button>
                                                <button 
                                                onClick={() => updateReturnStatus(order.id, 'RETURNED', 'ENTREGUE')}
                                                className="py-3 bg-purple-600 text-white rounded-xl font-bold shadow-lg hover:bg-purple-700 active:scale-95 transition-all flex items-center justify-center gap-2"
                                                >
                                                <CheckCircle2 size={18} />
                                                Confirmar Retorno & Finalizar
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <button 
                                                onClick={() => openMap(order.deliveryAddress || '')}
                                                className="py-3 bg-blue-50 text-blue-600 rounded-xl font-bold hover:bg-blue-100 transition-all flex items-center justify-center gap-2"
                                                >
                                                <Navigation size={18} />
                                                Rota Destino
                                                </button>
                                                <button 
                                                onClick={() => updateReturnStatus(order.id, 'RETORNANDO')}
                                                className="py-3 bg-orange-600 text-white rounded-xl font-bold shadow-lg hover:bg-orange-700 active:scale-95 transition-all flex items-center justify-center gap-2"
                                                >
                                                <CheckCircle2 size={18} />
                                                Entregue (Iniciar Retorno)
                                                </button>
                                            </>
                                        )
                                    ) : (
                                        <>
                                            <button 
                                            onClick={() => openMap(order.deliveryAddress || '')}
                                            className="py-3 bg-blue-50 text-blue-600 rounded-xl font-bold hover:bg-blue-100 transition-all flex items-center justify-center gap-2"
                                            >
                                            <Navigation size={18} />
                                            Rota Destino
                                            </button>
                                            <button 
                                            onClick={() => updateStatus(order.id, 'ENTREGUE')}
                                            className="py-3 bg-green-600 text-white rounded-xl font-bold shadow-lg hover:bg-green-700 active:scale-95 transition-all flex items-center justify-center gap-2"
                                            >
                                            <CheckCircle2 size={18} />
                                            Finalizar
                                            </button>
                                        </>
                                    )}
                                </>
                            )}
                            
                            {order.status !== 'ENTREGUE' && (
                                <button 
                                    onClick={async () => { 
                                        if(window.confirm('Tem certeza que deseja cancelar esta entrega? O pedido voltará para a lista de disponíveis.')) {
                                            await supabase
                                                .from('orders')
                                                .eq('id', order.id)
                                                .update({ deliveryDriverId: null, status: 'ENVIADO_PARA_ENTREGA' });
                                        }
                                    }}
                                    className="col-span-2 py-2 bg-red-50 text-red-600 rounded-xl font-bold hover:bg-red-100 transition-all flex items-center justify-center gap-2 mt-2"
                                >
                                    Cancelar Entrega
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
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl animate-scale-up">
                <div className="flex justify-center mb-4">
                    <div className="p-4 bg-green-100 rounded-full text-green-600">
                        <CheckCircle2 size={48} />
                    </div>
                </div>
                <h3 className="text-2xl font-black text-center text-gray-800 mb-2">Deu tudo certo?</h3>
                <p className="text-center text-gray-500 mb-6 font-medium">
                    Você abriu a rota para {bulkDeliveries.length} destinos. Deseja finalizar todas essas entregas de uma vez?
                </p>
                <div className="space-y-3">
                    <button 
                        onClick={finalizeBulk}
                        className="w-full py-4 bg-green-600 text-white rounded-xl font-bold shadow-lg hover:bg-green-700 active:scale-95 transition-all text-lg"
                    >
                        Sim, finalizar todas
                    </button>
                    <button 
                        onClick={() => setShowBulkFinalizeModal(false)}
                        className="w-full py-4 bg-gray-100 text-gray-600 rounded-xl font-bold hover:bg-gray-200 active:scale-95 transition-all"
                    >
                        Não, finalizar manualmente
                    </button>
                </div>
            </div>
        </div>
      )}

      {isGpsMandatory && gpsGateState !== 'active' && (
        <div className="fixed inset-0 z-[600] bg-blue-950/95 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-7 w-full max-w-md shadow-2xl text-center space-y-5 border border-blue-100">
            <div
              className={`mx-auto w-20 h-20 rounded-3xl flex items-center justify-center ${
                gpsGateState === 'requesting'
                  ? 'bg-blue-100 text-blue-600'
                  : 'bg-red-100 text-red-600'
              }`}
            >
              {gpsGateState === 'requesting' ? (
                <MapPin size={40} className="animate-bounce" />
              ) : (
                <AlertCircle size={40} />
              )}
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-black text-gray-900 leading-tight">
                {gpsGateState === 'requesting'
                  ? 'Ative o GPS para acessar'
                  : gpsGateState === 'denied'
                    ? 'Permissão de GPS obrigatória'
                    : gpsGateState === 'unsupported'
                      ? 'GPS não suportado'
                      : 'Sinal de GPS indisponível'}
              </h2>
              <p className="text-sm text-gray-600 font-medium leading-relaxed">
                {gpsGateState === 'requesting'
                  ? 'O compartilhamento de localização em tempo real é obrigatório no portal do entregador. Aceite a solicitação do navegador para continuar.'
                  : gpsGateState === 'denied'
                    ? 'Você bloqueou o acesso à localização. Para usar o portal de entregas, abra as permissões do navegador (ícone de cadeado ao lado do endereço), permita a Localização e toque em Tentar Novamente.'
                    : gpsGateState === 'unsupported'
                      ? 'Este dispositivo ou navegador não oferece suporte à geolocalização. Acesse o portal por um celular ou navegador compatível.'
                      : (gpsErrorMsg || 'Não foi possível obter sua localização agora. Certifique-se de que o GPS do aparelho está ligado e tente novamente.')}
              </p>
            </div>

            <div className="bg-blue-50 border border-blue-100 rounded-2xl p-3 text-xs text-blue-900 font-semibold">
              Sua posição é atualizada de forma econômica apenas para acompanhamento das entregas pela loja.
            </div>

            <div className="space-y-2.5 pt-1">
              {gpsGateState !== 'unsupported' && (
                <button
                  type="button"
                  onClick={handleRetryGps}
                  className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-sm uppercase tracking-wider shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  <RefreshCw size={18} className={gpsGateState === 'requesting' ? 'animate-spin' : ''} />
                  {gpsGateState === 'requesting' ? 'Verificar GPS novamente' : 'Tentar Novamente'}
                </button>
              )}
              <button
                type="button"
                onClick={handleLogoutWithGps}
                className="w-full py-3.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-2xl font-bold text-sm transition-all flex items-center justify-center gap-2"
              >
                <LogOut size={18} />
                Sair do Portal
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="fixed inset-0 z-[500] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in" onClick={() => setErrorMsg(null)}>
          <div className="bg-white p-8 rounded-[2.5rem] shadow-2xl text-center space-y-4 animate-scale-up max-w-sm w-full border border-orange-100" onClick={e => e.stopPropagation()}>
            <div className="relative mx-auto w-20 h-20 bg-orange-100 text-orange-600 rounded-3xl flex items-center justify-center">
              <div className="absolute inset-0 bg-orange-100/50 rounded-3xl animate-ping" />
              <AlertCircle size={40} className="relative z-10" />
            </div>
            <p className="font-bold text-gray-800 text-lg leading-tight">{errorMsg}</p>
            <button onClick={() => setErrorMsg(null)} className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-xl active:scale-95 transition-all">Entendi</button>
          </div>
        </div>
      )}
    </div>
  );
}
