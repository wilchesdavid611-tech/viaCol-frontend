import type {
  BusSeat,
  CorridorStop,
  LatLng,
  LiveBus,
  SeatPosition,
  TelemetryPoint,
} from '../types/viacol';

const EARTH_RADIUS_M = 6371000;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance between two WGS84 coordinates in meters.
 */
export function haversineDistanceMeters(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Computes minimum distance in meters from a point to a route polyline
 * and flags route deviation when distance exceeds thresholdMeters (200m per spec).
 */
export function evaluateRouteDeviation(
  point: LatLng,
  polyline: LatLng[],
  thresholdMeters = 200
): { distanceMeters: number; isDeviated: boolean } {
  if (polyline.length === 0) {
    return { distanceMeters: 0, isDeviated: false };
  }
  if (polyline.length === 1) {
    const d = Math.round(haversineDistanceMeters(point, polyline[0]));
    return { distanceMeters: d, isDeviated: d > thresholdMeters };
  }

  let minDistance = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    const segStart = polyline[i];
    const segEnd = polyline[i + 1];
    // Project in local planar approximation (accurate over short corridor segments)
    const cosLat = Math.cos(toRadians(point.lat));
    const ax = segStart.lng * cosLat;
    const ay = segStart.lat;
    const bx = segEnd.lng * cosLat;
    const by = segEnd.lat;
    const px = point.lng * cosLat;
    const py = point.lat;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    const t = abLenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));

    const closest: LatLng = {
      lat: segStart.lat + t * (segEnd.lat - segStart.lat),
      lng: segStart.lng + t * (segEnd.lng - segStart.lng),
    };
    const d = haversineDistanceMeters(point, closest);
    if (d < minDistance) {
      minDistance = d;
    }
  }

  const rounded = Math.round(minDistance);
  return { distanceMeters: rounded, isDeviated: rounded > thresholdMeters };
}

/**
 * Evaluates backend telemetry status flags:
 * - signal_attenuated: true if > 45 seconds without report
 * - delay_warning: true if stationary >= 180 seconds (3 minutes)
 */
export function evaluateTelemetryStatus(
  lastReportSecondsAgo: number,
  stationarySeconds: number
): {
  signalAttenuated: boolean;
  lastReportMinutes: number;
  delayWarning: boolean;
} {
  const signalAttenuated = lastReportSecondsAgo > 45;
  const lastReportMinutes = Math.max(1, Math.round(lastReportSecondsAgo / 60));
  const delayWarning = stationarySeconds >= 180;
  return { signalAttenuated, lastReportMinutes, delayWarning };
}

/**
 * Evaluates dispatcher headway frequency rule:
 * Warns when elapsed time since last dispatch is strictly under 5 minutes (300s).
 */
export function evaluateHeadway(
  secondsSinceLastDispatch: number,
  minHeadwaySeconds = 300
): {
  headwayWarning: boolean;
  recommendedWaitSeconds: number;
  formattedElapsed: string;
  formattedWait: string;
} {
  const safeSeconds = Math.max(0, Math.floor(secondsSinceLastDispatch));
  const headwayWarning = safeSeconds < minHeadwaySeconds;
  const recommendedWaitSeconds = headwayWarning ? minHeadwaySeconds - safeSeconds : 0;

  return {
    headwayWarning,
    recommendedWaitSeconds,
    formattedElapsed: formatDurationMinSec(safeSeconds),
    formattedWait: formatDurationMinSec(recommendedWaitSeconds),
  };
}

export function formatDurationMinSec(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

/**
 * Calculates ETA in minutes from a bus to a target stop using Haversine distance
 * and effective corridor speed (with road delay penalty if bus is delayed).
 */
export function calculateStopEtaMinutes(
  bus: Pick<LiveBus, 'lat' | 'lng' | 'speed_kmh' | 'delay_warning'>,
  stop: Pick<CorridorStop, 'lat' | 'lng'>
): number {
  const distanceKm = haversineDistanceMeters({ lat: bus.lat, lng: bus.lng }, stop) / 1000;
  const effectiveSpeedKmh = Math.max(14, bus.speed_kmh > 5 ? bus.speed_kmh : 26);
  const baseMinutes = (distanceKm / effectiveSpeedKmh) * 60;
  const penalty = bus.delay_warning ? 4 : 0;
  return Math.max(1, Math.round(baseMinutes + penalty));
}

/**
 * Formats Colombian Pesos (COP) cleanly with thousands separator.
 */
export function formatCOP(amount: number): string {
  const rounded = Math.round(amount);
  return `$${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} COP`;
}

/**
 * Generates the standard 4-column intermunicipal bus floorplan (Ventana A, Pasillo B, Pasillo C, Ventana D).
 */
export function buildBusSeatMatrix(
  totalSeats: number,
  occupiedSeatNumbers: number[]
): BusSeat[] {
  const occupiedSet = new Set(occupiedSeatNumbers);
  const positions: Array<{ pos: SeatPosition; colLetter: string; label: string }> = [
    { pos: 'ventana_a', colLetter: 'A', label: 'Ventana A' },
    { pos: 'pasillo_b', colLetter: 'B', label: 'Pasillo B' },
    { pos: 'pasillo_c', colLetter: 'C', label: 'Pasillo C' },
    { pos: 'ventana_d', colLetter: 'D', label: 'Ventana D' },
  ];

  const seats: BusSeat[] = [];
  for (let i = 1; i <= totalSeats; i++) {
    const row = Math.ceil(i / 4);
    const colIndex = (i - 1) % 4;
    const meta = positions[colIndex];
    seats.push({
      seat_number: i,
      code: `${meta.colLetter}${row}`,
      row,
      position: meta.pos,
      position_label: meta.label,
      status: occupiedSet.has(i) ? 'ocupada' : 'disponible',
    });
  }
  return seats;
}

/**
 * Appends a GPS point to the offline store-and-forward queue capped at maxItems (100 per FRNF-002).
 */
export function enqueueOfflineTelemetry(
  queue: TelemetryPoint[],
  point: TelemetryPoint,
  maxItems = 100
): TelemetryPoint[] {
  const next = [...queue, point];
  if (next.length <= maxItems) {
    return next;
  }
  return next.slice(next.length - maxItems);
}

/**
 * Generates a deterministic structured QR payload for a purchased ticket.
 */
export function createTicketQrPayload(params: {
  ticketCode: string;
  dispatchId: string;
  seatNumber: number;
  plate: string;
  passengerDocument: string;
}): string {
  return JSON.stringify({
    v: 2,
    code: params.ticketCode,
    dispatch: params.dispatchId,
    seat: params.seatNumber,
    plate: params.plate,
    doc: params.passengerDocument,
  });
}

/**
 * Interpolates a coordinate along a polyline at normalized progress t in [0, 1]
 * and calculates compass heading in degrees.
 */
export function interpolateAlongPolyline(
  polyline: LatLng[],
  progress: number
): { lat: number; lng: number; heading: number } {
  if (polyline.length === 0) {
    return { lat: 4.765, lng: -74.235, heading: 120 };
  }
  if (polyline.length === 1) {
    return { lat: polyline[0].lat, lng: polyline[0].lng, heading: 120 };
  }

  const clamped = Math.max(0, Math.min(1, progress));
  const scaled = clamped * (polyline.length - 1);
  const idx = Math.min(polyline.length - 2, Math.floor(scaled));
  const localT = scaled - idx;

  const p1 = polyline[idx];
  const p2 = polyline[idx + 1];

  const lat = p1.lat + (p2.lat - p1.lat) * localT;
  const lng = p1.lng + (p2.lng - p1.lng) * localT;

  const dLng = toRadians(p2.lng - p1.lng);
  const y = Math.sin(dLng) * Math.cos(toRadians(p2.lat));
  const x =
    Math.cos(toRadians(p1.lat)) * Math.sin(toRadians(p2.lat)) -
    Math.sin(toRadians(p1.lat)) * Math.cos(toRadians(p2.lat)) * Math.cos(dLng);
  const heading = (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;

  return { lat, lng, heading };
}

export function headingToCardinal(heading: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round(((heading % 360) / 45)) % 8;
  return dirs[idx];
}
