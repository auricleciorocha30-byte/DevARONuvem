import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  X,
  RefreshCw,
  MapPin,
  Truck,
  Clock,
  Navigation,
  Users,
  ExternalLink,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { DriverLocation, Order, StoreSettings, Waitstaff } from '../types';
import { geocodeAddress } from '../lib/deliveryFee';

interface DriverLocationMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeId: string;
  settings: StoreSettings;
  couriers: Waitstaff[];
  orders: Order[];
}

const ONLINE_THRESHOLD_MS = 5 * 60 * 1000; // 5 min
const IDLE_THRESHOLD_MS = 20 * 60 * 1000; // 20 min
const AUTO_REFRESH_INTERVAL_MS = 45 * 1000; // 45s economy interval
const MANUAL_REFRESH_COOLDOWN_MS = 5 * 1000; // 5s anti-spam cooldown

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRelativeTime(ts: number): string {
  if (!ts) return 'sem registro';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'agora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours}h`;
  return new Date(ts).toLocaleDateString('pt-BR');
}

function getDriverStatus(loc?: DriverLocation): 'online' | 'idle' | 'offline' | 'none' {
  if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return 'none';
  const age = Date.now() - loc.updated_at;
  if (!loc.is_tracking || age > IDLE_THRESHOLD_MS) return 'offline';
  if (age <= ONLINE_THRESHOLD_MS) return 'online';
  return 'idle';
}

export default function DriverLocationMapModal({
  isOpen,
  onClose,
  storeId,
  settings,
  couriers,
  orders
}: DriverLocationMapModalProps) {
  const [selectedDriverId, setSelectedDriverId] = useState<string>('ALL');
  const [locations, setLocations] = useState<DriverLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [storeCoords, setStoreCoords] = useState<{ lat: number; lng: number } | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const lastManualFetchRef = useRef(0);
  const hasFittedBoundsRef = useRef(false);

  // Count active deliveries per driver using already-loaded orders (0 DB reads)
  const activeDeliveriesByDriver = useMemo(() => {
    const counts = new Map<string, number>();
    orders.forEach(o => {
      if (
        o.type === 'ENTREGA' &&
        o.deliveryDriverId &&
        o.deliveryDriverId !== 'OUTROS_MEIOS' &&
        ['ENVIADO_PARA_ENTREGA', 'SAIU_PARA_ENTREGA', 'CHEGUEI_NA_ORIGEM'].includes(o.status)
      ) {
        const key = String(o.deliveryDriverId);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
    return counts;
  }, [orders]);

  // One-time cached geocode for store pin (never hits API twice)
  useEffect(() => {
    if (!isOpen || !settings.address) return;
    const cacheKey = `store_geo_v1_${storeId}_${settings.address.trim().toLowerCase()}`;
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
          setStoreCoords(parsed);
          return;
        }
      }
    } catch {}

    let cancelled = false;
    geocodeAddress(settings.address).then(coords => {
      if (cancelled || !coords) return;
      const result = { lat: coords.lat, lng: coords.lon };
      setStoreCoords(result);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(result));
      } catch {}
    }).catch(() => {});

    return () => { cancelled = true; };
  }, [isOpen, storeId, settings.address]);

  const fetchLocations = useCallback(async (driverFilter: string, isManual = false) => {
    if (!storeId) return;
    if (isManual) {
      const elapsed = Date.now() - lastManualFetchRef.current;
      if (elapsed < MANUAL_REFRESH_COOLDOWN_MS) return;
      lastManualFetchRef.current = Date.now();
      setCooldownLeft(Math.ceil(MANUAL_REFRESH_COOLDOWN_MS / 1000));
    }

    setLoading(true);
    setError(null);
    try {
      const driverIdParam = driverFilter === 'ALL' ? undefined : driverFilter;
      const data = await (supabase as any).getDriverLocations(storeId, driverIdParam);
      if (driverIdParam) {
        setLocations(prev => {
          const others = prev.filter(p => String(p.driver_id) !== String(driverIdParam));
          return [...others, ...data];
        });
      } else {
        setLocations(data);
      }
      setLastFetchedAt(Date.now());
    } catch (err: any) {
      console.error('Erro ao buscar localizações:', err);
      setError('Não foi possível consultar as localizações no momento.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  // Countdown timer for manual refresh button
  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = setTimeout(() => setCooldownLeft(c => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldownLeft]);

  // Fetch once when opening modal or changing selected driver
  useEffect(() => {
    if (!isOpen) return;
    hasFittedBoundsRef.current = false;
    fetchLocations(selectedDriverId, false);
  }, [isOpen, selectedDriverId, fetchLocations]);

  // Optional auto-refresh (only when modal open, toggle ON, and tab visible)
  useEffect(() => {
    if (!isOpen || !autoRefresh) return;
    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchLocations(selectedDriverId, false);
      }
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [isOpen, autoRefresh, selectedDriverId, fetchLocations]);

  // Initialize Leaflet map once when modal opens
  useEffect(() => {
    if (!isOpen || !mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const initialCenter: [number, number] = storeCoords
      ? [storeCoords.lat, storeCoords.lng]
      : [-3.7319, -38.5267]; // Default fallback (Brasil - Fortaleza)

    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    };
  }, [isOpen]);

  // Merge registered couriers with latest locations
  const driverCards = useMemo(() => {
    const locMap = new Map<string, DriverLocation>();
    locations.forEach(l => locMap.set(String(l.driver_id), l));

    const list = couriers.map(c => {
      const loc = locMap.get(String(c.id));
      return {
        id: String(c.id),
        name: c.name,
        phone: c.phone,
        location: loc,
        status: getDriverStatus(loc),
        activeCount: activeDeliveriesByDriver.get(String(c.id)) || 0,
      };
    });

    // Include any driver location whose driver was logged in as GERENTE or not in couriers list
    locations.forEach(loc => {
      if (!couriers.some(c => String(c.id) === String(loc.driver_id))) {
        list.push({
          id: String(loc.driver_id),
          name: loc.driver_name || 'Entregador',
          phone: undefined,
          location: loc,
          status: getDriverStatus(loc),
          activeCount: activeDeliveriesByDriver.get(String(loc.driver_id)) || 0,
        });
      }
    });

    const filtered = selectedDriverId === 'ALL'
      ? list
      : list.filter(item => item.id === String(selectedDriverId));

    const rank = { online: 0, idle: 1, offline: 2, none: 3 };
    return filtered.sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));
  }, [couriers, locations, activeDeliveriesByDriver, selectedDriverId]);

  const onlineCount = useMemo(
    () => driverCards.filter(d => d.status === 'online').length,
    [driverCards]
  );

  // Sync markers on Leaflet map whenever driverCards or storeCoords change
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const boundsPoints: [number, number][] = [];

    if (storeCoords) {
      const storeIcon = L.divIcon({
        className: 'custom-store-marker',
        html: `<div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:10px;background:#0f172a;color:#fff;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.3);font-size:15px;">🏪</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      L.marker([storeCoords.lat, storeCoords.lng], { icon: storeIcon })
        .bindPopup(`<div style="font-family:sans-serif;font-size:12px;"><strong>${escapeHtml(settings.storeName || 'Loja')}</strong><br/>Ponto de partida</div>`)
        .addTo(layer);
      boundsPoints.push([storeCoords.lat, storeCoords.lng]);
    }

    driverCards.forEach(driver => {
      const loc = driver.location;
      if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return;

      const color =
        driver.status === 'online' ? '#10b981' :
        driver.status === 'idle' ? '#f59e0b' : '#64748b';
      const statusLabel =
        driver.status === 'online' ? 'Online' :
        driver.status === 'idle' ? 'Parado / Atrasado' : 'Offline / Última posição';
      const initials = escapeHtml((driver.name || 'E').trim().slice(0, 2).toUpperCase());

      const driverIcon = L.divIcon({
        className: 'custom-driver-marker',
        html: `<div style="position:relative;display:flex;flex-direction:column;align-items:center;">
          <div style="width:36px;height:36px;border-radius:9999px;background:${color};color:#fff;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:12px;font-family:sans-serif;">
            ${initials}
          </div>
          <div style="margin-top:2px;background:#0f172a;color:#fff;font-size:10px;font-weight:700;padding:1px 6px;border-radius:6px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.25);font-family:sans-serif;">
            ${escapeHtml(driver.name.split(' ')[0])}
          </div>
        </div>`,
        iconSize: [60, 56],
        iconAnchor: [30, 18],
        popupAnchor: [0, -20],
      });

      const accuracyText = loc.accuracy ? `±${Math.round(loc.accuracy)}m` : '-';
      const externalMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.latitude},${loc.longitude}`)}`;
      const popupHtml = `
        <div style="font-family:sans-serif;font-size:12px;line-height:1.4;min-width:170px;">
          <div style="font-weight:800;font-size:13px;color:#0f172a;margin-bottom:2px;">${escapeHtml(driver.name)}</div>
          <div style="display:inline-block;padding:2px 6px;border-radius:999px;background:${color}22;color:${color};font-weight:700;font-size:10px;margin-bottom:6px;">
            ${statusLabel}
          </div>
          <div style="color:#334155;">Entregas ativas: <strong>${driver.activeCount}</strong></div>
          <div style="color:#334155;">Atualizado: <strong>${escapeHtml(getRelativeTime(loc.updated_at))}</strong></div>
          <div style="color:#64748b;font-size:11px;">Precisão GPS: ${escapeHtml(accuracyText)}</div>
          <a href="${externalMapsUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#2563eb;font-weight:700;text-decoration:none;">
            Abrir no Maps &rarr;
          </a>
        </div>
      `;

      L.marker([loc.latitude, loc.longitude], { icon: driverIcon })
        .bindPopup(popupHtml)
        .addTo(layer);

      boundsPoints.push([loc.latitude, loc.longitude]);
    });

    if (!hasFittedBoundsRef.current && boundsPoints.length > 0) {
      hasFittedBoundsRef.current = true;
      if (boundsPoints.length === 1) {
        map.setView(boundsPoints[0], 15);
      } else {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [45, 45], maxZoom: 16 });
      }
    }
  }, [driverCards, storeCoords, settings.storeName]);

  const focusDriverOnMap = (driverId: string, loc?: DriverLocation) => {
    setSelectedDriverId(driverId);
    const map = mapInstanceRef.current;
    if (map && loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
      map.flyTo([loc.latitude, loc.longitude], 16, { duration: 0.6 });
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 md:p-4" onClick={onClose}>
      <div
        className="bg-white w-full max-w-6xl h-[92vh] md:h-[85vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-gray-100 bg-slate-50 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2.5 bg-blue-600 text-white rounded-2xl shrink-0">
                <MapPin size={20} />
              </div>
              <div className="min-w-0">
                <h2 className="text-base md:text-lg font-black text-slate-900 truncate">
                  Mapa de Entregadores
                </h2>
                <p className="text-[11px] text-slate-500 font-medium truncate">
                  {onlineCount} online • Sem custo de API • Leituras sob demanda
                  {lastFetchedAt ? ` • Consultado às ${new Date(lastFetchedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label className="hidden sm:flex items-center gap-1.5 text-[11px] font-bold text-slate-600 bg-white border border-slate-200 px-2.5 py-1.5 rounded-xl cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={e => setAutoRefresh(e.target.checked)}
                  className="accent-blue-600 rounded"
                />
                Auto (45s)
              </label>

              <button
                type="button"
                onClick={() => fetchLocations(selectedDriverId, true)}
                disabled={loading || cooldownLeft > 0}
                className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-colors"
                title="Consultar localização atual no banco"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                <span className="hidden sm:inline">
                  {cooldownLeft > 0 ? `Aguarde ${cooldownLeft}s` : 'Atualizar'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-xl transition-colors"
                title="Fechar mapa"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Driver Selector Bar */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            <select
              value={selectedDriverId}
              onChange={e => setSelectedDriverId(e.target.value)}
              className="sm:hidden px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none shrink-0"
            >
              <option value="ALL">Todos os entregadores ({couriers.length})</option>
              {couriers.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSelectedDriverId('ALL')}
              className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all shrink-0 ${
                selectedDriverId === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Users size={13} />
              Todos ({couriers.length})
            </button>

            {couriers.map(c => {
              const loc = locations.find(l => String(l.driver_id) === String(c.id));
              const status = getDriverStatus(loc);
              const dotClass =
                status === 'online' ? 'bg-emerald-500' :
                status === 'idle' ? 'bg-amber-500' :
                status === 'offline' ? 'bg-slate-400' : 'bg-slate-200';
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => focusDriverOnMap(String(c.id), loc)}
                  className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all shrink-0 ${
                    String(selectedDriverId) === String(c.id)
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                  {c.name}
                </button>
              );
            })}

            <label className="sm:hidden ml-auto flex items-center gap-1 text-[11px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-1.5 rounded-xl shrink-0">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={e => setAutoRefresh(e.target.checked)}
                className="accent-blue-600"
              />
              Auto 45s
            </label>
          </div>

          {error && (
            <div className="flex items-center gap-2 text-xs font-bold text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded-xl">
              <AlertCircle size={14} />
              {error}
            </div>
          )}
        </div>

        {/* Content: Map + Sidebar */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          <div className="relative flex-1 min-h-[280px] bg-slate-100">
            <div ref={mapContainerRef} className="w-full h-full z-0" />
            {loading && locations.length === 0 && (
              <div className="absolute inset-0 bg-white/70 backdrop-blur-[1px] z-[500] flex items-center justify-center">
                <div className="flex items-center gap-2 bg-white px-4 py-2.5 rounded-2xl shadow-lg border border-slate-100 text-xs font-bold text-slate-700">
                  <Loader2 size={16} className="animate-spin text-blue-600" />
                  Consultando localizações...
                </div>
              </div>
            )}
          </div>

          {/* Driver List */}
          <div className="w-full md:w-80 border-t md:border-t-0 md:border-l border-gray-100 bg-white overflow-y-auto p-3 space-y-2 max-h-[38%] md:max-h-full">
            {driverCards.length === 0 ? (
              <div className="text-center py-8 px-4 text-slate-400">
                <Truck size={28} className="mx-auto mb-2 opacity-40" />
                <p className="text-xs font-bold">Nenhum entregador cadastrado.</p>
                <p className="text-[11px] mt-1">Cadastre entregadores na aba Equipe/Atendentes para acompanhá-los aqui.</p>
              </div>
            ) : (
              driverCards.map(driver => {
                const badgeClass =
                  driver.status === 'online' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                  driver.status === 'idle' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                  driver.status === 'offline' ? 'bg-slate-100 text-slate-600 border-slate-200' :
                  'bg-gray-50 text-gray-400 border-gray-200';
                const badgeText =
                  driver.status === 'online' ? 'Online' :
                  driver.status === 'idle' ? 'Parado' :
                  driver.status === 'offline' ? 'Offline' : 'Sem sinal';

                return (
                  <div
                    key={driver.id}
                    onClick={() => driver.location && focusDriverOnMap(driver.id, driver.location)}
                    className={`p-3 rounded-2xl border transition-all ${
                      driver.location ? 'cursor-pointer hover:border-blue-300 hover:bg-blue-50/30' : 'opacity-75'
                    } ${
                      String(selectedDriverId) === driver.id ? 'border-blue-500 bg-blue-50/40' : 'border-gray-100 bg-gray-50/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-800 truncate">{driver.name}</p>
                        <p className="text-[11px] text-slate-500 font-medium flex items-center gap-1 mt-0.5">
                          <Truck size={11} />
                          {driver.activeCount} {driver.activeCount === 1 ? 'entrega ativa' : 'entregas ativas'}
                        </p>
                      </div>
                      <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-lg border shrink-0 ${badgeClass}`}>
                        {badgeText}
                      </span>
                    </div>

                    {driver.location ? (
                      <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="flex items-center gap-1">
                          <Clock size={11} />
                          {getRelativeTime(driver.location.updated_at)}
                          {driver.location.accuracy ? ` • ±${Math.round(driver.location.accuracy)}m` : ''}
                        </span>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${driver.location.latitude},${driver.location.longitude}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={e => e.stopPropagation()}
                          className="text-blue-600 font-bold hover:underline flex items-center gap-0.5"
                        >
                          <Navigation size={10} />
                          Rota
                          <ExternalLink size={9} />
                        </a>
                      </div>
                    ) : (
                      <p className="mt-2 text-[10px] text-slate-400 italic">
                        Peça ao entregador para ativar &quot;Compartilhar GPS&quot; no Painel de Entregas.
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
