import { StoreSettings } from '../types';

interface Coords {
  lat: number;
  lon: number;
  ts: number;
}

const GEOCODE_CACHE_PREFIX = 'geo_cache_v1_';
const GEOCODE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const memoryGeoCache = new Map<string, Coords>();

const getCachedCoords = (query: string): Coords | null => {
  const key = query.trim().toLowerCase();
  const mem = memoryGeoCache.get(key);
  if (mem && Date.now() - mem.ts < GEOCODE_TTL_MS) return mem;

  try {
    const raw = localStorage.getItem(GEOCODE_CACHE_PREFIX + key);
    if (raw) {
      const parsed: Coords = JSON.parse(raw);
      if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number' && Date.now() - parsed.ts < GEOCODE_TTL_MS) {
        memoryGeoCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
};

const saveCachedCoords = (query: string, lat: number, lon: number) => {
  const key = query.trim().toLowerCase();
  const payload: Coords = { lat, lon, ts: Date.now() };
  memoryGeoCache.set(key, payload);
  try {
    localStorage.setItem(GEOCODE_CACHE_PREFIX + key, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
};

export const geocodeAddress = async (query: string): Promise<{ lat: number; lon: number } | null> => {
  if (!query || !query.trim()) return null;
  const cached = getCachedCoords(query);
  if (cached) return { lat: cached.lat, lon: cached.lon };

  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=br&limit=1`
  );
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) return null;

  const lat = parseFloat(data[0].lat);
  const lon = parseFloat(data[0].lon);
  if (isNaN(lat) || isNaN(lon)) return null;

  saveCachedCoords(query, lat, lon);
  return { lat, lon };
};

export const calculateHaversineKm = (
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

export interface DeliveryFeeCalculationResult {
  success: boolean;
  fee: number;
  distanceKm?: number;
  isFreeByTolerance?: boolean;
  error?: string;
}

export const calculateDistanceDeliveryFee = async ({
  settings,
  destinationAddress,
  structuredDestination,
  hasReturn = false,
}: {
  settings: StoreSettings;
  destinationAddress: string;
  structuredDestination?: {
    street?: string;
    number?: string;
    neighborhood?: string;
    city?: string;
  };
  hasReturn?: boolean;
}): Promise<DeliveryFeeCalculationResult> => {
  if (!settings.address) {
    return { success: false, fee: 0, error: 'Endereço da loja não configurado. Não é possível calcular a taxa.' };
  }
  if (!destinationAddress || !destinationAddress.trim()) {
    return { success: false, fee: 0, error: 'Preencha o endereço de destino para calcular a taxa.' };
  }

  const storeParts = settings.address.split(',');
  const cityContext = storeParts.length > 1 ? storeParts[storeParts.length - 1].trim() : '';

  let customerQuery = cityContext ? `${destinationAddress}, ${cityContext}` : destinationAddress;
  if (structuredDestination?.street && structuredDestination?.number) {
    const cCity = structuredDestination.city || cityContext;
    customerQuery = [
      structuredDestination.street,
      structuredDestination.number,
      structuredDestination.neighborhood,
      cCity,
    ]
      .filter(Boolean)
      .join(', ');
  }

  const [storeCoords, custCoords] = await Promise.all([
    geocodeAddress(settings.address),
    geocodeAddress(customerQuery),
  ]);

  if (!storeCoords) {
    return { success: false, fee: 0, error: 'Não foi possível localizar o endereço da loja.' };
  }
  if (!custCoords) {
    return {
      success: false,
      fee: 0,
      error: 'Não foi possível localizar o endereço de destino. Tente informar rua, número e cidade.',
    };
  }

  const distance = calculateHaversineKm(storeCoords.lat, storeCoords.lon, custCoords.lat, custCoords.lon);

  if (settings.freeDeliveryToleranceKm && distance <= settings.freeDeliveryToleranceKm) {
    return {
      success: true,
      fee: 0,
      distanceKm: distance,
      isFreeByTolerance: true,
    };
  }

  if (settings.deliveryFeeRules && settings.deliveryFeeRules.length > 0) {
    const sortedRules = [...settings.deliveryFeeRules].sort((a, b) => a.upToKm - b.upToKm);
    let appliedFee: number | null = null;
    for (const rule of sortedRules) {
      if (distance <= rule.upToKm) {
        appliedFee = Number(rule.fee || 0);
        break;
      }
    }
    if (appliedFee === null) {
      return {
        success: false,
        fee: 0,
        distanceKm: distance,
        error: 'Endereço fora da área de entrega programada.',
      };
    }

    let finalFee = appliedFee;
    if (hasReturn && settings.returnFeePercent) {
      finalFee = +(finalFee * (1 + Number(settings.returnFeePercent) / 100)).toFixed(2);
    }

    return {
      success: true,
      fee: finalFee,
      distanceKm: distance,
    };
  }

  return {
    success: true,
    fee: Number(settings.deliveryFee || 0),
    distanceKm: distance,
  };
};

export interface CepResult {
  street: string;
  neighborhood: string;
  city: string;
  state?: string;
}

export const lookupCep = async (cep: string): Promise<CepResult | null> => {
  const cleanCep = (cep || '').replace(/\D/g, '');
  if (cleanCep.length !== 8) return null;

  const cacheKey = `viacep_cache_${cleanCep}`;
  try {
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch {}

  const res = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`);
  if (!res.ok) return null;
  const data = await res.json();
  if (data.erro) return null;

  const result: CepResult = {
    street: data.logradouro || '',
    neighborhood: data.bairro || '',
    city: data.localidade || '',
    state: data.uf || '',
  };
  try {
    sessionStorage.setItem(cacheKey, JSON.stringify(result));
  } catch {}
  return result;
};
