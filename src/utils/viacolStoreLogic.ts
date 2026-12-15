import type {
  AdminMetricsResponse,
  BusSeat,
  BusStopDwellEvent,
  CorridorStop,
  DigitalTicket,
  DispatchRecord,
  DriverDigitalWaybill,
  LiveBus,
  PassengerBoardingEvent,
  PaymentMethodCode,
  PendingYardBus,
  SeatMapResponse,
  SeatPosition,
  ShiftScheduleConfig,
  VehiclePreopChecklist,
} from '../types/viacol';
import type { CorridorMapBusItem } from './operationalFixes';
import { filterActiveNonFinishedDispatches } from './rescheduleLogic';
import {
  addMinutesToHHMM,
  getRouteById,
  MASTER_ROUTES_CATALOG,
  ROUTE_ID_CALLE_13,
  ROUTE_ID_CALLE_80,
  ROUTE_ID_VARIANTE,
} from './routeGeometry';

export interface SharedDispatchBus {
  id: string;
  dispatch_id: string;
  dispatch_code: string;
  route_id: string;
  route_name: string;
  route_color?: string;
  is_alternate_route?: boolean;
  alternate_route_label?: string;
  plate: string;
  vehicle_plate: string;
  internal_number: string;
  company: string;
  line_name: string;
  service_type: string;
  driver_name: string;
  status: 'activo' | 'en_ruta' | 'programado';
  status_label: string;
  departure_time: string;
  scheduled_departure_time?: string;
  actual_departure_time?: string;
  estimated_arrival_time?: string;
  actual_arrival_time?: string;
  total_seats: number;
  occupied_seats: number[];
  fare_cop: number;
  lat: number;
  lng: number;
  speed_kmh: number;
  heading: number;
  eta_minutes: number;
  stationary_seconds?: number;
  is_deviated?: boolean;
  deviation_meters?: number;
  created_at: string;
  stop_events?: BusStopDwellEvent[];
  driver_planilla?: DriverDigitalWaybill;
  preop_checklist?: VehiclePreopChecklist;
}

export const CORRIDOR_ROUTE_ID = ROUTE_ID_CALLE_13;
export const CORRIDOR_ROUTE_NAME = 'Facatativá – Madrid – Mosquera – Portal Calle 13';

export const PREOP_CHECKLIST_ITEMS: Array<{
  key: keyof Pick<
    VehiclePreopChecklist,
    | 'frenos'
    | 'luces'
    | 'llantas'
    | 'niveles'
    | 'aseo'
    | 'soat_vigente'
    | 'tecnomecanica_vigente'
  >;
  label: string;
  detail: string;
}> = [
  { key: 'frenos', label: 'Frenos', detail: 'Presión de aire, pastillas y freno auxiliar' },
  { key: 'luces', label: 'Luces', detail: 'Altas, bajas, direccionales, stop y reversa' },
  { key: 'llantas', label: 'Llantas', detail: 'Labrado reglamentario y presión calibrada' },
  { key: 'niveles', label: 'Niveles', detail: 'Aceite motor, refrigerante y líquido de frenos' },
  { key: 'aseo', label: 'Aseo', detail: 'Cabina higienizada, pasillo y silletería limpia' },
  { key: 'soat_vigente', label: 'SOAT vigente', detail: 'Póliza obligatoria activa y verificada' },
  {
    key: 'tecnomecanica_vigente',
    label: 'Revisión Técnico-Mecánica',
    detail: 'Certificado CDA vigente para servicio intermunicipal',
  },
];

export function createEmptyPreopChecklist(): VehiclePreopChecklist {
  return {
    frenos: false,
    luces: false,
    llantas: false,
    niveles: false,
    aseo: false,
    soat_vigente: false,
    tecnomecanica_vigente: false,
  };
}

export function createApprovedPreopChecklist(
  inspectorName = 'Despacho Terminal Facatativá',
  approvedAt = new Date().toISOString()
): VehiclePreopChecklist {
  return {
    frenos: true,
    luces: true,
    llantas: true,
    niveles: true,
    aseo: true,
    soat_vigente: true,
    tecnomecanica_vigente: true,
    approved_at: approvedAt,
    inspector_name: inspectorName,
  };
}

export function validatePreopChecklist(checklist: VehiclePreopChecklist | undefined | null): {
  approved: boolean;
  completedCount: number;
  totalCount: number;
  missingLabels: string[];
} {
  const missingLabels: string[] = [];
  let completedCount = 0;
  for (const item of PREOP_CHECKLIST_ITEMS) {
    if (checklist && Boolean(checklist[item.key])) {
      completedCount += 1;
    } else {
      missingLabels.push(item.label);
    }
  }
  return {
    approved: missingLabels.length === 0,
    completedCount,
    totalCount: PREOP_CHECKLIST_ITEMS.length,
    missingLabels,
  };
}

/**
 * 3 pre-initialized active fleet units operating independently across the
 * 3 Sabana Occidente -> Bogotá corridors (Calle 13, Expreso Calle 80 vía Funza, Variante Sabana).
 */
export const DEFAULT_SHARED_DISPATCHES: SharedDispatchBus[] = [
  {
    id: 'dsp-wnf-482',
    dispatch_id: 'dsp-wnf-482',
    dispatch_code: 'DSP-WNF482',
    route_id: ROUTE_ID_CALLE_13,
    route_name: 'Facatativá – Madrid – Mosquera – Portal Calle 13',
    route_color: '#1D4ED8',
    is_alternate_route: false,
    plate: 'WNF-482',
    vehicle_plate: 'WNF-482',
    internal_number: '#482',
    company: 'Flota Sabana S.A.',
    line_name: 'RUTA 01 · Troncal Calle 13',
    service_type: 'Con Paradas',
    driver_name: 'Carlos Méndez',
    status: 'activo',
    status_label: 'En tránsito',
    departure_time: '07:45',
    scheduled_departure_time: '07:45',
    actual_departure_time: '07:46',
    estimated_arrival_time: '08:57',
    total_seats: 40,
    occupied_seats: [1, 2, 5, 6, 10, 14],
    fare_cop: 8500,
    lat: 4.6962,
    lng: -74.2055,
    speed_kmh: 46,
    heading: 122,
    eta_minutes: 6,
    created_at: '2026-01-01T07:45:00.000Z',
    stop_events: [
      {
        id: 'ev-wnf-1',
        stop_id: 'STOP-FACA-01',
        stop_name: 'Facatativá Terminal',
        municipality: 'Facatativá',
        arrival_time: '07:45',
        dwell_minutes: 3,
        lat: 4.8136,
        lng: -74.3545,
        passengers_boarded: 4,
        passengers_alighted: 0,
        note: 'Salida autorizada en bahía 2',
      },
      {
        id: 'ev-wnf-2',
        stop_id: 'STOP-CART-01',
        stop_name: 'Cartagenita',
        municipality: 'Facatativá',
        arrival_time: '07:55',
        dwell_minutes: 2,
        lat: 4.7892,
        lng: -74.3248,
        passengers_boarded: 2,
        passengers_alighted: 0,
        note: 'Abordaje escolar / laboral',
      },
      {
        id: 'ev-wnf-3',
        stop_id: 'STOP-MADR-01',
        stop_name: 'Madrid Parque',
        municipality: 'Madrid',
        arrival_time: '08:09',
        dwell_minutes: 4,
        lat: 4.7324,
        lng: -74.2642,
        passengers_boarded: 1,
        passengers_alighted: 1,
        note: 'Detención en parador central',
      },
    ],
    driver_planilla: {
      planilla_number: 'PL-2026-0482',
      driver_name: 'Carlos Méndez',
      driver_document: 'CC 1.072.640.819',
      driver_license: 'Lic. C2 · Vigente 2028',
      driver_phone: '312 458 9021',
      plate: 'WNF-482',
      route_id: ROUTE_ID_CALLE_13,
      route_name: 'Facatativá – Madrid – Mosquera – Portal Calle 13',
      dispatch_time: '07:45',
      validation_status: 'Validada',
      preop_approved: true,
    },
    preop_checklist: createApprovedPreopChecklist('Despachador Facatativá', '2026-01-01T07:40:00.000Z'),
  },
  {
    id: 'dsp-dac-509',
    dispatch_id: 'dsp-dac-509',
    dispatch_code: 'DSP-DAC509',
    route_id: ROUTE_ID_CALLE_80,
    route_name: 'Facatativá – Madrid – Funza – Siberia – Portal 80',
    route_color: '#059669',
    is_alternate_route: false,
    plate: 'DAC509',
    vehicle_plate: 'DAC509',
    internal_number: '#509',
    company: 'Expreso Cundinamarca',
    line_name: 'RUTA 02 · Expreso Calle 80',
    service_type: 'Directo',
    driver_name: 'Luis Petro',
    status: 'en_ruta',
    status_label: 'En ruta',
    departure_time: '07:53',
    scheduled_departure_time: '07:53',
    actual_departure_time: '07:54',
    estimated_arrival_time: '09:01',
    total_seats: 40,
    occupied_seats: [3, 4, 8, 12],
    fare_cop: 9000,
    lat: 4.7544,
    lng: -74.1795,
    speed_kmh: 52,
    heading: 64,
    eta_minutes: 9,
    created_at: '2026-01-01T07:53:00.000Z',
    stop_events: [
      {
        id: 'ev-dac-1',
        stop_id: 'STOP-FACA-80',
        stop_name: 'Facatativá Terminal',
        municipality: 'Facatativá',
        arrival_time: '07:53',
        dwell_minutes: 2,
        lat: 4.8136,
        lng: -74.3545,
        passengers_boarded: 3,
        passengers_alighted: 0,
        note: 'Salida directa hacia Calle 80',
      },
      {
        id: 'ev-dac-2',
        stop_id: 'STOP-MOSQ-80',
        stop_name: 'Mosquera Glorieta',
        municipality: 'Mosquera',
        arrival_time: '08:23',
        dwell_minutes: 3,
        lat: 4.7059,
        lng: -74.2302,
        passengers_boarded: 1,
        passengers_alighted: 0,
        note: 'Giro norte hacia corredor Funza',
      },
      {
        id: 'ev-dac-3',
        stop_id: 'STOP-FUNZ-80',
        stop_name: 'Funza Parque Principal',
        municipality: 'Funza',
        arrival_time: '08:31',
        dwell_minutes: 2,
        lat: 4.7176,
        lng: -74.2116,
        passengers_boarded: 1,
        passengers_alighted: 1,
        note: 'Parada regulada rumbo a Siberia',
      },
    ],
    driver_planilla: {
      planilla_number: 'PL-2026-0509',
      driver_name: 'Luis Petro',
      driver_document: 'CC 80.415.293',
      driver_license: 'Lic. C3 · Vigente 2029',
      driver_phone: '310 555 8890',
      plate: 'DAC509',
      route_id: ROUTE_ID_CALLE_80,
      route_name: 'Facatativá – Madrid – Funza – Siberia – Portal 80',
      dispatch_time: '07:53',
      validation_status: 'Validada',
      preop_approved: true,
    },
    preop_checklist: createApprovedPreopChecklist('Despachador Facatativá', '2026-01-01T07:49:00.000Z'),
  },
  {
    id: 'dsp-skl-904',
    dispatch_id: 'dsp-skl-904',
    dispatch_code: 'DSP-SKL904',
    route_id: ROUTE_ID_VARIANTE,
    route_name: 'Facatativá – El Corzo – Madrid Sur – Funza – Portal Calle 13',
    route_color: '#7C3AED',
    is_alternate_route: true,
    alternate_route_label: 'Alternancia activa por Variante Madrid Sur y Funza (evita congestión C13)',
    plate: 'SKL-904',
    vehicle_plate: 'SKL-904',
    internal_number: '#904',
    company: 'Cootransfaca Ltda.',
    line_name: 'RUTA 03 · Variante Sabana',
    service_type: 'Variante',
    driver_name: 'Eduardo Forero',
    status: 'activo',
    status_label: 'En tránsito (Variante)',
    departure_time: '08:01',
    scheduled_departure_time: '08:01',
    actual_departure_time: '08:02',
    estimated_arrival_time: '09:19',
    total_seats: 40,
    occupied_seats: [1, 4, 7, 9, 15, 18, 22],
    fare_cop: 8500,
    lat: 4.7690,
    lng: -74.3032,
    speed_kmh: 41,
    heading: 126,
    eta_minutes: 11,
    created_at: '2026-01-01T08:01:00.000Z',
    stop_events: [
      {
        id: 'ev-skl-1',
        stop_id: 'STOP-FACA-VAR',
        stop_name: 'Facatativá Terminal',
        municipality: 'Facatativá',
        arrival_time: '08:01',
        dwell_minutes: 3,
        lat: 4.8136,
        lng: -74.3545,
        passengers_boarded: 5,
        passengers_alighted: 0,
        note: 'Desvío operacional autorizado por variante',
      },
      {
        id: 'ev-skl-2',
        stop_id: 'STOP-CORZ-VAR',
        stop_name: 'El Corzo (Variante)',
        municipality: 'Facatativá',
        arrival_time: '08:16',
        dwell_minutes: 3,
        lat: 4.7690,
        lng: -74.3032,
        passengers_boarded: 2,
        passengers_alighted: 0,
        note: 'Detención en parador variante El Corzo',
      },
    ],
    driver_planilla: {
      planilla_number: 'PL-2026-0904',
      driver_name: 'Eduardo Forero',
      driver_document: 'CC 79.884.112',
      driver_license: 'Lic. C2 · Vigente 2027',
      driver_phone: '315 742 3310',
      plate: 'SKL-904',
      route_id: ROUTE_ID_VARIANTE,
      route_name: 'Facatativá – El Corzo – Madrid Sur – Funza – Portal Calle 13',
      dispatch_time: '08:01',
      validation_status: 'Validada',
      preop_approved: true,
    },
    preop_checklist: createApprovedPreopChecklist('Despachador Facatativá', '2026-01-01T07:58:00.000Z'),
  },
];

export const DEFAULT_PENDING_YARD_BUSES: PendingYardBus[] = [
  {
    id: 'yard-uzz-012',
    vehicle_id: 'veh-082',
    plate: 'UZZ-012',
    internal_number: '#082',
    company: 'Flota Sabana S.A.',
    capacity: 40,
    fare_cop: 8500,
    default_route_id: ROUTE_ID_CALLE_13,
    suggested_driver_name: 'Jairo Beltrán',
    suggested_driver_document: 'CC 1.073.112.445',
    suggested_driver_license: 'Lic. C3 · Vigente 2029',
    suggested_driver_phone: '311 890 4421',
    suggested_departure_time: '08:09',
    queue_position: 1,
    yard_bay: 'Bahía 03 · Patio Norte',
  },
  {
    id: 'yard-tlk-514',
    vehicle_id: 'veh-064',
    plate: 'TLK-514',
    internal_number: '#064',
    company: 'Expreso Cundinamarca',
    capacity: 40,
    fare_cop: 9000,
    default_route_id: ROUTE_ID_CALLE_80,
    suggested_driver_name: 'Héctor Gómez',
    suggested_driver_document: 'CC 80.512.774',
    suggested_driver_license: 'Lic. C2 · Vigente 2028',
    suggested_driver_phone: '314 221 7760',
    suggested_departure_time: '08:17',
    queue_position: 2,
    yard_bay: 'Bahía 05 · Patio Central',
  },
  {
    id: 'yard-skz-889',
    vehicle_id: 'veh-110',
    plate: 'SKZ-889',
    internal_number: '#110',
    company: 'Cootransfaca Ltda.',
    capacity: 38,
    fare_cop: 8500,
    default_route_id: ROUTE_ID_VARIANTE,
    suggested_driver_name: 'Ricardo Niño',
    suggested_driver_document: 'CC 1.070.955.318',
    suggested_driver_license: 'Lic. C2 · Vigente 2027',
    suggested_driver_phone: '320 644 1982',
    suggested_departure_time: '08:25',
    queue_position: 3,
    yard_bay: 'Bahía 07 · Patio Sur',
  },
];

export const DEFAULT_SHIFT_CONFIG: ShiftScheduleConfig = {
  shift_start: '05:00',
  shift_end: '22:00',
  interval_minutes: 8,
  corridor_mode: 'intercalado',
};

export const DEFAULT_BOARDING_LOGS: PassengerBoardingEvent[] = [
  {
    id: 'log-init-01',
    event_type: 'subida',
    dispatch_id: 'dsp-wnf-482',
    plate: 'WNF-482',
    company: 'Flota Sabana S.A.',
    route_name: 'Facatativá – Madrid – Mosquera – Portal Calle 13',
    seat_number: 5,
    seat_numbers: [5, 6],
    stop_name: 'Facatativá Terminal',
    municipality: 'Facatativá',
    timestamp: '2026-01-01T07:44:00.000Z',
    time_label: '07:44',
    passenger_name: 'Laura Camacho',
    ticket_code: 'VC-SAB482',
    validation_method: 'Escaneo QR',
  },
  {
    id: 'log-init-02',
    event_type: 'subida',
    dispatch_id: 'dsp-dac-509',
    plate: 'DAC509',
    company: 'Expreso Cundinamarca',
    route_name: 'Facatativá – Madrid – Funza – Siberia – Portal 80',
    seat_number: 8,
    seat_numbers: [8],
    stop_name: 'Mosquera Glorieta',
    municipality: 'Mosquera',
    timestamp: '2026-01-01T08:22:00.000Z',
    time_label: '08:22',
    passenger_name: 'Andrés Morales',
    ticket_code: 'VC-C80509',
    validation_method: 'Escaneo QR',
  },
  {
    id: 'log-init-03',
    event_type: 'bajada',
    dispatch_id: 'dsp-wnf-482',
    plate: 'WNF-482',
    company: 'Flota Sabana S.A.',
    route_name: 'Facatativá – Madrid – Mosquera – Portal Calle 13',
    seat_number: 11,
    seat_numbers: [11],
    stop_name: 'Madrid Parque',
    municipality: 'Madrid',
    timestamp: '2026-01-01T08:11:00.000Z',
    time_label: '08:11',
    passenger_name: 'Camilo Herrera',
    ticket_code: 'VC-MAD011',
    validation_method: 'Descenso en Parada',
  },
];

export function cloneDefaultSharedDispatches(): SharedDispatchBus[] {
  return DEFAULT_SHARED_DISPATCHES.map((b) => ({
    ...b,
    occupied_seats: [...b.occupied_seats],
    stop_events: b.stop_events ? b.stop_events.map((e) => ({ ...e })) : [],
    driver_planilla: b.driver_planilla ? { ...b.driver_planilla } : undefined,
    preop_checklist: b.preop_checklist ? { ...b.preop_checklist } : undefined,
  }));
}

export function cloneDefaultPendingYardBuses(): PendingYardBus[] {
  return DEFAULT_PENDING_YARD_BUSES.map((b) => ({ ...b }));
}

export function cloneDefaultBoardingLogs(): PassengerBoardingEvent[] {
  return DEFAULT_BOARDING_LOGS.map((l) => ({
    ...l,
    seat_numbers: l.seat_numbers ? [...l.seat_numbers] : undefined,
  }));
}

export function normalizePlateKey(plate: string | undefined | null): string {
  return String(plate ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function sanitizeOccupiedSeats(seats: unknown, totalSeats = 40): number[] {
  if (!Array.isArray(seats)) return [];
  const unique = new Set<number>();
  for (const s of seats) {
    const n = Number(s);
    if (Number.isInteger(n) && n >= 1 && n <= totalSeats) {
      unique.add(n);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function formatCurrentTimeHHMM(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatSeatCode(seatNumber: number): {
  code: string;
  row: number;
  position: SeatPosition;
  position_label: 'Ventana' | 'Pasillo';
} {
  const row = Math.floor((seatNumber - 1) / 4) + 1;
  const colIdx = (seatNumber - 1) % 4;
  const cols = ['A', 'B', 'C', 'D'] as const;
  const positions: SeatPosition[] = ['ventana_a', 'pasillo_b', 'pasillo_c', 'ventana_d'];
  const isWindow = colIdx === 0 || colIdx === 3;
  return {
    code: `${cols[colIdx]}${row}`,
    row,
    position: positions[colIdx],
    position_label: isWindow ? 'Ventana' : 'Pasillo',
  };
}

export function getTicketSeatsList(
  ticket: Pick<DigitalTicket, 'seat_number' | 'seat_numbers'>
): number[] {
  if (Array.isArray(ticket.seat_numbers) && ticket.seat_numbers.length > 0) {
    return sanitizeOccupiedSeats(ticket.seat_numbers, 60);
  }
  const n = Number(ticket.seat_number);
  return Number.isInteger(n) && n >= 1 ? [n] : [];
}

export function formatTicketSeatsSummary(
  ticket: Pick<DigitalTicket, 'seat_number' | 'seat_numbers'>
): string {
  const list = getTicketSeatsList(ticket);
  if (list.length <= 1) {
    return `Silla #${list[0] ?? ticket.seat_number}`;
  }
  return `Sillas: ${list.join(', ')}`;
}

/**
 * Always builds a complete 40-seat interactive map from a SharedDispatchBus.
 */
export function buildSeatMapFromSharedBus(bus: SharedDispatchBus): SeatMapResponse {
  const totalSeats = Math.max(12, bus.total_seats || 40);
  const occupiedSet = new Set(sanitizeOccupiedSeats(bus.occupied_seats, totalSeats));
  const route = getRouteById(bus.route_id, MASTER_ROUTES_CATALOG);

  const seats: BusSeat[] = Array.from({ length: totalSeats }, (_, idx) => {
    const seatNumber = idx + 1;
    const { code, row, position, position_label } = formatSeatCode(seatNumber);
    return {
      seat_number: seatNumber,
      code,
      row,
      position,
      position_label,
      status: occupiedSet.has(seatNumber) ? 'ocupada' : 'disponible',
    };
  });

  const availableSeats = seats.filter((s) => s.status === 'disponible').length;

  return {
    dispatch_id: bus.dispatch_id,
    plate: bus.plate,
    internal_number: bus.internal_number,
    company: bus.company,
    line_name: bus.line_name || bus.route_name || route.name,
    origin: route.stops[0]?.name || 'Facatativá Terminal',
    destination: route.stops[route.stops.length - 1]?.name || route.destination,
    departure_time: bus.departure_time,
    arrival_time:
      bus.estimated_arrival_time ||
      addMinutesToHHMM(bus.departure_time, route.estimated_duration_min || 70),
    fare_cop: bus.fare_cop || route.base_fare_cop || 8500,
    total_seats: totalSeats,
    available_seats: availableSeats,
    is_full: availableSeats <= 0,
    seats,
  };
}

export function sharedBusToCorridorItem(bus: SharedDispatchBus): CorridorMapBusItem {
  const totalSeats = Math.max(12, bus.total_seats || 40);
  const occupiedCount = sanitizeOccupiedSeats(bus.occupied_seats, totalSeats).length;
  const availableSeats = Math.max(0, totalSeats - occupiedCount);
  return {
    dispatch_id: bus.dispatch_id,
    route_id: bus.route_id || CORRIDOR_ROUTE_ID,
    plate: bus.plate,
    internal_number: bus.internal_number,
    company: bus.company,
    line_name: bus.line_name || bus.route_name || CORRIDOR_ROUTE_NAME,
    service_type: bus.service_type || 'Servicio Directo',
    departure_time: bus.departure_time,
    status_code: bus.status,
    status_label: bus.status_label,
    eta_minutes: bus.eta_minutes,
    distance_km: null,
    available_seats: availableSeats,
    total_seats: totalSeats,
    fare_cop: bus.fare_cop || 8500,
    is_full: availableSeats <= 0,
    delay_warning: Boolean(bus.is_alternate_route),
    signal_attenuated: false,
    last_report_seconds_ago: 12,
  };
}

export function sharedBusToLiveBus(
  bus: SharedDispatchBus,
  stops: CorridorStop[] = []
): LiveBus {
  const totalSeats = Math.max(12, bus.total_seats || 40);
  const occupiedCount = sanitizeOccupiedSeats(bus.occupied_seats, totalSeats).length;
  const availableSeats = Math.max(0, totalSeats - occupiedCount);
  const route = getRouteById(bus.route_id, MASTER_ROUTES_CATALOG);
  const routeStops = route.stops.length > 0 ? route.stops : stops;
  const nextStop = routeStops[2] || routeStops[0];

  return {
    dispatch_id: bus.dispatch_id,
    route_id: bus.route_id || CORRIDOR_ROUTE_ID,
    vehicle_id: `veh-${normalizePlateKey(bus.plate) || bus.id}`,
    plate: bus.plate,
    internal_number: bus.internal_number,
    company: bus.company,
    service_type: bus.service_type || 'Servicio Directo',
    line_name: bus.line_name || bus.route_name || route.name,
    driver_name: bus.driver_name,
    lat: bus.lat,
    lng: bus.lng,
    heading: bus.heading || 120,
    speed_kmh: bus.speed_kmh,
    total_seats: totalSeats,
    available_seats: availableSeats,
    fare_cop: bus.fare_cop || 8500,
    is_full: availableSeats <= 0,
    is_deviated: typeof bus.is_deviated === 'boolean' ? bus.is_deviated : false,
    deviation_meters:
      typeof bus.deviation_meters === 'number'
        ? bus.deviation_meters
        : bus.is_deviated
          ? 420
          : 0,
    signal_attenuated: false,
    last_report_seconds_ago: 10,
    delay_warning: Boolean(bus.stationary_seconds && bus.stationary_seconds >= 300),
    stationary_seconds: typeof bus.stationary_seconds === 'number' ? bus.stationary_seconds : 0,
    status_label: bus.status_label,
    departure_time: bus.scheduled_departure_time || bus.departure_time,
    actual_departure_time: bus.actual_departure_time || bus.departure_time,
    estimated_arrival_time:
      bus.estimated_arrival_time ||
      addMinutesToHHMM(bus.departure_time, route.estimated_duration_min || 70),
    actual_arrival_time: bus.actual_arrival_time,
    route_color: bus.route_color || route.route_color || '#1D4ED8',
    is_alternate_route: Boolean(bus.is_alternate_route),
    alternate_route_label: bus.alternate_route_label,
    stop_events: bus.stop_events || [],
    next_stop_id: nextStop?.id || 'STOP-MADR-01',
    next_stop_name: nextStop?.name || 'Madrid Parque',
    route_progress: bus.status === 'en_ruta' ? 0.55 : bus.status === 'activo' ? 0.35 : 0.05,
  };
}

export function sharedBusToDispatchRecord(bus: SharedDispatchBus): DispatchRecord {
  const totalSeats = Math.max(12, bus.total_seats || 40);
  const occupiedCount = sanitizeOccupiedSeats(bus.occupied_seats, totalSeats).length;
  const availableSeats = Math.max(0, totalSeats - occupiedCount);
  return {
    id: bus.dispatch_id,
    dispatch_id: bus.dispatch_id,
    dispatch_code: bus.dispatch_code,
    route_id: bus.route_id,
    vehicle_id: `veh-${normalizePlateKey(bus.plate) || bus.id}`,
    plate: bus.plate,
    vehicle_plate: bus.plate,
    internal_number: bus.internal_number,
    company: bus.company,
    line_name: bus.line_name || bus.route_name,
    driver_id: `drv-${bus.id}`,
    driver_name: bus.driver_name,
    modality: bus.status === 'programado' ? 'programada' : 'inmediata',
    departure_time: bus.departure_time,
    created_at: bus.created_at,
    status: bus.status,
    location_status: bus.status_label,
    minutes_since_last: 6,
    seconds_since_last: 360,
    headway_warning: false,
    total_seats: totalSeats,
    available_seats: availableSeats,
    fare_cop: bus.fare_cop,
    lat: bus.lat,
    lng: bus.lng,
    speed_kmh: bus.speed_kmh,
  };
}

function mapStatusLabel(status: string | undefined): {
  code: 'activo' | 'en_ruta' | 'programado';
  label: string;
} {
  const s = String(status ?? '').trim().toLowerCase();
  if (s === 'en_ruta' || s === 'en ruta') return { code: 'en_ruta', label: 'En ruta' };
  if (s === 'programado' || s === 'en_terminal' || s === 'en terminal') {
    return { code: 'programado', label: 'En terminal' };
  }
  return { code: 'activo', label: 'En tránsito' };
}

/**
 * Merges remote FastAPI dispatches into local shared dispatches WITHOUT deleting
 * local buses when the backend returns `[]` or fails. Preserves locally occupied seats.
 */
export function mergeRemoteDispatchesIntoStore(
  localDispatches: SharedDispatchBus[],
  remoteDispatches: DispatchRecord[]
): SharedDispatchBus[] {
  const base =
    localDispatches.length > 0
      ? localDispatches.map((b) => ({ ...b, occupied_seats: [...b.occupied_seats] }))
      : cloneDefaultSharedDispatches();

  const activeRemote = filterActiveNonFinishedDispatches(remoteDispatches || []);
  if (activeRemote.length === 0) {
    return base;
  }

  const result = [...base];

  for (const remote of activeRemote) {
    const remoteId = String(remote.id ?? remote.dispatch_id ?? '').trim();
    const remotePlate = String(remote.vehicle_plate ?? remote.plate ?? '').trim().toUpperCase();
    const remotePlateKey = normalizePlateKey(remotePlate);
    if (!remoteId && !remotePlate) continue;

    const existingIdx = result.findIndex(
      (b) =>
        (remoteId && (b.dispatch_id === remoteId || b.id === remoteId)) ||
        (remotePlateKey && normalizePlateKey(b.plate) === remotePlateKey)
    );

    const statusInfo = mapStatusLabel(remote.status);
    const totalSeats = Math.max(12, Number(remote.total_seats) || 40);

    if (existingIdx >= 0) {
      const existing = result[existingIdx];
      result[existingIdx] = {
        ...existing,
        id: remoteId || existing.id,
        dispatch_id: remoteId || existing.dispatch_id,
        dispatch_code: remote.dispatch_code || existing.dispatch_code,
        plate: remotePlate || existing.plate,
        vehicle_plate: remotePlate || existing.vehicle_plate,
        company: remote.company && remote.company !== 'ViaCol' ? remote.company : existing.company,
        driver_name:
          remote.driver_name && remote.driver_name !== 'Conductor en turno'
            ? remote.driver_name
            : existing.driver_name,
        departure_time:
          remote.departure_time && remote.departure_time !== '--:--'
            ? remote.departure_time
            : existing.departure_time,
        fare_cop: remote.fare_cop || existing.fare_cop,
        total_seats: totalSeats,
        lat: Number.isFinite(remote.lat) ? Number(remote.lat) : existing.lat,
        lng: Number.isFinite(remote.lng) ? Number(remote.lng) : existing.lng,
        speed_kmh: Number.isFinite(remote.speed_kmh) ? Number(remote.speed_kmh) : existing.speed_kmh,
        occupied_seats: sanitizeOccupiedSeats(existing.occupied_seats, totalSeats),
      };
    } else {
      const id = remoteId || `dsp-${remotePlateKey.toLowerCase()}-${Date.now()}`;
      const plate = remotePlate || `BUS-${id.slice(-3).toUpperCase()}`;
      const route = getRouteById(remote.route_id, MASTER_ROUTES_CATALOG);
      const depTime =
        remote.departure_time && remote.departure_time !== '--:--'
          ? remote.departure_time
          : formatCurrentTimeHHMM();
      const reportedAvail =
        typeof remote.available_seats === 'number' && Number.isFinite(remote.available_seats)
          ? Math.max(0, Math.min(totalSeats, remote.available_seats))
          : totalSeats;
      const derivedOccupiedCount = Math.max(0, totalSeats - reportedAvail);
      const initialOccupied =
        derivedOccupiedCount > 0 && derivedOccupiedCount < totalSeats
          ? Array.from({ length: derivedOccupiedCount }, (_, i) => i + 1)
          : [];

      result.unshift({
        id,
        dispatch_id: id,
        dispatch_code: remote.dispatch_code || `DSP-${plate.replace(/[^A-Z0-9]/g, '').slice(0, 6)}`,
        route_id: route.id,
        route_name: remote.line_name || route.name,
        route_color: route.route_color || '#1D4ED8',
        is_alternate_route: route.id === ROUTE_ID_VARIANTE,
        alternate_route_label: route.alternate_corridor_note,
        plate,
        vehicle_plate: plate,
        internal_number: remote.internal_number || `#${plate.replace(/[^0-9]/g, '').slice(-3) || '101'}`,
        company: remote.company || route.fleet_company || 'Flota Sabana S.A.',
        line_name: remote.line_name || route.code,
        service_type: route.service_pattern || 'Servicio Directo',
        driver_name: remote.driver_name || 'Conductor ViaCol',
        status: statusInfo.code,
        status_label: statusInfo.label,
        departure_time: depTime,
        scheduled_departure_time: depTime,
        actual_departure_time: depTime,
        estimated_arrival_time: addMinutesToHHMM(depTime, route.estimated_duration_min || 70),
        total_seats: totalSeats,
        occupied_seats: initialOccupied,
        fare_cop: remote.fare_cop || route.base_fare_cop || 8500,
        lat: Number.isFinite(remote.lat) ? Number(remote.lat) : 4.761,
        lng: Number.isFinite(remote.lng) ? Number(remote.lng) : -74.294,
        speed_kmh: Number.isFinite(remote.speed_kmh) ? Number(remote.speed_kmh) : 42,
        heading: 120,
        eta_minutes: 8,
        created_at: remote.created_at || new Date().toISOString(),
        stop_events: [],
        driver_planilla: {
          planilla_number: `PL-2026-${plate.replace(/[^0-9]/g, '').slice(-4) || '1001'}`,
          driver_name: remote.driver_name || 'Conductor ViaCol',
          driver_document: 'CC 1.072.510.220',
          driver_license: 'Lic. C2 · Vigente',
          driver_phone: '312 400 1122',
          plate,
          route_id: route.id,
          route_name: remote.line_name || route.name,
          dispatch_time: depTime,
          validation_status: 'Validada',
          preop_approved: true,
        },
        preop_checklist: createApprovedPreopChecklist(),
      });
    }
  }

  return result;
}

export interface DispatchNewBusInput {
  id?: string;
  dispatch_code?: string;
  route_id?: string;
  route_name?: string;
  plate: string;
  internal_number?: string;
  company: string;
  driver_name: string;
  driver_document?: string;
  driver_license?: string;
  driver_phone?: string;
  modality?: 'inmediata' | 'programada';
  departure_time?: string;
  total_seats?: number;
  fare_cop?: number;
  is_alternate_route?: boolean;
  alternate_route_label?: string;
  preop_checklist?: VehiclePreopChecklist;
}

/**
 * Creates a newly dispatched bus with all seats free, complete digital waybill (planilla),
 * pre-operational approval record, and departure/arrival telemetry, then prepends it to `despachosActivos`.
 */
export function prependDispatchedBus(
  currentDispatches: SharedDispatchBus[],
  input: DispatchNewBusInput,
  now: Date = new Date()
): { nextDispatches: SharedDispatchBus[]; created: SharedDispatchBus } {
  const cleanPlate = String(input.plate || 'BUS-999').trim().toUpperCase();
  const plateKey = normalizePlateKey(cleanPlate);
  const nowId = input.id || `dsp-${plateKey.toLowerCase()}-${now.getTime()}`;
  const depTime = input.departure_time?.trim() || formatCurrentTimeHHMM(now);
  const isScheduled = input.modality === 'programada';
  const route = getRouteById(input.route_id, MASTER_ROUTES_CATALOG);
  const routeName = input.route_name?.trim() || route.name;
  const startStop = route.stops[0];
  const isAlternate =
    typeof input.is_alternate_route === 'boolean'
      ? input.is_alternate_route
      : route.id === ROUTE_ID_VARIANTE;

  const preopCheck = input.preop_checklist
    ? { ...input.preop_checklist, approved_at: input.preop_checklist.approved_at || now.toISOString() }
    : createApprovedPreopChecklist('Despachador Terminal', now.toISOString());

  const preopStatus = validatePreopChecklist(preopCheck);
  const planillaDigits = cleanPlate.replace(/[^0-9]/g, '').slice(-3) || String(now.getTime()).slice(-3);

  const created: SharedDispatchBus = {
    id: nowId,
    dispatch_id: nowId,
    dispatch_code: input.dispatch_code || `DSP-${plateKey.slice(0, 6) || 'NEW'}`,
    route_id: route.id,
    route_name: routeName,
    route_color: route.route_color || '#1D4ED8',
    is_alternate_route: isAlternate,
    alternate_route_label:
      input.alternate_route_label ||
      (isAlternate ? route.alternate_corridor_note || 'Alternancia operacional autorizada' : undefined),
    plate: cleanPlate,
    vehicle_plate: cleanPlate,
    internal_number:
      input.internal_number || `#${cleanPlate.replace(/[^0-9]/g, '').slice(-3) || '201'}`,
    company: input.company?.trim() || route.fleet_company || 'Flota Sabana S.A.',
    line_name: route.code,
    service_type: isScheduled ? 'Salida Programada' : route.service_pattern || 'Servicio Directo',
    driver_name: input.driver_name?.trim() || 'Conductor en turno',
    status: isScheduled ? 'programado' : 'activo',
    status_label: isScheduled ? 'En terminal' : isAlternate ? 'En tránsito (Alterna)' : 'En tránsito',
    departure_time: depTime,
    scheduled_departure_time: depTime,
    actual_departure_time: isScheduled ? undefined : formatCurrentTimeHHMM(now),
    estimated_arrival_time: addMinutesToHHMM(depTime, route.estimated_duration_min || 70),
    total_seats: Math.max(12, input.total_seats || 40),
    occupied_seats: [],
    fare_cop: input.fare_cop || route.base_fare_cop || 8500,
    lat: startStop?.lat ?? 4.8136,
    lng: startStop?.lng ?? -74.3545,
    speed_kmh: isScheduled ? 0 : 38,
    heading: 120,
    eta_minutes: isScheduled ? 12 : 5,
    created_at: now.toISOString(),
    stop_events: [
      {
        id: `ev-${nowId}-origin`,
        stop_id: startStop?.id || 'STOP-FACA-01',
        stop_name: startStop?.name || 'Facatativá Terminal',
        municipality: startStop?.municipality || 'Facatativá',
        arrival_time: depTime,
        dwell_minutes: 2,
        lat: startStop?.lat ?? 4.8136,
        lng: startStop?.lng ?? -74.3545,
        passengers_boarded: 0,
        passengers_alighted: 0,
        note: 'Despacho autorizado con revisión preoperacional aprobada',
      },
    ],
    driver_planilla: {
      planilla_number: `PL-2026-0${planillaDigits}`,
      driver_name: input.driver_name?.trim() || 'Conductor en turno',
      driver_document: input.driver_document?.trim() || 'CC 1.072.810.440',
      driver_license: input.driver_license?.trim() || 'Lic. C2 · Vigente 2028',
      driver_phone: input.driver_phone?.trim() || '311 450 8820',
      plate: cleanPlate,
      route_id: route.id,
      route_name: routeName,
      dispatch_time: depTime,
      validation_status: preopStatus.approved ? 'Validada' : 'Pendiente',
      preop_approved: preopStatus.approved,
    },
    preop_checklist: preopCheck,
  };

  const filtered = currentDispatches.filter(
    (b) => b.dispatch_id !== created.dispatch_id && normalizePlateKey(b.plate) !== plateKey
  );

  return {
    nextDispatches: [created, ...filtered],
    created,
  };
}

export function markSeatsOccupiedInDispatches(
  dispatches: SharedDispatchBus[],
  dispatchIdOrPlate: string,
  seatNumbers: number[]
): SharedDispatchBus[] {
  const target = String(dispatchIdOrPlate || '').trim();
  const targetPlateKey = normalizePlateKey(target);
  const validSeats = sanitizeOccupiedSeats(seatNumbers, 60);
  if (!target || validSeats.length === 0) return dispatches;

  return dispatches.map((bus) => {
    const matches =
      bus.dispatch_id === target ||
      bus.id === target ||
      (targetPlateKey.length >= 4 && normalizePlateKey(bus.plate) === targetPlateKey);
    if (!matches) return bus;
    const total = Math.max(12, bus.total_seats || 40);
    const nextOccupied = sanitizeOccupiedSeats([...bus.occupied_seats, ...validSeats], total);
    return {
      ...bus,
      occupied_seats: nextOccupied,
    };
  });
}

export function markSeatOccupiedInDispatches(
  dispatches: SharedDispatchBus[],
  dispatchIdOrPlate: string,
  seatNumber: number
): SharedDispatchBus[] {
  return markSeatsOccupiedInDispatches(dispatches, dispatchIdOrPlate, [seatNumber]);
}

export function releaseSeatsInDispatches(
  dispatches: SharedDispatchBus[],
  dispatchIdOrPlate: string,
  seatNumbers: number[]
): SharedDispatchBus[] {
  const target = String(dispatchIdOrPlate || '').trim();
  const targetPlateKey = normalizePlateKey(target);
  const releaseSet = new Set(sanitizeOccupiedSeats(seatNumbers, 60));
  if (!target || releaseSet.size === 0) return dispatches;

  return dispatches.map((bus) => {
    const matches =
      bus.dispatch_id === target ||
      bus.id === target ||
      (targetPlateKey.length >= 4 && normalizePlateKey(bus.plate) === targetPlateKey);
    if (!matches) return bus;
    return {
      ...bus,
      occupied_seats: bus.occupied_seats.filter((s) => !releaseSet.has(s)),
    };
  });
}

export function releaseSeatInDispatches(
  dispatches: SharedDispatchBus[],
  dispatchIdOrPlate: string,
  seatNumber: number
): SharedDispatchBus[] {
  return releaseSeatsInDispatches(dispatches, dispatchIdOrPlate, [seatNumber]);
}

export interface RegisterBoardingInput {
  dispatch_id: string;
  seat_number: number;
  seat_numbers?: number[];
  stop_name: string;
  municipality: string;
  passenger_name: string;
  ticket_code?: string;
  validation_method?: 'Escaneo QR' | 'Control Abordaje' | 'Descenso en Parada';
}

export function applyPassengerBoardingEvent(
  dispatches: SharedDispatchBus[],
  logs: PassengerBoardingEvent[],
  input: RegisterBoardingInput,
  now: Date = new Date()
): {
  nextDispatches: SharedDispatchBus[];
  nextLogs: PassengerBoardingEvent[];
  event: PassengerBoardingEvent;
} {
  const bus =
    dispatches.find((b) => b.dispatch_id === input.dispatch_id || b.id === input.dispatch_id) ||
    dispatches[0];
  const seats = sanitizeOccupiedSeats(
    input.seat_numbers && input.seat_numbers.length > 0 ? input.seat_numbers : [input.seat_number],
    bus?.total_seats || 40
  );
  const primarySeat = seats[0] ?? input.seat_number;

  const nextDispatches = markSeatsOccupiedInDispatches(
    dispatches,
    bus?.dispatch_id || input.dispatch_id,
    seats
  );

  const event: PassengerBoardingEvent = {
    id: `log-sub-${now.getTime()}-${primarySeat}`,
    event_type: 'subida',
    dispatch_id: bus?.dispatch_id || input.dispatch_id,
    plate: bus?.plate || 'WNF-482',
    company: bus?.company || 'Flota Sabana S.A.',
    route_name: bus?.route_name || CORRIDOR_ROUTE_NAME,
    seat_number: primarySeat,
    seat_numbers: seats,
    stop_name: input.stop_name || 'Facatativá Terminal',
    municipality: input.municipality || 'Facatativá',
    timestamp: now.toISOString(),
    time_label: formatCurrentTimeHHMM(now),
    passenger_name: input.passenger_name.trim() || 'Pasajero en paradero',
    ticket_code: input.ticket_code?.trim() || undefined,
    validation_method: input.validation_method || 'Escaneo QR',
  };

  return {
    nextDispatches,
    nextLogs: [event, ...logs],
    event,
  };
}

/**
 * Registers a passenger alighting (bajada) and IMMEDIATELY frees the seat(s)
 * in `despachosActivos` so intermediate passengers can book them right away.
 */
export function applyPassengerAlightingEvent(
  dispatches: SharedDispatchBus[],
  logs: PassengerBoardingEvent[],
  input: RegisterBoardingInput,
  now: Date = new Date()
): {
  nextDispatches: SharedDispatchBus[];
  nextLogs: PassengerBoardingEvent[];
  event: PassengerBoardingEvent;
} {
  const bus =
    dispatches.find((b) => b.dispatch_id === input.dispatch_id || b.id === input.dispatch_id) ||
    dispatches[0];
  const seats = sanitizeOccupiedSeats(
    input.seat_numbers && input.seat_numbers.length > 0 ? input.seat_numbers : [input.seat_number],
    bus?.total_seats || 40
  );
  const primarySeat = seats[0] ?? input.seat_number;

  // Immediate real-time seat release!
  const nextDispatches = releaseSeatsInDispatches(
    dispatches,
    bus?.dispatch_id || input.dispatch_id,
    seats
  );

  const event: PassengerBoardingEvent = {
    id: `log-baj-${now.getTime()}-${primarySeat}`,
    event_type: 'bajada',
    dispatch_id: bus?.dispatch_id || input.dispatch_id,
    plate: bus?.plate || 'WNF-482',
    company: bus?.company || 'Flota Sabana S.A.',
    route_name: bus?.route_name || CORRIDOR_ROUTE_NAME,
    seat_number: primarySeat,
    seat_numbers: seats,
    stop_name: input.stop_name || 'Madrid Parque',
    municipality: input.municipality || 'Madrid',
    timestamp: now.toISOString(),
    time_label: formatCurrentTimeHHMM(now),
    passenger_name: input.passenger_name.trim() || 'Pasajero descendido',
    ticket_code: input.ticket_code?.trim() || undefined,
    validation_method: input.validation_method || 'Descenso en Parada',
  };

  return {
    nextDispatches,
    nextLogs: [event, ...logs],
    event,
  };
}

export function generateUniqueTicketCode(existingCodes: string[] = []): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const existing = new Set(existingCodes.map((c) => c.toUpperCase()));
  for (let attempt = 0; attempt < 25; attempt++) {
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    const candidate = `VC-${suffix}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }
  return `VC-${String(Date.now()).slice(-6)}`;
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, string> = {
  nequi: 'Nequi',
  daviplata: 'DaviPlata',
  pse: 'PSE',
  tarjeta_credito: 'Tarjeta Crédito / Débito',
  efectivo_taquilla: 'Efectivo en Taquilla',
};

export interface IssueSharedTicketInput {
  dispatch_id: string;
  seat_number: number;
  seat_numbers?: number[];
  passenger_name: string;
  passenger_document: string;
  payment_method: PaymentMethodCode;
  payment_account?: string;
  origin_stop?: string;
  destination_stop?: string;
  fare_cop: number;
  serverTicket?: Partial<DigitalTicket> | null;
}

/**
 * Builds 1 consolidated digital ticket with a SINGLE QR code that backs
 * 1 or multiple seats (e.g. seats [4, 5, 6] -> 1 QR payload encoding SILLAS-4,5,6).
 */
export function buildSharedDigitalTicket(
  bus: SharedDispatchBus | undefined,
  input: IssueSharedTicketInput,
  existingTickets: DigitalTicket[],
  now: Date = new Date()
): DigitalTicket {
  const existingCodes = existingTickets.map((t) => t.ticket_code);
  const serverCode = input.serverTicket?.ticket_code?.trim();
  const ticketCode =
    serverCode && serverCode.startsWith('VC-')
      ? serverCode
      : generateUniqueTicketCode(existingCodes);

  const normalizedSeats = sanitizeOccupiedSeats(
    input.seat_numbers && input.seat_numbers.length > 0 ? input.seat_numbers : [input.seat_number],
    bus?.total_seats || 40
  );
  const seats = normalizedSeats.length > 0 ? normalizedSeats : [input.seat_number];
  const primarySeat = seats[0];

  const route = getRouteById(bus?.route_id, MASTER_ROUTES_CATALOG);
  const plate = bus?.plate || input.serverTicket?.plate || 'WNF-482';
  const company = bus?.company || input.serverTicket?.company || 'Flota Sabana S.A.';
  const internalNumber = bus?.internal_number || input.serverTicket?.internal_number || '#482';
  const originLabel = input.origin_stop?.trim() || route.stops[0]?.name || 'Facatativá Terminal';
  const destLabel =
    input.destination_stop?.trim() ||
    route.stops[route.stops.length - 1]?.name ||
    'Portal Calle 13';
  const { position_label } = formatSeatCode(primarySeat);
  const seatPositionSummary =
    seats.length > 1 ? `${seats.length} sillas (${seats.join(', ')})` : position_label;

  const dateLabel = now.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeLabel = bus?.departure_time || formatCurrentTimeHHMM(now);
  const seatsToken = seats.length > 1 ? `SILLAS-${seats.join(',')}` : `SILLA-${primarySeat}`;
  const qrPayload =
    input.serverTicket?.qr_payload ||
    `VIACOL|${ticketCode}|${plate}|${seatsToken}|${originLabel}->${destLabel}`;

  return {
    id: input.serverTicket?.id || `tkt-${ticketCode.toLowerCase()}-${now.getTime()}`,
    ticket_code: ticketCode,
    qr_payload: qrPayload,
    dispatch_id: bus?.dispatch_id || input.dispatch_id,
    route_id: bus?.route_id || route.id,
    corridor_name: bus?.route_name || route.name,
    plate,
    internal_number: internalNumber,
    company,
    origin: originLabel,
    origin_terminal: originLabel,
    destination: destLabel,
    destination_terminal: destLabel,
    departure_time: timeLabel,
    travel_date_label: `${dateLabel} · ${timeLabel}`,
    duration_label: `${route.estimated_duration_min || 65} min aprox.`,
    seat_number: primarySeat,
    seat_numbers: seats,
    seat_position_label: seatPositionSummary,
    passenger_name: input.passenger_name.trim(),
    passenger_document: input.passenger_document.trim(),
    fare_cop: Math.max(0, Number(input.fare_cop) || (bus?.fare_cop || 8500) * seats.length),
    payment_method: input.payment_method,
    payment_method_label: PAYMENT_METHOD_LABELS[input.payment_method] || input.payment_method,
    payment_reference:
      input.payment_account?.trim() ||
      (input.payment_method === 'efectivo_taquilla'
        ? 'TAQUILLA-FACA'
        : input.passenger_document.trim()),
    status: 'activo',
    issued_at: now.toISOString(),
  };
}

/**
 * Merges remote tickets into local tickets without ever wiping local tickets
 * if the backend returns `[]`.
 */
export function mergeRemoteTicketsIntoStore(
  localTickets: DigitalTicket[],
  remoteTickets: DigitalTicket[]
): DigitalTicket[] {
  const safeLocal = Array.isArray(localTickets) ? localTickets : [];
  const safeRemote = Array.isArray(remoteTickets) ? remoteTickets : [];
  if (safeRemote.length === 0) return safeLocal;

  const byKey = new Map<string, DigitalTicket>();
  for (const t of safeLocal) {
    const key = (t.ticket_code || t.id).toUpperCase();
    byKey.set(key, t);
  }
  for (const t of safeRemote) {
    const key = (t.ticket_code || t.id).toUpperCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, t);
    } else {
      const status =
        existing.status === 'cancelado' || t.status === 'cancelado'
          ? 'cancelado'
          : existing.status === 'usado' || t.status === 'usado'
            ? 'usado'
            : 'activo';
      byKey.set(key, {
        ...t,
        ...existing,
        status,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) =>
    String(b.issued_at || '').localeCompare(String(a.issued_at || ''))
  );
}

/**
 * Enriches Admin executive metrics with live store sales (`tiquetesEmitidos`)
 * and active dispatches (`despachosActivos`) so revenue & counts always reflect
 * every passenger & box-office sale in real time.
 */
export function computeEnhancedAdminMetrics(
  baseMetrics: AdminMetricsResponse | null,
  dispatches: SharedDispatchBus[],
  tickets: DigitalTicket[]
): AdminMetricsResponse {
  const activeOrUsedTickets = tickets.filter((t) => t.status !== 'cancelado');
  const storeRevenue = activeOrUsedTickets.reduce((sum, t) => sum + (Number(t.fare_cop) || 0), 0);
  const storeSoldCount = activeOrUsedTickets.reduce(
    (sum, t) => sum + Math.max(1, getTicketSeatsList(t).length),
    0
  );
  const storeBoardedCount = tickets.filter((t) => t.status === 'usado').length;
  const storeCancelledCount = tickets.filter((t) => t.status === 'cancelado').length;

  const storeByMethod: Record<string, number> = {};
  for (const t of activeOrUsedTickets) {
    const label = t.payment_method_label || t.payment_method || 'Otro';
    storeByMethod[label] = (storeByMethod[label] || 0) + (Number(t.fare_cop) || 0);
  }

  const totalSeats = dispatches.reduce((s, d) => s + Math.max(1, d.total_seats || 40), 0);
  const totalOccupied = dispatches.reduce(
    (s, d) => s + sanitizeOccupiedSeats(d.occupied_seats, d.total_seats || 40).length,
    0
  );
  const avgOccupancy = totalSeats > 0 ? Math.round((totalOccupied / totalSeats) * 100) : 0;

  if (!baseMetrics) {
    return {
      ingresos_totales_cop: storeRevenue,
      tiquetes_vendidos: storeSoldCount,
      tiquetes_abordados: storeBoardedCount,
      tiquetes_cancelados: storeCancelledCount,
      ingresos_por_metodo_pago: storeByMethod,
      flota_total: Math.max(dispatches.length, 3),
      flota_activa: dispatches.length,
      despachos_en_ruta: dispatches.length,
      despachos_finalizados: 0,
      ocupacion_promedio_pct: avgOccupancy,
      alertas_viales_activas: 0,
      calificacion_promedio_estrellas: 4.8,
      total_calificaciones: Math.max(12, storeSoldCount),
      updated_at: new Date().toISOString(),
    };
  }

  const mergedMethods: Record<string, number> = {
    ...(baseMetrics.ingresos_por_metodo_pago || {}),
  };
  for (const [method, amount] of Object.entries(storeByMethod)) {
    mergedMethods[method] = (mergedMethods[method] || 0) + amount;
  }

  return {
    ...baseMetrics,
    ingresos_totales_cop: (baseMetrics.ingresos_totales_cop || 0) + storeRevenue,
    tiquetes_vendidos: (baseMetrics.tiquetes_vendidos || 0) + storeSoldCount,
    tiquetes_abordados: (baseMetrics.tiquetes_abordados || 0) + storeBoardedCount,
    tiquetes_cancelados: (baseMetrics.tiquetes_cancelados || 0) + storeCancelledCount,
    ingresos_por_metodo_pago: mergedMethods,
    flota_total: Math.max(baseMetrics.flota_total || 0, dispatches.length),
    flota_activa: Math.max(baseMetrics.flota_activa || 0, dispatches.length),
    despachos_en_ruta: Math.max(baseMetrics.despachos_en_ruta || 0, dispatches.length),
    ocupacion_promedio_pct:
      baseMetrics.ocupacion_promedio_pct > 0 ? baseMetrics.ocupacion_promedio_pct : avgOccupancy,
  };
}
