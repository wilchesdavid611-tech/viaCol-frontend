import type {
  CorridorStop,
  InterleavedScheduleSlot,
  LatLng,
  MasterRoute,
  ShiftScheduleConfig,
  StopBoardingPolicy,
} from '../types/viacol';
import { CALLE_13_HIGHWAY_POLYLINE } from './operationalFixes';

/**
 * High-resolution road-snapped coordinates following the real highway corridors
 * of Sabana Occidente -> Bogotá:
 * 1) Troncal Calle 13 (Facatativá -> Cartagenita -> Madrid -> Mosquera -> Fontibón -> Portal Calle 13)
 * 2) Expreso Calle 80 vía Funza (Facatativá -> Madrid -> Mosquera -> Funza -> Siberia -> Puente de Guadua -> Portal 80)
 * 3) Variante Municipal Sabana (Facatativá -> El Corzo -> Madrid Sur -> Mosquera -> Funza Parque -> Calle 13 / Portal Calle 13)
 */

export const ROUTE_ID_CALLE_13 = 'route-c13-troncal';
export const ROUTE_ID_CALLE_80 = 'route-c80-funza';
export const ROUTE_ID_VARIANTE = 'route-variante-sabana';

export const CALLE_80_FUNZA_HIGHWAY_POLYLINE: LatLng[] = [
  { lat: 4.8136, lng: -74.3545 }, // Facatativá Terminal
  { lat: 4.8082, lng: -74.3490 },
  { lat: 4.8015, lng: -74.3408 },
  { lat: 4.7946, lng: -74.3318 },
  { lat: 4.7892, lng: -74.3248 }, // Cartagenita
  { lat: 4.7798, lng: -74.3112 },
  { lat: 4.7695, lng: -74.2980 },
  { lat: 4.7568, lng: -74.2834 },
  { lat: 4.7420, lng: -74.2708 },
  { lat: 4.7324, lng: -74.2642 }, // Madrid Parque
  { lat: 4.7258, lng: -74.2535 },
  { lat: 4.7165, lng: -74.2420 },
  { lat: 4.7059, lng: -74.2302 }, // Mosquera Glorieta
  { lat: 4.7104, lng: -74.2220 }, // Desvío Norte hacia Funza (Cra 9)
  { lat: 4.7156, lng: -74.2136 },
  { lat: 4.7176, lng: -74.2116 }, // Funza Centro / Parque Principal
  { lat: 4.7262, lng: -74.2055 }, // Vía Funza - Siberia (Variante Cota)
  { lat: 4.7358, lng: -74.1984 },
  { lat: 4.7462, lng: -74.1886 },
  { lat: 4.7544, lng: -74.1795 }, // Glorieta Siberia (Autopista Medellín)
  { lat: 4.7495, lng: -74.1682 }, // Autopista Calle 80 hacia Bogotá
  { lat: 4.7438, lng: -74.1568 },
  { lat: 4.7365, lng: -74.1455 },
  { lat: 4.7285, lng: -74.1338 }, // Puente de Guadua (Calle 80)
  { lat: 4.7224, lng: -74.1246 },
  { lat: 4.7164, lng: -74.1172 },
  { lat: 4.7105, lng: -74.1108 }, // Bogotá - Portal 80
];

export const VARIANTE_SABANA_HIGHWAY_POLYLINE: LatLng[] = [
  { lat: 4.8136, lng: -74.3545 }, // Facatativá Terminal
  { lat: 4.8055, lng: -74.3468 },
  { lat: 4.7932, lng: -74.3315 },
  { lat: 4.7810, lng: -74.3168 },
  { lat: 4.7690, lng: -74.3032 }, // Sector El Corzo / Variante Occidente
  { lat: 4.7565, lng: -74.2940 },
  { lat: 4.7418, lng: -74.2812 },
  { lat: 4.7278, lng: -74.2678 }, // Madrid Sur (Variante)
  { lat: 4.7195, lng: -74.2545 },
  { lat: 4.7102, lng: -74.2398 },
  { lat: 4.7042, lng: -74.2286 }, // Mosquera Centro
  { lat: 4.7128, lng: -74.2195 }, // Conexión Funza Sur
  { lat: 4.7176, lng: -74.2116 }, // Funza Parque
  { lat: 4.7105, lng: -74.2022 }, // Retorno Perimetral Calle 13
  { lat: 4.6978, lng: -74.1945 },
  { lat: 4.6915, lng: -74.1850 }, // Peaje Río Bogotá
  { lat: 4.6824, lng: -74.1695 },
  { lat: 4.6752, lng: -74.1582 }, // Fontibón HB
  { lat: 4.6662, lng: -74.1462 }, // Bogotá - Portal Calle 13
];

export const MASTER_ROUTES_CATALOG: MasterRoute[] = [
  {
    id: ROUTE_ID_CALLE_13,
    code: 'RUTA 01 · TRONCAL C13',
    name: 'Facatativá – Madrid – Mosquera – Portal Calle 13',
    origin: 'Facatativá',
    destination: 'Bogotá (Portal Calle 13)',
    base_fare_cop: 8500,
    distance_km: 34.5,
    estimated_duration_min: 72,
    corridor_avg_speed_kmh: 42,
    status_summary: 'Fluido con tráfico moderado en Peaje Río Bogotá y Fontibón',
    delay_summary_min: 8,
    fleet_company: 'Flota Sabana S.A.',
    route_color: '#1D4ED8',
    service_pattern: 'Con Paradas',
    polyline: CALLE_13_HIGHWAY_POLYLINE,
    stops: [
      {
        id: 'STOP-FACA-01',
        code: 'STOP-FACA-01',
        name: 'Facatativá Terminal',
        municipality: 'Facatativá',
        direction_label: 'Sentido Bogotá (Troncal Calle 13)',
        flow_status: 'Flujo Normal',
        lat: 4.8136,
        lng: -74.3545,
        order: 1,
        km_from_start: 0,
        eta_offset_min: 0,
        boarding_policy: 'solo_subida',
      },
      {
        id: 'STOP-CART-01',
        code: 'STOP-CART-01',
        name: 'Cartagenita',
        municipality: 'Facatativá',
        direction_label: 'Sentido Bogotá (Troncal Calle 13)',
        flow_status: 'Flujo Normal',
        lat: 4.7892,
        lng: -74.3248,
        order: 2,
        km_from_start: 4.4,
        eta_offset_min: 9,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-MADR-01',
        code: 'STOP-MADR-01',
        name: 'Madrid Parque',
        municipality: 'Madrid',
        direction_label: 'Sentido Bogotá (Troncal Calle 13)',
        flow_status: 'Flujo Normal',
        lat: 4.7324,
        lng: -74.2642,
        order: 3,
        km_from_start: 13.8,
        eta_offset_min: 24,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-MOSQ-01',
        code: 'STOP-MOSQ-01',
        name: 'Mosquera Glorieta',
        municipality: 'Mosquera',
        direction_label: 'Sentido Bogotá (Troncal Calle 13)',
        flow_status: 'Flujo Normal',
        lat: 4.7059,
        lng: -74.2302,
        order: 4,
        km_from_start: 18.4,
        eta_offset_min: 35,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-FONT-01',
        code: 'STOP-FONT-01',
        name: 'Fontibón HB (Calle 13)',
        municipality: 'Bogotá D.C.',
        direction_label: 'Ingreso Occidente Calle 13',
        flow_status: 'Tráfico Moderado',
        lat: 4.6752,
        lng: -74.1582,
        order: 5,
        km_from_start: 29.8,
        eta_offset_min: 59,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-BOG-C13',
        code: 'STOP-BOG-C13',
        name: 'Portal Calle 13',
        municipality: 'Bogotá D.C.',
        direction_label: 'Destino Troncal Occidente',
        flow_status: 'Tráfico Moderado',
        lat: 4.6662,
        lng: -74.1462,
        order: 6,
        km_from_start: 34.5,
        eta_offset_min: 72,
        boarding_policy: 'solo_bajada',
      },
    ],
  },
  {
    id: ROUTE_ID_CALLE_80,
    code: 'RUTA 02 · EXPRESO C80',
    name: 'Facatativá – Madrid – Funza – Siberia – Portal 80',
    origin: 'Facatativá',
    destination: 'Bogotá (Portal 80)',
    base_fare_cop: 9000,
    distance_km: 38.2,
    estimated_duration_min: 68,
    corridor_avg_speed_kmh: 47,
    status_summary: 'Corredor alterno activo por Funza y Autopista Calle 80',
    delay_summary_min: 4,
    fleet_company: 'Expreso Cundinamarca',
    route_color: '#059669',
    service_pattern: 'Directo',
    alternate_corridor_note: 'Alternancia rápida por Funza – Siberia – Portal 80 evitando congestión Calle 13',
    polyline: CALLE_80_FUNZA_HIGHWAY_POLYLINE,
    stops: [
      {
        id: 'STOP-FACA-80',
        code: 'STOP-FACA-80',
        name: 'Facatativá Terminal',
        municipality: 'Facatativá',
        direction_label: 'Sentido Bogotá (Calle 80 vía Funza)',
        flow_status: 'Flujo Normal',
        lat: 4.8136,
        lng: -74.3545,
        order: 1,
        km_from_start: 0,
        eta_offset_min: 0,
        boarding_policy: 'solo_subida',
      },
      {
        id: 'STOP-MADR-80',
        code: 'STOP-MADR-80',
        name: 'Madrid Parque',
        municipality: 'Madrid',
        direction_label: 'Sentido Bogotá (Calle 80 vía Funza)',
        flow_status: 'Flujo Normal',
        lat: 4.7324,
        lng: -74.2642,
        order: 2,
        km_from_start: 13.8,
        eta_offset_min: 22,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-MOSQ-80',
        code: 'STOP-MOSQ-80',
        name: 'Mosquera Glorieta',
        municipality: 'Mosquera',
        direction_label: 'Conexión Norte hacia Funza',
        flow_status: 'Flujo Normal',
        lat: 4.7059,
        lng: -74.2302,
        order: 3,
        km_from_start: 18.4,
        eta_offset_min: 31,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-FUNZ-80',
        code: 'STOP-FUNZ-80',
        name: 'Funza Parque Principal',
        municipality: 'Funza',
        direction_label: 'Corredor Funza – Siberia',
        flow_status: 'Flujo Normal',
        lat: 4.7176,
        lng: -74.2116,
        order: 4,
        km_from_start: 21.6,
        eta_offset_min: 38,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-SIBE-80',
        code: 'STOP-SIBE-80',
        name: 'Glorieta Siberia',
        municipality: 'Funza',
        direction_label: 'Empalme Autopista Calle 80',
        flow_status: 'Tráfico Moderado',
        lat: 4.7544,
        lng: -74.1795,
        order: 5,
        km_from_start: 27.9,
        eta_offset_min: 49,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-GUAD-80',
        code: 'STOP-GUAD-80',
        name: 'Puente de Guadua (C80)',
        municipality: 'Bogotá D.C.',
        direction_label: 'Ingreso Autopista Calle 80',
        flow_status: 'Tráfico Moderado',
        lat: 4.7285,
        lng: -74.1338,
        order: 6,
        km_from_start: 34.4,
        eta_offset_min: 60,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-BOG-P80',
        code: 'STOP-BOG-P80',
        name: 'Portal 80',
        municipality: 'Bogotá D.C.',
        direction_label: 'Destino Troncal Calle 80',
        flow_status: 'Flujo Normal',
        lat: 4.7105,
        lng: -74.1108,
        order: 7,
        km_from_start: 38.2,
        eta_offset_min: 68,
        boarding_policy: 'solo_bajada',
      },
    ],
  },
  {
    id: ROUTE_ID_VARIANTE,
    code: 'RUTA 03 · VARIANTE SABANA',
    name: 'Facatativá – El Corzo – Madrid Sur – Funza – Portal Calle 13',
    origin: 'Facatativá',
    destination: 'Bogotá (Portal Calle 13)',
    base_fare_cop: 8500,
    distance_km: 36.8,
    estimated_duration_min: 78,
    corridor_avg_speed_kmh: 39,
    status_summary: 'Variante municipal activa conectando Madrid Sur y Funza con Calle 13',
    delay_summary_min: 6,
    fleet_company: 'Cootransfaca Ltda.',
    route_color: '#7C3AED',
    service_pattern: 'Variante',
    alternate_corridor_note: 'Desvío operacional por Variante Madrid Sur y Funza Parque para descongestionar glorieta',
    polyline: VARIANTE_SABANA_HIGHWAY_POLYLINE,
    stops: [
      {
        id: 'STOP-FACA-VAR',
        code: 'STOP-FACA-VAR',
        name: 'Facatativá Terminal',
        municipality: 'Facatativá',
        direction_label: 'Variante Municipal Sabana',
        flow_status: 'Flujo Normal',
        lat: 4.8136,
        lng: -74.3545,
        order: 1,
        km_from_start: 0,
        eta_offset_min: 0,
        boarding_policy: 'solo_subida',
      },
      {
        id: 'STOP-CORZ-VAR',
        code: 'STOP-CORZ-VAR',
        name: 'El Corzo (Variante)',
        municipality: 'Facatativá',
        direction_label: 'Variante Municipal Sabana',
        flow_status: 'Flujo Normal',
        lat: 4.7690,
        lng: -74.3032,
        order: 2,
        km_from_start: 8.6,
        eta_offset_min: 14,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-MADS-VAR',
        code: 'STOP-MADS-VAR',
        name: 'Madrid Sur',
        municipality: 'Madrid',
        direction_label: 'Variante Municipal Sabana',
        flow_status: 'Flujo Normal',
        lat: 4.7278,
        lng: -74.2678,
        order: 3,
        km_from_start: 15.1,
        eta_offset_min: 27,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-MOSC-VAR',
        code: 'STOP-MOSC-VAR',
        name: 'Mosquera Centro',
        municipality: 'Mosquera',
        direction_label: 'Variante Municipal Sabana',
        flow_status: 'Flujo Normal',
        lat: 4.7042,
        lng: -74.2286,
        order: 4,
        km_from_start: 19.7,
        eta_offset_min: 38,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-FUNP-VAR',
        code: 'STOP-FUNP-VAR',
        name: 'Funza Parque',
        municipality: 'Funza',
        direction_label: 'Conexión Perimetral Calle 13',
        flow_status: 'Flujo Normal',
        lat: 4.7176,
        lng: -74.2116,
        order: 5,
        km_from_start: 22.8,
        eta_offset_min: 46,
        boarding_policy: 'subida_y_bajada',
      },
      {
        id: 'STOP-BOG-VAR',
        code: 'STOP-BOG-VAR',
        name: 'Portal Calle 13',
        municipality: 'Bogotá D.C.',
        direction_label: 'Destino Troncal Occidente',
        flow_status: 'Tráfico Moderado',
        lat: 4.6662,
        lng: -74.1462,
        order: 6,
        km_from_start: 36.8,
        eta_offset_min: 78,
        boarding_policy: 'solo_bajada',
      },
    ],
  },
];

export function getRouteById(routeId: string | undefined, routes: MasterRoute[] = MASTER_ROUTES_CATALOG): MasterRoute {
  return routes.find((r) => r.id === routeId) || routes[0] || MASTER_ROUTES_CATALOG[0];
}

export function formatBoardingPolicyLabel(policy?: StopBoardingPolicy): string {
  if (policy === 'solo_subida') return 'Solo subida';
  if (policy === 'solo_bajada') return 'Solo bajada';
  return 'Subida y bajada';
}

export function addMinutesToHHMM(hhmm: string, deltaMinutes: number): string {
  const parts = String(hhmm || '07:00').split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const baseTotal =
    (Number.isFinite(h) ? h : 7) * 60 + (Number.isFinite(m) ? m : 0) + Math.round(deltaMinutes);
  const normalized = ((baseTotal % 1440) + 1440) % 1440;
  const outH = Math.floor(normalized / 60);
  const outM = normalized % 60;
  return `${String(outH).padStart(2, '0')}:${String(outM).padStart(2, '0')}`;
}

export function parseHHMMToMinutes(hhmm: string): number {
  const [hStr, mStr] = String(hhmm || '05:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  return (Number.isFinite(h) ? h : 5) * 60 + (Number.isFinite(m) ? m : 0);
}

/**
 * Generates an interleaved schedule across fleets and service types (Directo / Con Paradas / Variante)
 * from shift_start to shift_end without simultaneous duplicate launches.
 */
export function buildInterleavedSchedule(
  config: ShiftScheduleConfig,
  routes: MasterRoute[] = MASTER_ROUTES_CATALOG,
  assignedPlates: string[] = [],
  maxSlots = 12
): InterleavedScheduleSlot[] {
  const safeInterval = Math.max(4, Math.min(60, Math.round(config.interval_minutes || 8)));
  const startMin = parseHHMMToMinutes(config.shift_start || '05:00');
  const endMin = Math.max(startMin + safeInterval, parseHHMMToMinutes(config.shift_end || '22:00'));

  const pool =
    config.corridor_mode === 'calle_13'
      ? routes.filter((r) => r.id === ROUTE_ID_CALLE_13 || r.id === ROUTE_ID_VARIANTE)
      : config.corridor_mode === 'calle_80'
        ? routes.filter((r) => r.id === ROUTE_ID_CALLE_80 || r.id === ROUTE_ID_VARIANTE)
        : routes;

  const activeRoutes = pool.length > 0 ? pool : MASTER_ROUTES_CATALOG;
  const slots: InterleavedScheduleSlot[] = [];

  for (let idx = 0; idx < maxSlots; idx++) {
    const depMinutes = startMin + idx * safeInterval;
    if (depMinutes > endMin) break;
    const route = activeRoutes[idx % activeRoutes.length];
    const depHHMM = addMinutesToHHMM('00:00', depMinutes);
    const arrHHMM = addMinutesToHHMM(depHHMM, route.estimated_duration_min || 70);

    slots.push({
      slot_number: idx + 1,
      departure_time: depHHMM,
      estimated_arrival_time: arrHHMM,
      route_id: route.id,
      route_code: route.code,
      route_name: route.name,
      company: route.fleet_company || 'Flota Sabana S.A.',
      route_color: route.route_color || '#1D4ED8',
      service_pattern: route.service_pattern || 'Con Paradas',
      assigned_plate: assignedPlates[idx],
      status: idx < 3 ? 'despachado' : idx < 6 ? 'en_cola' : 'programado',
    });
  }

  return slots;
}

/**
 * Returns all unique official stops across all corridors, grouped or sorted by city.
 */
export function collectOfficialStopsByCity(
  routes: MasterRoute[] = MASTER_ROUTES_CATALOG
): Array<{ municipality: string; stops: Array<CorridorStop & { route_code: string; route_color: string }> }> {
  const order = ['Facatativá', 'Madrid', 'Mosquera', 'Funza', 'Bogotá D.C.'];
  const grouped = new Map<string, Array<CorridorStop & { route_code: string; route_color: string }>>();

  for (const route of routes) {
    for (const stop of route.stops) {
      const city = stop.municipality || 'Sabana Occidente';
      const list = grouped.get(city) || [];
      if (!list.some((s) => s.name === stop.name && s.route_code === route.code)) {
        list.push({
          ...stop,
          route_code: route.code,
          route_color: route.route_color || '#1D4ED8',
        });
      }
      grouped.set(city, list);
    }
  }

  return Array.from(grouped.entries())
    .sort(([a], [b]) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([municipality, stops]) => ({ municipality, stops }));
}

// In-memory OSRM road-geometry cache so repeated renders never re-query the API
const osrmGeometryCache = new Map<string, LatLng[]>();

/**
 * Fetches a true road-snapped polyline from OSRM public driving router for the given stops,
 * caching the result and gracefully falling back to the dense highway polyline if offline.
 */
export async function fetchOsrmRoadPolyline(
  routeId: string,
  stops: CorridorStop[],
  fallbackPolyline: LatLng[]
): Promise<LatLng[]> {
  const cached = osrmGeometryCache.get(routeId);
  if (cached && cached.length >= 2) {
    return cached;
  }

  if (!stops || stops.length < 2 || typeof fetch !== 'function') {
    return fallbackPolyline;
  }

  const coordsParam = stops.map((s) => `${s.lng.toFixed(5)},${s.lat.toFixed(5)}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 2800) : null;

  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller?.signal,
    });
    if (!res.ok) {
      return fallbackPolyline;
    }
    const data = await res.json();
    const coords: unknown = data?.routes?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length >= 6) {
      const mapped: LatLng[] = [];
      for (const pair of coords) {
        if (Array.isArray(pair) && pair.length >= 2) {
          const lng = Number(pair[0]);
          const lat = Number(pair[1]);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            mapped.push({ lat, lng });
          }
        }
      }
      if (mapped.length >= 6) {
        osrmGeometryCache.set(routeId, mapped);
        return mapped;
      }
    }
  } catch {
    // Graceful fallback to high-resolution road polyline
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  return fallbackPolyline;
}
