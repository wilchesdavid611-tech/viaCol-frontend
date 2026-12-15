import type {
  CorridorStop,
  DigitalTicket,
  LatLng,
  LiveBus,
  MasterRoute,
  TelemetryPoint,
} from '../types/viacol';
import { evaluateRouteDeviation, haversineDistanceMeters } from './transitLogic';

export const OFFLINE_TELEMETRY_STORAGE_KEY = 'viacol_offline_telemetry_queue';

export interface SegmentFareResult {
  fareCop: number;
  distanceKm: number;
  stopsSpan: number;
}

/**
 * Calculates segment-based inter-municipal fare proportionally along any Sabana corridor.
 * Full corridor = baseFareCop (e.g. $8,500–$9,000 COP); shorter intermediate spans scale proportionally.
 */
export function calculateSegmentFare(
  originStop: Pick<CorridorStop, 'id' | 'km_from_start' | 'order'> | undefined,
  destStop: Pick<CorridorStop, 'id' | 'km_from_start' | 'order'> | undefined,
  baseFareCop = 8500,
  corridorDistanceKm = 34.5
): SegmentFareResult {
  if (!originStop || !destStop || originStop.id === destStop.id) {
    return { fareCop: baseFareCop, distanceKm: 0, stopsSpan: 0 };
  }

  const totalKm = Math.max(10, Number.isFinite(corridorDistanceKm) ? corridorDistanceKm : 34.5);
  const originKm = Number.isFinite(originStop.km_from_start) ? originStop.km_from_start : 0;
  const destKm = Number.isFinite(destStop.km_from_start) ? destStop.km_from_start : totalKm;
  const distanceKm = Math.max(2, Number(Math.abs(destKm - originKm).toFixed(1)));
  const stopsSpan = Math.max(1, Math.abs((destStop.order ?? 1) - (originStop.order ?? 1)));

  // Proportional fare: minimum $3,800 COP for local inter-stop hops, up to baseFareCop for full corridor
  const ratio = Math.min(1, distanceKm / totalKm);
  const rawFare = 3200 + ratio * Math.max(0, baseFareCop - 3200);
  // Round to nearest $100 COP for realistic Colombian transit fares
  const roundedFare = Math.min(baseFareCop, Math.max(3800, Math.round(rawFare / 100) * 100));

  return {
    fareCop: roundedFare,
    distanceKm,
    stopsSpan,
  };
}

export interface GeofenceMatch {
  stop: CorridorStop;
  distanceMeters: number;
}

/**
 * Automatic 100m geofence detection: returns the closest unvisited official stop
 * within `radiusMeters` (default 100m) of the driver's live GPS coordinate.
 */
export function detectStopGeofenceEntry(
  point: LatLng,
  stops: CorridorStop[],
  visitedStopIds: string[],
  radiusMeters = 100
): GeofenceMatch | null {
  if (!point || !Array.isArray(stops) || stops.length === 0) return null;
  const visitedSet = new Set(visitedStopIds);

  let closest: GeofenceMatch | null = null;
  for (const stop of stops) {
    if (!stop || visitedSet.has(stop.id)) continue;
    const dist = Math.round(
      haversineDistanceMeters(point, { lat: stop.lat, lng: stop.lng })
    );
    if (dist <= radiusMeters && (!closest || dist < closest.distanceMeters)) {
      closest = { stop, distanceMeters: dist };
    }
  }
  return closest;
}

export interface DropoffAlarmStatus {
  distanceMeters: number;
  shouldTrigger: boolean;
  formattedDistance: string;
}

/**
 * Compares passenger GPS position against their destination stop and triggers
 * the drop-off safety alarm when strictly within `thresholdMeters` (default 500m).
 */
export function evaluateDropoffAlarm(
  userPos: LatLng,
  destinationStop: Pick<CorridorStop, 'lat' | 'lng'>,
  thresholdMeters = 500
): DropoffAlarmStatus {
  const distanceMeters = Math.round(
    haversineDistanceMeters(userPos, { lat: destinationStop.lat, lng: destinationStop.lng })
  );
  const formattedDistance =
    distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toFixed(1)} km`
      : `${distanceMeters} m`;

  return {
    distanceMeters,
    shouldTrigger: distanceMeters <= thresholdMeters,
    formattedDistance,
  };
}

/**
 * Builds a clean WhatsApp-ready live trip sharing message with bus plate,
 * fleet company, active route, boarding time, seat(s), destination stop, and live tracking URL.
 */
export function buildWhatsAppTripShareText(
  ticket: DigitalTicket,
  trackingUrl?: string
): string {
  const boardingTime = ticket.departure_time || ticket.travel_date_label || 'Hoy';
  const seatList =
    Array.isArray(ticket.seat_numbers) && ticket.seat_numbers.length > 1
      ? `Sillas ${ticket.seat_numbers.join(', ')}`
      : `Silla #${ticket.seat_number}`;
  const liveLink =
    trackingUrl ||
    (typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/?track=${encodeURIComponent(ticket.dispatch_id)}&tkt=${encodeURIComponent(ticket.ticket_code)}`
      : `https://viacol.app/?track=${encodeURIComponent(ticket.dispatch_id)}&tkt=${encodeURIComponent(ticket.ticket_code)}`);

  return [
    `🚌 Viaje en vivo por ViaCol (${ticket.ticket_code})`,
    `• Placa / Bus: ${ticket.plate} (${ticket.company})`,
    `• Ruta activa: ${ticket.corridor_name || `${ticket.origin} → ${ticket.destination}`}`,
    `• Abordaje: ${ticket.origin} · Hora: ${boardingTime} · ${seatList}`,
    `• Paradero destino: ${ticket.destination}`,
    `• Seguimiento en vivo: ${liveLink}`,
  ].join('\n');
}

export type OperationalAlertKind =
  | 'overspeed'
  | 'dwell_tortugueo'
  | 'dwell_over_5min'
  | 'unauthorized_deviation';

export interface OperationalTelemetryAlert {
  id: string;
  kind: OperationalAlertKind;
  severity: 'alta' | 'media';
  dispatchId: string;
  plate: string;
  driverName: string;
  company: string;
  speedKmh: number;
  dwellSeconds?: number;
  deviationMeters?: number;
  title: string;
  detail: string;
  detectedAt: string;
}

export interface BusDwellTracker {
  [dispatchId: string]: {
    slowSinceMs: number;
  };
}

/**
 * Detects automatic operational control alerts for Dispatcher & Admin:
 * 1. Overspeed: speed_kmh > 80 km/h
 * 2. Stationary > 5 min outside official stops (`dwell_over_5min`, >= 300s)
 *    or prolonged dwell ("tortugueo", 180s–299s) outside (> 120m from) any official corridor stop.
 * 3. Unauthorized route deviation: bus is > 200m off its assigned corridor polyline
 *    WITHOUT an authorized alternate route active (`!bus.is_alternate_route`).
 */
export function detectOperationalTelemetryAlerts(
  buses: LiveBus[],
  stops: CorridorStop[],
  dwellTracker: BusDwellTracker,
  nowMs = Date.now(),
  routes: MasterRoute[] = []
): { alerts: OperationalTelemetryAlert[]; nextTracker: BusDwellTracker } {
  const alerts: OperationalTelemetryAlert[] = [];
  const nextTracker: BusDwellTracker = {};

  const allStops: CorridorStop[] =
    routes.length > 0
      ? [...stops, ...routes.flatMap((r) => r.stops || [])]
      : stops || [];

  for (const bus of buses || []) {
    if (!bus) continue;

    const assignedRoute = routes.find((r) => r.id === bus.route_id);
    const busStops = assignedRoute?.stops?.length ? assignedRoute.stops : allStops;

    // 1. Overspeed check (> 80 km/h)
    if (Number(bus.speed_kmh) > 80) {
      alerts.push({
        id: `ops-overspeed-${bus.dispatch_id}`,
        kind: 'overspeed',
        severity: 'alta',
        dispatchId: bus.dispatch_id,
        plate: bus.plate,
        driverName: bus.driver_name || 'Conductor en turno',
        company: bus.company || 'Operador ViaCol',
        speedKmh: Math.round(bus.speed_kmh),
        title: `Exceso de velocidad: ${bus.plate} a ${Math.round(bus.speed_kmh)} km/h`,
        detail: `Supera el límite operacional de 80 km/h en el corredor (${bus.driver_name || 'Conductor'}).`,
        detectedAt: new Date(nowMs).toISOString(),
      });
    }

    // 2. Stationary / Prolonged dwell outside official stops (> 120m)
    const nearOfficialStop = busStops.some(
      (s) =>
        haversineDistanceMeters({ lat: bus.lat, lng: bus.lng }, { lat: s.lat, lng: s.lng }) <= 120
    );

    if (Number(bus.speed_kmh) < 5 && !nearOfficialStop) {
      const existingStart = dwellTracker[bus.dispatch_id]?.slowSinceMs;
      const reportedStationary = Math.max(
        Number(bus.stationary_seconds || 0),
        Number(bus.last_report_seconds_ago || 0)
      );
      const inferredStart =
        existingStart ??
        (reportedStationary >= 180 ? nowMs - reportedStationary * 1000 : nowMs);

      nextTracker[bus.dispatch_id] = { slowSinceMs: inferredStart };
      const dwellSeconds = Math.max(
        reportedStationary,
        Math.floor((nowMs - inferredStart) / 1000)
      );

      if (dwellSeconds >= 300) {
        const mins = Math.floor(dwellSeconds / 60);
        alerts.push({
          id: `ops-dwell5-${bus.dispatch_id}`,
          kind: 'dwell_over_5min',
          severity: 'alta',
          dispatchId: bus.dispatch_id,
          plate: bus.plate,
          driverName: bus.driver_name || 'Conductor en turno',
          company: bus.company || 'Operador ViaCol',
          speedKmh: Math.round(bus.speed_kmh),
          dwellSeconds,
          title: `Tiempo muerto (> 5 min): ${bus.plate}`,
          detail: `Vehículo detenido ${mins} min fuera de paradero oficial (${bus.driver_name || 'Conductor'} · ${bus.company || 'ViaCol'}).`,
          detectedAt: new Date(nowMs).toISOString(),
        });
      } else if (dwellSeconds >= 180) {
        const mins = Math.floor(dwellSeconds / 60);
        alerts.push({
          id: `ops-dwell-${bus.dispatch_id}`,
          kind: 'dwell_tortugueo',
          severity: 'media',
          dispatchId: bus.dispatch_id,
          plate: bus.plate,
          driverName: bus.driver_name || 'Conductor en turno',
          company: bus.company || 'Operador ViaCol',
          speedKmh: Math.round(bus.speed_kmh),
          dwellSeconds,
          title: `Detención prolongada ("tortugueo"): ${bus.plate}`,
          detail: `Velocidad ${Math.round(bus.speed_kmh)} km/h durante ${mins} min fuera de paradero oficial (${bus.driver_name || 'Conductor'}).`,
          detectedAt: new Date(nowMs).toISOString(),
        });
      }
    }

    // 3. Unauthorized route deviation (> 200m off assigned corridor polyline without authorized alternate route)
    if (!bus.is_alternate_route) {
      let devMeters = Number(bus.deviation_meters || 0);
      let isDeviated = Boolean(bus.is_deviated && devMeters > 200);
      if (assignedRoute?.polyline && assignedRoute.polyline.length >= 2) {
        const evaluated = evaluateRouteDeviation(
          { lat: bus.lat, lng: bus.lng },
          assignedRoute.polyline,
          200
        );
        devMeters = Math.max(devMeters, Math.round(evaluated.distanceMeters));
        isDeviated = evaluated.isDeviated || isDeviated;
      }
      if (isDeviated && devMeters > 200) {
        alerts.push({
          id: `ops-deviation-${bus.dispatch_id}`,
          kind: 'unauthorized_deviation',
          severity: 'alta',
          dispatchId: bus.dispatch_id,
          plate: bus.plate,
          driverName: bus.driver_name || 'Conductor en turno',
          company: bus.company || 'Operador ViaCol',
          speedKmh: Math.round(bus.speed_kmh),
          deviationMeters: devMeters,
          title: `Desvío sin alternancia autorizada: ${bus.plate}`,
          detail: `Unidad desviada ${devMeters} m fuera de la polilínea vial asignada sin alternancia aprobada.`,
          detectedAt: new Date(nowMs).toISOString(),
        });
      }
    }
  }

  return { alerts, nextTracker };
}

/**
 * Safely loads persisted offline GPS telemetry points from storage.
 */
export function loadOfflineTelemetryQueue(
  storage: Pick<Storage, 'getItem'> | null | undefined =
    typeof window !== 'undefined' ? window.localStorage : null
): TelemetryPoint[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_TELEMETRY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TelemetryPoint[]).slice(-100) : [];
  } catch {
    return [];
  }
}

/**
 * Safely persists offline GPS telemetry queue to storage (max 100 points).
 */
export function saveOfflineTelemetryQueue(
  points: TelemetryPoint[],
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined =
    typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    if (!points || points.length === 0) {
      storage.removeItem(OFFLINE_TELEMETRY_STORAGE_KEY);
    } else {
      storage.setItem(OFFLINE_TELEMETRY_STORAGE_KEY, JSON.stringify(points.slice(-100)));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}
