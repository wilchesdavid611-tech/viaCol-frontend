import type {
  DigitalTicket,
  DispatchRecord,
  LiveBus,
  RescheduleTicketRequest,
} from '../types/viacol';

export const RESCHEDULE_QUICK_PROMPT_ES = 'Perdí mi bus / Cambiar hora';
export const RESCHEDULE_QUICK_PROMPT_EN = 'Missed my bus / Change time';

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Detects natural-language requests to reschedule a missed bus ticket.
 * Matches phrases such as "perdí mi bus", "no alcancé la flota",
 * "me dejó el bus de las 3", "cambiar horario", "reprogramar tiquete", etc.
 */
export function isReschedulePrompt(prompt: string): boolean {
  const n = normalizeText(prompt);
  if (!n) return false;

  const patterns: RegExp[] = [
    /\bperd[ií]\s+(mi|el)\s+(bus|flota|carro|ruta|servicio|pasaje|tiquete)\b/,
    /\bme\s+dejo\s+(el|la)\s+(bus|flota|ruta|carro)\b/,
    /\bno\s+alcance\s+(el|la|mi)?\s*(bus|flota|ruta|carro|hora|salida)\b/,
    /\b(cambiar|cambio)\s+(de\s+)?(hora|horario|bus|flota|turno|salida|pasaje|tiquete)\b/,
    /\breprogramar(\s+mi|\s+el|\s+un)?(\s+tiquete|\s+pasaje|\s+bus|\s+viaje|\s+hora)?\b/,
    /\bperdi\s+mi\s+bus\b/,
    /\bmissed\s+(my|the)\s+bus\b/,
    /\breschedule(\s+my)?(\s+ticket|\s+bus|\s+trip)?\b/,
    /\bchange\s+(bus|time|schedule|departure)\b/,
  ];

  return patterns.some((rx) => rx.test(n));
}

export interface RescheduleEligibilityResult {
  eligibleTickets: DigitalTicket[];
  alreadyRescheduledTickets: DigitalTicket[];
  boardedOrCancelledCount: number;
  hasAnyActiveUnboarded: boolean;
}

/**
 * Strictly enforces ViaCol rescheduling rules:
 * - FORBIDDEN: tickets with status 'usado' (abordado) or 'cancelado'
 * - FORBIDDEN: tickets already rescheduled once (rescheduled === true or rescheduled_count >= 1)
 */
export function evaluateTicketsForReschedule(
  tickets: DigitalTicket[]
): RescheduleEligibilityResult {
  const eligibleTickets: DigitalTicket[] = [];
  const alreadyRescheduledTickets: DigitalTicket[] = [];
  let boardedOrCancelledCount = 0;

  for (const ticket of tickets) {
    if (ticket.status !== 'activo') {
      boardedOrCancelledCount += 1;
      continue;
    }
    const alreadyChanged =
      Boolean(ticket.rescheduled) || (ticket.rescheduled_count ?? 0) >= 1;
    if (alreadyChanged) {
      alreadyRescheduledTickets.push(ticket);
      continue;
    }
    eligibleTickets.push(ticket);
  }

  return {
    eligibleTickets,
    alreadyRescheduledTickets,
    boardedOrCancelledCount,
    hasAnyActiveUnboarded:
      eligibleTickets.length > 0 || alreadyRescheduledTickets.length > 0,
  };
}

/**
 * Extracts a clean departure time label from a DigitalTicket for display in chat cards.
 */
export function extractTicketDepartureTime(ticket: DigitalTicket): string {
  if (ticket.departure_time && ticket.departure_time.trim()) {
    return ticket.departure_time.trim();
  }
  const timeMatch = ticket.travel_date_label.match(/\b\d{1,2}:\d{2}(?:\s*(?:AM|PM|COT))?\b/i);
  if (timeMatch) {
    return timeMatch[0].trim();
  }
  return ticket.travel_date_label || 'Salida programada';
}

/**
 * Normalizes GET /despachos/activos records (Spanish & English fields) and enriches
 * missing seat counts from live buses when available.
 */
export function normalizeActiveDispatches(
  raw: unknown,
  liveBuses: LiveBus[] = []
): DispatchRecord[] {
  const recRaw = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const list = Array.isArray(raw)
    ? raw
    : recRaw
      ? Array.isArray(recRaw.dispatches)
        ? (recRaw.dispatches as unknown[])
        : Array.isArray(recRaw.despachos)
          ? (recRaw.despachos as unknown[])
          : Array.isArray(recRaw.activos)
            ? (recRaw.activos as unknown[])
            : Array.isArray(recRaw.data)
              ? (recRaw.data as unknown[])
              : Array.isArray(recRaw.items)
                ? (recRaw.items as unknown[])
                : Array.isArray(recRaw.results)
                  ? (recRaw.results as unknown[])
                  : Array.isArray(recRaw.departures)
                    ? (recRaw.departures as unknown[])
                    : Array.isArray(recRaw.frecuencias)
                      ? (recRaw.frecuencias as unknown[])
                      : []
      : [];

  return list
    .map((item, idx): DispatchRecord | null => {
      const d = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawId = d.id ?? d.dispatch_id ?? d.despacho_id ?? d.uuid ?? d._id;
      const id = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';
      if (!id) return null;

      const nestedVeh = (
        d.vehicle && typeof d.vehicle === 'object'
          ? d.vehicle
          : d.vehiculo && typeof d.vehiculo === 'object'
            ? d.vehiculo
            : null
      ) as Record<string, unknown> | null;

      const plate = String(
        d.vehicle_plate ??
          d.plate ??
          d.placa ??
          nestedVeh?.plate ??
          nestedVeh?.placa ??
          ''
      )
        .trim()
        .toUpperCase();

      const matchingBus = liveBuses.find(
        (b) => b.dispatch_id === id || (plate && b.plate.toUpperCase() === plate)
      );

      const resolvedPlate = plate || matchingBus?.plate?.toUpperCase() || `BUS-${idx + 1}`;

      const rawStatus = normalizeText(String(d.status ?? d.estado ?? 'en_transito')).replace(
        /\s+/g,
        '_'
      );
      const status: DispatchRecord['status'] =
        rawStatus === 'finalizado' ||
        rawStatus === 'cerrado' ||
        rawStatus === 'completed' ||
        rawStatus === 'cancelado' ||
        rawStatus === 'cancelled'
          ? 'finalizado'
          : rawStatus === 'programado' ||
              rawStatus === 'scheduled' ||
              rawStatus === 'proximo' ||
              rawStatus === 'en_terminal' ||
              rawStatus === 'en_bahia'
            ? 'programado'
            : rawStatus === 'activo' || rawStatus === 'active'
              ? 'activo'
              : rawStatus === 'en_ruta' || rawStatus === 'en_curso'
                ? 'en_ruta'
                : 'en_transito';

      const rawModality = normalizeText(String(d.modality ?? d.modalidad ?? 'inmediata'));
      const modality: DispatchRecord['modality'] =
        rawModality === 'programada' || rawModality === 'scheduled'
          ? 'programada'
          : 'inmediata';

      const totalSeats = Number(
        d.total_seats ??
          d.total_sillas ??
          d.capacidad ??
          d.total_capacity ??
          nestedVeh?.capacity ??
          nestedVeh?.capacidad ??
          matchingBus?.total_seats ??
          40
      );
      const safeTotal = Number.isFinite(totalSeats) && totalSeats > 0 ? totalSeats : 40;

      const rawAvail =
        d.available_seats ??
        d.cupos_libres ??
        d.cupos_disponibles ??
        d.sillas_disponibles ??
        d.asientos_disponibles;

      const rawOccupied =
        d.occupied_seats ??
        d.sillas_ocupadas ??
        d.asientos_ocupados ??
        d.ocupadas ??
        d.occupied_count ??
        d.tickets_sold;

      let computedAvail: number | undefined;
      if (rawAvail !== undefined && rawAvail !== null && rawAvail !== '') {
        const parsed = Number(rawAvail);
        if (Number.isFinite(parsed)) computedAvail = parsed;
      } else if (Array.isArray(rawOccupied)) {
        computedAvail = safeTotal - rawOccupied.length;
      } else if (rawOccupied !== undefined && rawOccupied !== null && rawOccupied !== '') {
        const occNum = Number(rawOccupied);
        if (Number.isFinite(occNum)) computedAvail = safeTotal - occNum;
      } else if (matchingBus?.available_seats !== undefined) {
        computedAvail = matchingBus.available_seats;
      }

      const safeAvail =
        computedAvail !== undefined && Number.isFinite(computedAvail)
          ? Math.max(0, Math.min(safeTotal, computedAvail))
          : safeTotal;
      const isFull = Boolean(d.is_full ?? d.cupo_lleno ?? matchingBus?.is_full) || safeAvail <= 0;

      const rawDepTime = String(
        d.departure_time ??
          d.hora_salida ??
          d.scheduled_time ??
          matchingBus?.departure_time ??
          'Próxima salida'
      );

      const company = String(
        d.company ??
          d.empresa ??
          d.operator ??
          nestedVeh?.company ??
          nestedVeh?.empresa ??
          matchingBus?.company ??
          'ViaCol Express'
      ).trim();

      const latNum = Number(d.lat ?? d.latitud);
      const lngNum = Number(d.lng ?? d.lon ?? d.longitud);
      const speedNum = Number(d.speed_kmh ?? d.velocidad_kmh ?? d.velocidad);
      const fareNum = Number(d.fare_cop ?? d.price_cop ?? d.tarifa_cop ?? nestedVeh?.fare_cop);

      return {
        id,
        dispatch_id: id,
        dispatch_code: String(d.dispatch_code ?? d.codigo ?? id),
        route_id: String(d.route_id ?? d.ruta_id ?? matchingBus?.route_id ?? 'route-c13-troncal'),
        vehicle_id: String(
          d.vehicle_id ?? d.vehiculo_id ?? nestedVeh?.id ?? matchingBus?.vehicle_id ?? resolvedPlate
        ),
        plate: resolvedPlate,
        vehicle_plate: resolvedPlate,
        internal_number: String(
          d.internal_number ??
            d.numero_interno ??
            nestedVeh?.internal_number ??
            matchingBus?.internal_number ??
            ''
        ).trim(),
        company,
        line_name: String(
          d.route_name ??
            d.ruta_nombre ??
            d.corredor ??
            d.line_name ??
            d.linea ??
            nestedVeh?.line_name ??
            matchingBus?.line_name ??
            'Corredor Calle 13'
        ),
        driver_id: String(d.driver_id ?? d.conductor_id ?? `drv-${idx + 1}`),
        driver_name: String(
          d.driver_name ?? d.driver_username ?? d.conductor ?? matchingBus?.driver_name ?? 'Conductor asignado'
        ),
        departure_time: rawDepTime,
        modality,
        scheduled_time: typeof d.scheduled_time === 'string' ? d.scheduled_time : undefined,
        status,
        location_status: String(
          d.location_status ?? d.ubicacion ?? (status === 'programado' ? 'En terminal' : 'En tránsito')
        ),
        minutes_since_last: Number(d.minutes_since_last ?? 5) || 0,
        seconds_since_last: Number(d.seconds_since_last ?? 300) || 0,
        headway_warning: Boolean(d.headway_warning ?? false),
        created_at: String(d.created_at ?? new Date().toISOString()),
        available_seats: isFull ? 0 : safeAvail,
        total_seats: safeTotal,
        is_full: isFull,
        ...(Number.isFinite(fareNum) && fareNum > 0 ? { fare_cop: fareNum } : {}),
        ...(Number.isFinite(latNum) ? { lat: latNum } : {}),
        ...(Number.isFinite(lngNum) ? { lng: lngNum } : {}),
        ...(Number.isFinite(speedNum) ? { speed_kmh: speedNum } : {}),
      };
    })
    .filter((rec): rec is DispatchRecord => rec !== null);
}

/**
 * Filters out only finalized/cancelled dispatches, keeping every active corridor bus
 * (activo, en_ruta, en_transito, programado, etc.).
 */
export function filterActiveNonFinishedDispatches(
  dispatches: DispatchRecord[] | null | undefined
): DispatchRecord[] {
  if (!Array.isArray(dispatches)) return [];
  return dispatches.filter((d) => {
    const id = String(d.id ?? d.dispatch_id ?? '').trim();
    if (!id) return false;
    const st = normalizeText(String(d.status ?? 'en_transito')).replace(/\s+/g, '_');
    return (
      st !== 'finalizado' &&
      st !== 'cancelado' &&
      st !== 'cancelled' &&
      st !== 'completado' &&
      st !== 'completed' &&
      st !== 'cerrado'
    );
  });
}

export interface UnifiedDispatchFetchers {
  fetchActivos: () => Promise<unknown>;
  fetchAll: () => Promise<unknown>;
  fetchFrequencies?: () => Promise<unknown>;
  liveBuses?: LiveBus[];
}

/**
 * Unified cascade loader for active corridor dispatches:
 * 1) Tries GET /despachos/activos
 * 2) If empty [] or throws, tries GET /despachos
 * 3) If still empty [] or throws, tries GET /despachos/frecuencias/{routeId}
 * Filters strictly to status !== 'finalizado' and !== 'cancelado'.
 */
export async function resolveUnifiedActiveDispatches(
  fetchers: UnifiedDispatchFetchers
): Promise<{ dispatches: DispatchRecord[]; anyLiveSucceeded: boolean }> {
  const liveBuses = fetchers.liveBuses ?? [];
  let anyLiveSucceeded = false;

  const tryStep = async (fn?: () => Promise<unknown>): Promise<DispatchRecord[]> => {
    if (!fn) return [];
    try {
      const raw = await fn();
      anyLiveSucceeded = true;
      const normalized = normalizeActiveDispatches(raw, liveBuses);
      return filterActiveNonFinishedDispatches(normalized);
    } catch {
      return [];
    }
  };

  const fromActivos = await tryStep(fetchers.fetchActivos);
  if (fromActivos.length > 0) {
    return { dispatches: fromActivos, anyLiveSucceeded };
  }

  const fromAll = await tryStep(fetchers.fetchAll);
  if (fromAll.length > 0) {
    return { dispatches: fromAll, anyLiveSucceeded };
  }

  const fromFreq = await tryStep(fetchers.fetchFrequencies);
  if (fromFreq.length > 0) {
    return { dispatches: fromFreq, anyLiveSucceeded };
  }

  return { dispatches: [], anyLiveSucceeded };
}

/**
 * Filters active dispatches from GET /despachos/activos to return only eligible replacement
 * buses on the same corridor, excluding the missed bus, finalized dispatches, and full buses.
 */
export function filterEligibleRescheduleDispatches(
  dispatches: DispatchRecord[],
  ticket: DigitalTicket,
  fallbackRouteId: string
): DispatchRecord[] {
  const targetRouteId = ticket.route_id || fallbackRouteId;
  const missedPlate = ticket.plate.trim().toUpperCase();

  return dispatches.filter((d) => {
    if (d.status === 'finalizado') return false;
    if (d.id === ticket.dispatch_id) return false;
    if (d.plate.trim().toUpperCase() === missedPlate && d.departure_time === extractTicketDepartureTime(ticket)) {
      return false;
    }
    if (targetRouteId && d.route_id && d.route_id !== targetRouteId) return false;
    const avail = d.available_seats ?? 1;
    if (d.is_full || avail <= 0) return false;
    return true;
  });
}

/**
 * Builds the exact JSON payload required by PATCH /tiquetes/{ticket_code}/reprogramar.
 */
export function buildRescheduleRequestBody(
  nuevoDispatchId: string,
  nuevoSeatNumber: number
): RescheduleTicketRequest {
  return {
    nuevo_dispatch_id: String(nuevoDispatchId).trim(),
    nuevo_seat_number: Number(nuevoSeatNumber),
  };
}
