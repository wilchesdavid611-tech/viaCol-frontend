import type {
  BusSeat,
  DigitalTicket,
  LiveBus,
  PaymentMethod,
  PaymentMethodCode,
  SeatMapResponse,
  SeatStatus,
  StopEtaBus,
  UserRole,
  Vehicle,
} from '../types/viacol';

/**
 * Normalizes FastAPI / Supabase seat status strings (Spanish or English)
 * to ViaCol's canonical 3-state seat status.
 */
export function normalizeSeatStatus(raw: unknown): SeatStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'bloqueado' || s === 'bloqueada' || s === 'locked' || s === 'reservado_temporal') {
    return 'bloqueado';
  }
  if (
    s === 'ocupado' ||
    s === 'ocupada' ||
    s === 'occupied' ||
    s === 'vendido' ||
    s === 'vendida' ||
    s === 'sold' ||
    s === 'reservado'
  ) {
    return 'ocupada';
  }
  return 'disponible';
}

/**
 * Formats remaining countdown seconds as MM:SS (e.g. 299 -> "04:59").
 */
export function formatCountdownMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export interface SeatMapBusFallback {
  plate?: string;
  internal_number?: string;
  company?: string;
  line_name?: string;
  departure_time?: string;
  arrival_time?: string;
  fare_cop?: number;
  total_seats?: number;
}

function parseSeatNumberList(val: unknown): Set<number> {
  const out = new Set<number>();
  if (!Array.isArray(val)) return out;
  for (const item of val) {
    if (typeof item === 'number' && Number.isFinite(item) && item > 0) {
      out.add(Math.floor(item));
    } else if (typeof item === 'string' && /^\d+$/.test(item.trim())) {
      out.add(Number(item.trim()));
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const num = Number(rec.seat_number ?? rec.numero ?? rec.numero_silla ?? rec.silla);
      if (Number.isFinite(num) && num > 0) out.add(Math.floor(num));
    }
  }
  return out;
}

function resolveSeatItemStatus(rec: Record<string, unknown>): SeatStatus {
  if (rec.status !== undefined && rec.status !== null && String(rec.status).trim() !== '') {
    return normalizeSeatStatus(rec.status);
  }
  if (rec.estado !== undefined && rec.estado !== null && String(rec.estado).trim() !== '') {
    return normalizeSeatStatus(rec.estado);
  }
  if (typeof rec.locked === 'boolean' && rec.locked) return 'bloqueado';
  if (typeof rec.bloqueado === 'boolean' && rec.bloqueado) return 'bloqueado';
  if (typeof rec.occupied === 'boolean') return rec.occupied ? 'ocupada' : 'disponible';
  if (typeof rec.is_occupied === 'boolean') return rec.is_occupied ? 'ocupada' : 'disponible';
  if (typeof rec.ocupado === 'boolean') return rec.ocupado ? 'ocupada' : 'disponible';
  if (typeof rec.ocupada === 'boolean') return rec.ocupada ? 'ocupada' : 'disponible';
  if (typeof rec.sold === 'boolean') return rec.sold ? 'ocupada' : 'disponible';
  if (typeof rec.available === 'boolean') return rec.available ? 'disponible' : 'ocupada';
  if (typeof rec.disponible === 'boolean') return rec.disponible ? 'disponible' : 'ocupada';
  if (typeof rec.libre === 'boolean') return rec.libre ? 'disponible' : 'ocupada';
  return 'disponible';
}

/**
 * Normalizes a FastAPI GET /tiquetes/bus/{dispatch_id}/asientos payload into SeatMapResponse.
 * Supports:
 * - Direct seat array: [{ seat_number: 1, occupied: false }, ...]
 * - Object with seats/asientos array: { seats: [...] } / { asientos: [...] }
 * - Object with occupied seat lists: { total_seats: 40, occupied_seats: [...] } / { asientos_ocupados: [...] }
 */
export function normalizeSeatMapResponse(
  rawInput: unknown,
  fallbackDispatchId: string,
  busFallback?: SeatMapBusFallback
): SeatMapResponse {
  const isDirectArray = Array.isArray(rawInput);
  const raw: Record<string, unknown> =
    !isDirectArray && rawInput && typeof rawInput === 'object'
      ? (rawInput as Record<string, unknown>)
      : {};

  const rawSeats = isDirectArray
    ? rawInput
    : Array.isArray(raw.seats)
      ? raw.seats
      : Array.isArray(raw.asientos)
        ? raw.asientos
        : Array.isArray(raw.sillas)
          ? raw.sillas
          : [];

  const fareCop =
    Number(raw.fare_cop ?? raw.price_cop ?? raw.tarifa_cop ?? busFallback?.fare_cop ?? 8500) ||
    8500;

  const positions: Array<{ pos: BusSeat['position']; letter: string; label: string }> = [
    { pos: 'ventana_a', letter: 'A', label: 'Ventana A' },
    { pos: 'pasillo_b', letter: 'B', label: 'Pasillo B' },
    { pos: 'pasillo_c', letter: 'C', label: 'Pasillo C' },
    { pos: 'ventana_d', letter: 'D', label: 'Ventana D' },
  ];

  const occupiedSet = new Set<number>([
    ...parseSeatNumberList(raw.occupied_seats),
    ...parseSeatNumberList(raw.asientos_ocupados),
    ...parseSeatNumberList(raw.sillas_ocupadas),
    ...parseSeatNumberList(raw.ocupados),
    ...parseSeatNumberList(raw.ocupadas),
  ]);

  const lockedSet = new Set<number>([
    ...parseSeatNumberList(raw.locked_seats),
    ...parseSeatNumberList(raw.asientos_bloqueados),
    ...parseSeatNumberList(raw.sillas_bloqueadas),
  ]);

  let seats: BusSeat[];
  if (rawSeats.length > 0) {
    seats = rawSeats.map((item, idx) => {
      const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const seatNumber = Number(rec.seat_number ?? rec.numero ?? rec.numero_silla ?? rec.silla ?? idx + 1);
      const safeNum = Number.isFinite(seatNumber) && seatNumber > 0 ? Math.floor(seatNumber) : idx + 1;
      const row = Number(rec.row ?? Math.ceil(safeNum / 4));
      const col = positions[(Math.max(1, safeNum) - 1) % 4];
      const itemStatus = occupiedSet.has(safeNum)
        ? 'ocupada'
        : lockedSet.has(safeNum)
          ? 'bloqueado'
          : resolveSeatItemStatus(rec);
      return {
        seat_number: safeNum,
        code: String(rec.code ?? `${col.letter}${row}`),
        row,
        position: (rec.position as BusSeat['position']) ?? col.pos,
        position_label: String(rec.position_label ?? col.label),
        status: itemStatus,
        price_cop: Number(rec.price_cop ?? rec.fare_cop ?? fareCop) || fareCop,
        locked_until: typeof rec.locked_until === 'string' ? rec.locked_until : undefined,
      };
    });
  } else {
    const inferredTotal =
      Number(
        raw.total_seats ??
          raw.total_sillas ??
          raw.capacidad ??
          raw.capacity ??
          busFallback?.total_seats ??
          40
      ) || 40;
    const safeTotal = Math.max(1, Math.min(80, Math.floor(inferredTotal)));
    seats = Array.from({ length: safeTotal }, (_, idx) => {
      const seatNumber = idx + 1;
      const row = Math.ceil(seatNumber / 4);
      const col = positions[idx % 4];
      const status: SeatStatus = occupiedSet.has(seatNumber)
        ? 'ocupada'
        : lockedSet.has(seatNumber)
          ? 'bloqueado'
          : 'disponible';
      return {
        seat_number: seatNumber,
        code: `${col.letter}${row}`,
        row,
        position: col.pos,
        position_label: col.label,
        status,
        price_cop: fareCop,
      };
    });
  }

  const freeCount = seats.filter((s) => s.status === 'disponible').length;
  const totalSeats =
    Number(
      raw.total_seats ??
        raw.total_sillas ??
        raw.capacidad ??
        raw.capacity ??
        (seats.length > 0 ? seats.length : busFallback?.total_seats) ??
        40
    ) ||
    seats.length ||
    40;
  const isFullFlag = Boolean(raw.is_full ?? raw.cupo_lleno) || (seats.length > 0 && freeCount === 0);

  const nestedVeh = (
    raw.vehicle && typeof raw.vehicle === 'object'
      ? raw.vehicle
      : raw.vehiculo && typeof raw.vehiculo === 'object'
        ? raw.vehiculo
        : null
  ) as Record<string, unknown> | null;

  const resolvedPlate = String(
    raw.vehicle_plate ??
      raw.vehiculo_placa ??
      raw.plate ??
      raw.placa ??
      nestedVeh?.plate ??
      nestedVeh?.placa ??
      busFallback?.plate ??
      ''
  )
    .trim()
    .toUpperCase();

  const resolvedCompany = String(
    raw.company ??
      raw.empresa ??
      nestedVeh?.company ??
      nestedVeh?.empresa ??
      busFallback?.company ??
      'ViaCol'
  ).trim();

  return {
    dispatch_id: String(raw.id ?? raw.dispatch_id ?? raw.despacho_id ?? fallbackDispatchId),
    plate: resolvedPlate || 'SIN-PLACA',
    internal_number: String(
      raw.internal_number ??
        raw.numero_interno ??
        nestedVeh?.internal_number ??
        busFallback?.internal_number ??
        ''
    ).trim(),
    company: resolvedCompany || 'ViaCol',
    line_name: String(raw.line_name ?? raw.linea ?? busFallback?.line_name ?? 'Servicio Directo'),
    origin: String(raw.origin ?? raw.origen ?? 'Term. Facatativá'),
    destination: String(raw.destination ?? raw.destino ?? 'Bogotá Calle 13 (Portal)'),
    departure_time: String(
      raw.departure_time ?? raw.hora_salida ?? busFallback?.departure_time ?? '--:--'
    ),
    arrival_time: String(
      raw.arrival_time ?? raw.hora_llegada ?? busFallback?.arrival_time ?? '--:--'
    ),
    fare_cop: fareCop,
    total_seats: totalSeats,
    available_seats: isFullFlag ? 0 : freeCount,
    is_full: isFullFlag,
    seats,
  };
}

/**
 * Synchronizes bus availability badges ("CUPO LLENO" vs "Disponible")
 * with the authoritative seat map from GET /tiquetes/bus/{dispatch_id}/asientos.
 * Prevents contradictory UI states (e.g. CUPO LLENO with >0 available seats).
 */
export function reconcileStopEtaBusWithSeats(
  bus: StopEtaBus,
  seatMap?: Pick<SeatMapResponse, 'available_seats' | 'total_seats' | 'is_full' | 'fare_cop'>
): StopEtaBus {
  if (!seatMap) {
    const derivedFull = bus.is_full || bus.available_seats <= 0;
    return {
      ...bus,
      is_full: derivedFull,
      available_seats: derivedFull ? 0 : bus.available_seats,
      status_label: derivedFull ? 'Cupo lleno' : bus.status_label,
    };
  }

  const isFull = seatMap.is_full || seatMap.available_seats <= 0;
  return {
    ...bus,
    is_full: isFull,
    available_seats: isFull ? 0 : seatMap.available_seats,
    total_seats: seatMap.total_seats || bus.total_seats,
    fare_cop: seatMap.fare_cop || bus.fare_cop,
    status_label: isFull
      ? 'Cupo lleno'
      : bus.eta_minutes <= 5
        ? 'Aproximándose'
        : 'En tránsito',
  };
}

export function reconcileLiveBusWithSeats(
  bus: LiveBus,
  seatMap?: Pick<SeatMapResponse, 'available_seats' | 'total_seats' | 'is_full' | 'fare_cop'>
): LiveBus {
  if (!seatMap) {
    const derivedFull = bus.is_full || bus.available_seats <= 0;
    return {
      ...bus,
      is_full: derivedFull,
      available_seats: derivedFull ? 0 : bus.available_seats,
    };
  }
  const isFull = seatMap.is_full || seatMap.available_seats <= 0;
  return {
    ...bus,
    is_full: isFull,
    available_seats: isFull ? 0 : seatMap.available_seats,
    total_seats: seatMap.total_seats || bus.total_seats,
    fare_cop: seatMap.fare_cop || bus.fare_cop,
    status_label: isFull ? 'Cupo lleno' : bus.status_label === 'Cupo lleno' ? 'En tránsito' : bus.status_label,
  };
}

/**
 * Extracts a ViaCol ticket_code from either raw text ("VC-894201")
 * or a JSON QR payload ('{"v":2,"code":"VC-894201",...}').
 */
export function extractTicketCodeFromQr(rawScan: string): string {
  const trimmed = rawScan.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const code = parsed.ticket_code ?? parsed.code ?? parsed.codigo;
      if (typeof code === 'string' && code.trim()) {
        return code.trim().toUpperCase();
      }
    } catch {
      // fall through to raw extraction
    }
  }
  const match = trimmed.match(/VC-[A-Z0-9-]+/i);
  return (match ? match[0] : trimmed).toUpperCase();
}

/**
 * RBAC check: Only conductor, despachador, or admin can resolve active road alerts.
 */
export function canResolveRoadAlert(role?: UserRole | null): boolean {
  return role === 'conductor' || role === 'despachador' || role === 'admin';
}

/**
 * Normalizes payment methods returned by GET /tiquetes/metodos-pago
 * whether FastAPI returns rich objects or simple code/name entries.
 */
export function normalizePaymentMethods(raw: unknown): PaymentMethod[] {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>)?.metodos)
      ? ((raw as Record<string, unknown>).metodos as unknown[])
      : Array.isArray((raw as Record<string, unknown>)?.methods)
        ? ((raw as Record<string, unknown>).methods as unknown[])
        : [];

  const defaultsByCode: Record<string, PaymentMethod> = {
    nequi: {
      code: 'nequi',
      name: 'Nequi',
      subtitle: 'Débito inmediato desde tu cuenta Nequi',
      badge: 'Inmediata',
      requires_phone: true,
      requires_card: false,
      input_label: 'Número celular Nequi',
      input_placeholder: '312 458 9021',
    },
    daviplata: {
      code: 'daviplata',
      name: 'DaviPlata',
      subtitle: 'Pago móvil sin recargos adicionales',
      requires_phone: true,
      requires_card: false,
      input_label: 'Número celular DaviPlata',
      input_placeholder: '310 555 8890',
    },
    pse: {
      code: 'pse',
      name: 'PSE',
      subtitle: 'Débito bancario ACH Colombia',
      requires_phone: true,
      requires_card: false,
      input_label: 'Correo o celular registrado en PSE',
      input_placeholder: 'correo@dominio.com',
    },
    tarjeta_credito: {
      code: 'tarjeta_credito',
      name: 'Tarjeta Crédito / Débito',
      subtitle: 'Visa, Mastercard o Diners Club',
      requires_phone: false,
      requires_card: true,
      input_label: 'Últimos 4 dígitos o número de tarjeta',
      input_placeholder: '4532 •••• •••• 8841',
    },
    efectivo_taquilla: {
      code: 'efectivo_taquilla',
      name: 'Efectivo en Taquilla',
      subtitle: 'Reserva temporal — paga al auxiliar en bahía',
      requires_phone: true,
      requires_card: false,
      input_label: 'Celular de confirmación',
      input_placeholder: '312 458 9021',
    },
  };

  return list
    .map((entry): PaymentMethod | null => {
      if (typeof entry === 'string') {
        const key = entry.trim().toLowerCase();
        if (defaultsByCode[key]) return defaultsByCode[key];
        return {
          code: key as PaymentMethodCode,
          name: entry,
          subtitle: 'Medio de pago habilitado',
          requires_phone: true,
          requires_card: false,
          input_label: `Cuenta o celular ${entry}`,
          input_placeholder: '300 000 0000',
        };
      }
      if (!entry || typeof entry !== 'object') return null;
      const rec = entry as Record<string, unknown>;
      const rawCode = String(rec.code ?? rec.codigo ?? rec.id ?? 'nequi').toLowerCase();
      const base = defaultsByCode[rawCode];
      return {
        code: (base?.code ?? rawCode) as PaymentMethodCode,
        name: String(rec.name ?? rec.nombre ?? base?.name ?? rawCode),
        subtitle: String(rec.subtitle ?? rec.descripcion ?? base?.subtitle ?? 'Pago digital seguro'),
        badge: typeof rec.badge === 'string' ? rec.badge : base?.badge,
        requires_phone: Boolean(rec.requires_phone ?? base?.requires_phone ?? true),
        requires_card: Boolean(rec.requires_card ?? base?.requires_card ?? false),
        input_label: String(rec.input_label ?? base?.input_label ?? 'Número de cuenta o celular'),
        input_placeholder: String(rec.input_placeholder ?? base?.input_placeholder ?? '300 000 0000'),
      };
    })
    .filter((m): m is PaymentMethod => m !== null);
}

/**
 * Normalizes a DigitalTicket from FastAPI (Spanish or English field names).
 */
export function normalizeDigitalTicket(raw: Record<string, unknown>): DigitalTicket {
  const code = String(raw.ticket_code ?? raw.codigo ?? raw.codigo_tiquete ?? `VC-${Date.now()}`);
  const rawStatus = String(raw.status ?? raw.estado ?? 'activo').toLowerCase();
  const status: DigitalTicket['status'] =
    rawStatus === 'cancelado' || rawStatus === 'cancelled' || rawStatus === 'anulado'
      ? 'cancelado'
      : rawStatus === 'usado' || rawStatus === 'abordado' || rawStatus === 'used'
        ? 'usado'
        : 'activo';

  const seatNumber = Number(raw.seat_number ?? raw.silla ?? raw.numero_silla ?? 1);
  const plate = String(raw.vehicle_plate ?? raw.plate ?? raw.placa ?? '').trim().toUpperCase() || 'SIN-PLACA';
  const dispatchId = String(raw.dispatch_id ?? raw.despacho_id ?? '');
  const passengerDoc = String(raw.passenger_document ?? raw.cedula ?? raw.documento ?? '');
  const rescheduledCount = Number(raw.rescheduled_count ?? raw.reprogramaciones ?? raw.cambios_bus ?? 0) || 0;
  const rescheduled = Boolean(
    raw.rescheduled ??
      raw.reprogramado ??
      raw.ya_reprogramado ??
      raw.fue_reprogramado ??
      rescheduledCount > 0
  );
  const routeId =
    typeof raw.route_id === 'string'
      ? raw.route_id
      : typeof raw.ruta_id === 'string'
        ? raw.ruta_id
        : undefined;
  const corridorName =
    typeof raw.corridor_name === 'string'
      ? raw.corridor_name
      : typeof raw.corredor === 'string'
        ? raw.corredor
        : typeof raw.ruta_nombre === 'string'
          ? raw.ruta_nombre
          : undefined;
  const departureTime =
    typeof raw.departure_time === 'string'
      ? raw.departure_time
      : typeof raw.hora_salida === 'string'
        ? raw.hora_salida
        : undefined;

  return {
    id: String(raw.id ?? code),
    ticket_code: code,
    dispatch_id: dispatchId,
    route_id: routeId,
    corridor_name: corridorName,
    departure_time: departureTime,
    status,
    issued_at: String(raw.issued_at ?? raw.created_at ?? new Date().toISOString()),
    travel_date_label: String(
      raw.travel_date_label ??
        raw.fecha_viaje ??
        (departureTime ? `Hoy · ${departureTime} COT` : 'Hoy · Corredor Calle 13')
    ),
    origin: String(raw.origin ?? raw.origen ?? 'Facatativá'),
    origin_terminal: String(raw.origin_terminal ?? raw.paradero_origen ?? raw.origin ?? 'Terminal'),
    destination: String(raw.destination ?? raw.destino ?? 'Bogotá'),
    destination_terminal: String(
      raw.destination_terminal ?? raw.paradero_destino ?? raw.destination ?? 'Portal Calle 13'
    ),
    duration_label: String(raw.duration_label ?? '1h 15m'),
    seat_number: seatNumber,
    seat_position_label: String(raw.seat_position_label ?? 'Asiento'),
    plate,
    internal_number: String(raw.internal_number ?? raw.numero_interno ?? '#104'),
    company: String(raw.company ?? raw.empresa ?? 'ViaCol Express'),
    passenger_name: String(raw.passenger_name ?? raw.nombre_pasajero ?? 'Pasajero'),
    passenger_document: passengerDoc,
    fare_cop: Number(raw.fare_cop ?? raw.price_cop ?? raw.valor_cop ?? 8500) || 8500,
    payment_method: String(raw.payment_method ?? raw.metodo_pago ?? 'nequi') as PaymentMethodCode,
    payment_method_label: String(raw.payment_method_label ?? raw.metodo_pago ?? 'Nequi'),
    payment_reference: String(raw.payment_reference ?? raw.referencia_pago ?? code),
    qr_payload: String(
      raw.qr_payload ??
        JSON.stringify({
          v: 2,
          code,
          dispatch: dispatchId,
          seat: seatNumber,
          plate,
        })
    ),
    rescheduled,
    rescheduled_count: rescheduled ? Math.max(1, rescheduledCount) : 0,
    rescheduled_from_plate:
      typeof raw.rescheduled_from_plate === 'string'
        ? raw.rescheduled_from_plate
        : typeof raw.placa_anterior === 'string'
          ? raw.placa_anterior
          : undefined,
    rescheduled_from_seat:
      raw.rescheduled_from_seat !== undefined
        ? Number(raw.rescheduled_from_seat)
        : raw.silla_anterior !== undefined
          ? Number(raw.silla_anterior)
          : undefined,
    rescheduled_from_time:
      typeof raw.rescheduled_from_time === 'string'
        ? raw.rescheduled_from_time
        : typeof raw.hora_anterior === 'string'
          ? raw.hora_anterior
          : undefined,
    rescheduled_at:
      typeof raw.rescheduled_at === 'string'
        ? raw.rescheduled_at
        : typeof raw.reprogramado_en === 'string'
          ? raw.reprogramado_en
          : undefined,
  };
}

/**
 * Normalizes a Vehicle object from GET /admin/vehiculos (Spanish or English fields).
 */
export function normalizeVehicle(raw: Record<string, unknown>): Vehicle {
  const rawStatus = String(raw.status ?? raw.estado ?? 'disponible').toLowerCase();
  const status: Vehicle['status'] =
    rawStatus === 'en_ruta' || rawStatus === 'activo_en_ruta'
      ? 'en_ruta'
      : rawStatus === 'mantenimiento' || rawStatus === 'taller' || rawStatus === 'inactivo'
        ? 'mantenimiento'
        : 'disponible';

  const plate = String(raw.plate ?? raw.placa ?? '').toUpperCase();
  return {
    id: String(raw.id ?? plate),
    plate,
    internal_number: String(raw.internal_number ?? raw.numero_interno ?? '#000'),
    capacity: Number(raw.capacity ?? raw.capacidad ?? 40) || 40,
    company: String(raw.company ?? raw.empresa ?? 'Expreso Sabana'),
    line_name: String(raw.line_name ?? raw.linea ?? 'Servicio Estándar'),
    fare_cop: Number(raw.fare_cop ?? raw.price_cop ?? raw.tarifa_cop ?? 8500) || 8500,
    status,
    assigned_driver:
      typeof raw.assigned_driver === 'string'
        ? raw.assigned_driver
        : typeof raw.conductor_asignado === 'string'
          ? raw.conductor_asignado
          : undefined,
  };
}
