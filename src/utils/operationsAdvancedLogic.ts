import type {
  CorridorStop,
  DigitalTicket,
  FleetSettlementCompanyRow,
  FleetSettlementSummary,
  MasterRoute,
  MechanicalTransferRecord,
  OfflineValidationQueueItem,
  PassengerBoardingEvent,
  PassengerStopEtaStatus,
  PendingYardBus,
  WaybillSettlement,
} from '../types/viacol';
import { getRouteById, MASTER_ROUTES_CATALOG } from './routeGeometry';
import { haversineDistanceMeters } from './transitLogic';
import {
  formatCurrentTimeHHMM,
  getTicketSeatsList,
  normalizePlateKey,
  sanitizeOccupiedSeats,
  type SharedDispatchBus,
} from './viacolStoreLogic';

export const OFFLINE_VALIDATION_QUEUE_KEY = 'viacol_offline_validation_queue_v1';

/**
 * Computes automatic Cash Settlement ("Cuadre de Caja / Liquidación") for a single
 * digital driver waybill (planilla):
 *  1) Digital QR revenue: all non-cancelled QR tickets for that dispatch/plate
 *  2) Estimated cash en vía: passengers boarded without a prior QR code (boarding logs
 *     without ticket_code OR occupied seats beyond QR ticket seats) × unit fare
 *  3) Net total revenue for the shift
 */
export function computeWaybillSettlement(
  bus: SharedDispatchBus,
  tickets: DigitalTicket[],
  boardingLogs: PassengerBoardingEvent[]
): WaybillSettlement {
  const plateKey = normalizePlateKey(bus.plate);
  const unitFare = Math.max(2000, Number(bus.fare_cop) || 8500);

  const busTickets = (tickets || []).filter(
    (t) =>
      t.status !== 'cancelado' &&
      (t.dispatch_id === bus.dispatch_id || normalizePlateKey(t.plate) === plateKey)
  );

  const digitalQrTotalCop = busTickets.reduce((sum, t) => sum + (Number(t.fare_cop) || 0), 0);
  const digitalQrSeatsCount = busTickets.reduce(
    (sum, t) => sum + Math.max(1, getTicketSeatsList(t).length),
    0
  );

  // Count non-QR cash boardings recorded in boardingLogs for this bus
  const cashLogPassengers = (boardingLogs || [])
    .filter(
      (log) =>
        log.event_type === 'subida' &&
        (log.dispatch_id === bus.dispatch_id || normalizePlateKey(log.plate) === plateKey) &&
        (!log.ticket_code || log.validation_method === 'Control Abordaje')
    )
    .reduce((sum, log) => sum + Math.max(1, log.seat_numbers?.length || 1), 0);

  // Also account for occupied seats on board not backed by a digital QR ticket (e.g., cash en vía)
  const occupiedCount = sanitizeOccupiedSeats(bus.occupied_seats, bus.total_seats || 40).length;
  const inferredCashPassengers = Math.max(0, occupiedCount - digitalQrSeatsCount);
  const cashEnViaPassengersCount = Math.max(cashLogPassengers, inferredCashPassengers);
  const cashEnViaTotalCop = cashEnViaPassengersCount * unitFare;

  return {
    dispatch_id: bus.dispatch_id,
    planilla_number: bus.driver_planilla?.planilla_number || `PL-${plateKey}`,
    plate: bus.plate,
    company: bus.company,
    driver_name: bus.driver_name,
    route_name: bus.route_name,
    digital_qr_tickets_count: busTickets.length,
    digital_qr_seats_count: digitalQrSeatsCount,
    digital_qr_total_cop: digitalQrTotalCop,
    cash_en_via_passengers_count: cashEnViaPassengersCount,
    cash_en_via_total_cop: cashEnViaTotalCop,
    net_total_cop: digitalQrTotalCop + cashEnViaTotalCop,
    unit_fare_cop: unitFare,
  };
}

/**
 * Aggregates cash settlement across every active waybill (by plate) and rolls up totals by fleet company.
 */
export function computeFleetSettlementSummary(
  dispatches: SharedDispatchBus[],
  tickets: DigitalTicket[],
  boardingLogs: PassengerBoardingEvent[]
): FleetSettlementSummary {
  const byWaybill = (dispatches || []).map((bus) =>
    computeWaybillSettlement(bus, tickets, boardingLogs)
  );

  const companyMap = new Map<string, FleetSettlementCompanyRow>();
  for (const row of byWaybill) {
    const existing = companyMap.get(row.company);
    const pax = row.digital_qr_seats_count + row.cash_en_via_passengers_count;
    if (existing) {
      existing.units_count += 1;
      existing.digital_qr_total_cop += row.digital_qr_total_cop;
      existing.cash_en_via_total_cop += row.cash_en_via_total_cop;
      existing.net_total_cop += row.net_total_cop;
      existing.total_passengers += pax;
    } else {
      companyMap.set(row.company, {
        company: row.company,
        units_count: 1,
        digital_qr_total_cop: row.digital_qr_total_cop,
        cash_en_via_total_cop: row.cash_en_via_total_cop,
        net_total_cop: row.net_total_cop,
        total_passengers: pax,
      });
    }
  }

  const byCompany = Array.from(companyMap.values()).sort(
    (a, b) => b.net_total_cop - a.net_total_cop
  );

  const totalDigital = byWaybill.reduce((s, r) => s + r.digital_qr_total_cop, 0);
  const totalCash = byWaybill.reduce((s, r) => s + r.cash_en_via_total_cop, 0);

  return {
    by_waybill: byWaybill,
    by_company: byCompany,
    total_digital_qr_cop: totalDigital,
    total_cash_en_via_cop: totalCash,
    total_net_cop: totalDigital + totalCash,
  };
}

export interface MechanicalTransferInput {
  source_dispatch_id: string;
  replacement_yard_bus_id: string;
  reason?: string;
}

/**
 * One-step Mechanical Breakdown Transfer ("Trasbordo Rápido / Relevo Mecánico"):
 * Transfers all occupied seats, active QR tickets, boarding logs, stop events, and digital waybill
 * from the broken-down bus to an available yard/queue relief bus at $0 COP surcharge.
 */
export function applyMechanicalTransfer(
  dispatches: SharedDispatchBus[],
  pendingYard: PendingYardBus[],
  tickets: DigitalTicket[],
  boardingLogs: PassengerBoardingEvent[],
  input: MechanicalTransferInput,
  now: Date = new Date()
): {
  ok: boolean;
  error?: string;
  nextDispatches: SharedDispatchBus[];
  nextPendingYard: PendingYardBus[];
  nextTickets: DigitalTicket[];
  nextLogs: PassengerBoardingEvent[];
  transferRecord?: MechanicalTransferRecord;
} {
  const sourceBus = dispatches.find(
    (b) => b.dispatch_id === input.source_dispatch_id || b.id === input.source_dispatch_id
  );
  if (!sourceBus) {
    return {
      ok: false,
      error: 'No se encontró el despacho activo seleccionado para trasbordo.',
      nextDispatches: dispatches,
      nextPendingYard: pendingYard,
      nextTickets: tickets,
      nextLogs: boardingLogs,
    };
  }

  const reliefBus = pendingYard.find((y) => y.id === input.replacement_yard_bus_id);
  if (!reliefBus) {
    return {
      ok: false,
      error: 'No se encontró el vehículo de relevo en la cola de espera.',
      nextDispatches: dispatches,
      nextPendingYard: pendingYard,
      nextTickets: tickets,
      nextLogs: boardingLogs,
    };
  }

  const reason = input.reason?.trim() || 'Novedad mecánica / Varada en corredor';
  const nowIso = now.toISOString();
  const timeLabel = formatCurrentTimeHHMM(now);
  const newDispatchId = `dsp-rel-${normalizePlateKey(reliefBus.plate).toLowerCase()}-${now.getTime().toString().slice(-4)}`;
  const sourcePlateKey = normalizePlateKey(sourceBus.plate);

  // Build updated relief dispatch carrying all passengers, seats, route, and digital waybill
  const transferredBus: SharedDispatchBus = {
    ...sourceBus,
    id: newDispatchId,
    dispatch_id: newDispatchId,
    dispatch_code: `REL-${normalizePlateKey(reliefBus.plate)}`,
    plate: reliefBus.plate,
    vehicle_plate: reliefBus.plate,
    internal_number: reliefBus.internal_number,
    total_seats: Math.max(reliefBus.capacity || 40, sourceBus.total_seats || 40),
    occupied_seats: [...sourceBus.occupied_seats],
    status: 'en_ruta',
    status_label: `Relevo activo (ex ${sourceBus.plate})`,
    driver_planilla: sourceBus.driver_planilla
      ? {
          ...sourceBus.driver_planilla,
          planilla_number: `${sourceBus.driver_planilla.planilla_number}-R`,
          plate: reliefBus.plate,
          validation_status: 'Validada',
        }
      : {
          planilla_number: `PL-REL-${normalizePlateKey(reliefBus.plate)}`,
          driver_name: sourceBus.driver_name,
          driver_document: reliefBus.suggested_driver_document,
          driver_license: reliefBus.suggested_driver_license,
          driver_phone: reliefBus.suggested_driver_phone,
          plate: reliefBus.plate,
          route_id: sourceBus.route_id,
          route_name: sourceBus.route_name,
          dispatch_time: sourceBus.departure_time,
          validation_status: 'Validada',
          preop_approved: true,
        },
  };

  const nextDispatches = dispatches.map((b) =>
    b.dispatch_id === sourceBus.dispatch_id ? transferredBus : b
  );

  const nextPendingYard = pendingYard
    .filter((y) => y.id !== reliefBus.id)
    .map((y, idx) => ({ ...y, queue_position: idx + 1 }));

  let ticketsTransferredCount = 0;
  const nextTickets = tickets.map((tk) => {
    if (tk.status === 'cancelado') return tk;
    const belongs =
      tk.dispatch_id === sourceBus.dispatch_id ||
      normalizePlateKey(tk.plate) === sourcePlateKey;
    if (!belongs) return tk;

    ticketsTransferredCount += 1;
    const seats = getTicketSeatsList(tk);
    const seatsToken = seats.length > 1 ? `SILLAS-${seats.join(',')}` : `SILLA-${seats[0]}`;
    const updatedQr = `VIACOL|${tk.ticket_code}|${reliefBus.plate}|${seatsToken}|${tk.origin}->${tk.destination}`;

    return {
      ...tk,
      dispatch_id: newDispatchId,
      plate: reliefBus.plate,
      internal_number: reliefBus.internal_number,
      qr_payload: updatedQr,
      transferred_from_plate: sourceBus.plate,
      transfer_notice: `Relevo mecánico aplicado (${sourceBus.plate} → ${reliefBus.plate}). Tu QR sigue vigente sin cobro adicional.`,
      transferred_at: nowIso,
    };
  });

  // Update historical boarding logs to reference the new plate if active on that dispatch, plus add a transfer audit entry
  const transferAuditLog: PassengerBoardingEvent = {
    id: `log-rel-${now.getTime()}`,
    event_type: 'subida',
    dispatch_id: newDispatchId,
    plate: reliefBus.plate,
    company: sourceBus.company,
    route_name: sourceBus.route_name,
    seat_number: sourceBus.occupied_seats[0] || 1,
    seat_numbers: sourceBus.occupied_seats.length > 0 ? [...sourceBus.occupied_seats] : [1],
    stop_name: `Relevo mecánico (${sourceBus.plate} → ${reliefBus.plate})`,
    municipality: 'Corredor Sabana',
    timestamp: nowIso,
    time_label: timeLabel,
    passenger_name: `Trasbordo automático (${sourceBus.occupied_seats.length} pax)`,
    validation_method: 'Control Abordaje',
  };

  const nextLogs = [
    transferAuditLog,
    ...boardingLogs.map((log) =>
      log.dispatch_id === sourceBus.dispatch_id
        ? { ...log, dispatch_id: newDispatchId, plate: reliefBus.plate }
        : log
    ),
  ];

  const transferRecord: MechanicalTransferRecord = {
    id: `trf-${now.getTime()}`,
    source_dispatch_id: sourceBus.dispatch_id,
    source_plate: sourceBus.plate,
    target_dispatch_id: newDispatchId,
    target_plate: reliefBus.plate,
    company: sourceBus.company,
    route_name: sourceBus.route_name,
    reason,
    passengers_transferred: sourceBus.occupied_seats.length,
    tickets_transferred: ticketsTransferredCount,
    transferred_at: nowIso,
    time_label: timeLabel,
  };

  return {
    ok: true,
    nextDispatches,
    nextPendingYard,
    nextTickets,
    nextLogs,
    transferRecord,
  };
}

/**
 * Finds eligible next-turn active dispatches for flexible $0 rescheduling:
 * Prioritizes same fleet/company first (and falls back to same-corridor active turns with enough seats
 * only if no second unit of the exact same fleet is currently dispatched).
 */
export function findEligibleNextTurnDispatches(
  ticket: DigitalTicket,
  dispatches: SharedDispatchBus[]
): { sameFleet: SharedDispatchBus[]; fallbackCorridor: SharedDispatchBus[] } {
  const neededSeats = Math.max(1, getTicketSeatsList(ticket).length);
  const currentPlateKey = normalizePlateKey(ticket.plate);
  const ticketCompany = (ticket.company || '').trim().toLowerCase();

  const candidates = (dispatches || []).filter((bus) => {
    if (bus.dispatch_id === ticket.dispatch_id) return false;
    if (
      normalizePlateKey(bus.plate) === currentPlateKey &&
      bus.departure_time === ticket.departure_time
    ) {
      return false;
    }
    const freeSeats = Math.max(0, (bus.total_seats || 40) - bus.occupied_seats.length);
    return freeSeats >= neededSeats;
  });

  const sameFleet = candidates.filter(
    (b) => (b.company || '').trim().toLowerCase() === ticketCompany
  );
  const fallbackCorridor = candidates.filter(
    (b) => (b.company || '').trim().toLowerCase() !== ticketCompany
  );

  return { sameFleet, fallbackCorridor };
}

/**
 * Executes a flexible $0 COP reschedule of an unboarded active QR ticket to the next turn
 * (preserving the same seats when free on the target bus, or assigning available seats automatically).
 * Strictly enforces max 1 reschedule per ticket.
 */
export function applyTicketRescheduleInStore(
  dispatches: SharedDispatchBus[],
  tickets: DigitalTicket[],
  ticketCode: string,
  targetDispatchId: string,
  now: Date = new Date()
): {
  ok: boolean;
  error?: string;
  nextDispatches: SharedDispatchBus[];
  nextTickets: DigitalTicket[];
  updatedTicket?: DigitalTicket;
  keptSameSeats?: boolean;
} {
  const ticket = tickets.find(
    (t) => t.ticket_code.toUpperCase() === ticketCode.trim().toUpperCase()
  );
  if (!ticket) {
    return {
      ok: false,
      error: 'No se encontró el tiquete seleccionado.',
      nextDispatches: dispatches,
      nextTickets: tickets,
    };
  }
  if (ticket.status !== 'activo') {
    return {
      ok: false,
      error: 'Solo los tiquetes pendientes de abordar pueden reprogramarse.',
      nextDispatches: dispatches,
      nextTickets: tickets,
    };
  }
  if (ticket.rescheduled || (ticket.rescheduled_count ?? 0) >= 1) {
    return {
      ok: false,
      error: 'Este tiquete ya utilizó su única reprogramación gratuita permitida (máx. 1 por tiquete).',
      nextDispatches: dispatches,
      nextTickets: tickets,
    };
  }

  const targetBus = dispatches.find(
    (b) => b.dispatch_id === targetDispatchId || b.id === targetDispatchId
  );
  if (!targetBus) {
    return {
      ok: false,
      error: 'No se encontró el siguiente despacho destino.',
      nextDispatches: dispatches,
      nextTickets: tickets,
    };
  }

  const oldSeats = getTicketSeatsList(ticket);
  const targetTotal = targetBus.total_seats || 40;
  const targetOccupied = new Set(sanitizeOccupiedSeats(targetBus.occupied_seats, targetTotal));

  const allSameFree = oldSeats.every((s) => s >= 1 && s <= targetTotal && !targetOccupied.has(s));
  let assignedSeats: number[];

  if (allSameFree) {
    assignedSeats = [...oldSeats];
  } else {
    const freePool: number[] = [];
    for (let n = 1; n <= targetTotal; n++) {
      if (!targetOccupied.has(n)) freePool.push(n);
    }
    if (freePool.length < oldSeats.length) {
      return {
        ok: false,
        error: `El bus ${targetBus.plate} no tiene suficientes sillas disponibles (${oldSeats.length} requeridas).`,
        nextDispatches: dispatches,
        nextTickets: tickets,
      };
    }
    // Keep any original seats that ARE free and fill remaining from closest available seats
    const kept = oldSeats.filter((s) => s >= 1 && s <= targetTotal && !targetOccupied.has(s));
    const keptSet = new Set(kept);
    const extras = freePool.filter((s) => !keptSet.has(s)).slice(0, oldSeats.length - kept.length);
    assignedSeats = [...kept, ...extras].sort((a, b) => a - b);
  }

  // Release old seats from source bus and occupy assignedSeats on target bus
  const oldSeatSet = new Set(oldSeats);
  const oldPlateKey = normalizePlateKey(ticket.plate);

  const nextDispatches = dispatches.map((bus) => {
    const isSource =
      bus.dispatch_id === ticket.dispatch_id ||
      (normalizePlateKey(bus.plate) === oldPlateKey && bus.dispatch_id !== targetBus.dispatch_id);
    if (isSource) {
      return {
        ...bus,
        occupied_seats: bus.occupied_seats.filter((s) => !oldSeatSet.has(s)),
      };
    }
    if (bus.dispatch_id === targetBus.dispatch_id) {
      return {
        ...bus,
        occupied_seats: sanitizeOccupiedSeats(
          [...bus.occupied_seats, ...assignedSeats],
          targetTotal
        ),
      };
    }
    return bus;
  });

  const seatsToken =
    assignedSeats.length > 1 ? `SILLAS-${assignedSeats.join(',')}` : `SILLA-${assignedSeats[0]}`;
  const newQrPayload = `VIACOL|${ticket.ticket_code}|${targetBus.plate}|${seatsToken}|${ticket.origin}->${ticket.destination}`;
  const dateLabel = now.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const updatedTicket: DigitalTicket = {
    ...ticket,
    dispatch_id: targetBus.dispatch_id,
    route_id: targetBus.route_id,
    corridor_name: targetBus.route_name,
    plate: targetBus.plate,
    internal_number: targetBus.internal_number,
    company: targetBus.company,
    departure_time: targetBus.departure_time,
    travel_date_label: `${dateLabel} · ${targetBus.departure_time}`,
    seat_number: assignedSeats[0],
    seat_numbers: assignedSeats,
    seat_position_label:
      assignedSeats.length > 1
        ? `${assignedSeats.length} sillas (${assignedSeats.join(', ')})`
        : ticket.seat_position_label,
    qr_payload: newQrPayload,
    rescheduled: true,
    rescheduled_count: (ticket.rescheduled_count ?? 0) + 1,
    rescheduled_from_plate: ticket.plate,
    rescheduled_from_seat: ticket.seat_number,
    rescheduled_from_time: ticket.departure_time,
    rescheduled_at: now.toISOString(),
  };

  const nextTickets = tickets.map((t) =>
    t.ticket_code === ticket.ticket_code ? updatedTicket : t
  );

  return {
    ok: true,
    nextDispatches,
    nextTickets,
    updatedTicket,
    keptSameSeats: allSameFree,
  };
}

/**
 * Computes real-time dynamic ETA (minutes) and stop distance (`stops_away`) of the nearest
 * approaching bus to the passenger's selected origin stop, flagging `is_two_stops_or_closer`
 * whenever the vehicle is 1 or 2 stops away.
 */
export function computePassengerStopEta(
  selectedStop: CorridorStop | undefined,
  dispatches: SharedDispatchBus[],
  routes: MasterRoute[] = MASTER_ROUTES_CATALOG
): PassengerStopEtaStatus | null {
  if (!selectedStop || !Array.isArray(dispatches) || dispatches.length === 0) return null;

  let best: PassengerStopEtaStatus | null = null;

  for (const bus of dispatches) {
    const route = getRouteById(bus.route_id, routes);
    const stops = route.stops || [];
    if (stops.length === 0) continue;

    // Match the passenger's selected stop on this bus's corridor by id, name, or municipality
    const targetIdx = stops.findIndex(
      (s) =>
        s.id === selectedStop.id ||
        s.name.toLowerCase() === selectedStop.name.toLowerCase() ||
        s.municipality.toLowerCase() === selectedStop.municipality.toLowerCase()
    );
    if (targetIdx === -1) continue;

    // Determine which stop index the bus is currently closest to
    let nearestBusStopIdx = 0;
    let nearestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < stops.length; i++) {
      const d = haversineDistanceMeters(
        { lat: bus.lat, lng: bus.lng },
        { lat: stops[i].lat, lng: stops[i].lng }
      );
      if (d < nearestDist) {
        nearestDist = d;
        nearestBusStopIdx = i;
      }
    }

    // Distance directly from bus to passenger's stop
    const distMeters = haversineDistanceMeters(
      { lat: bus.lat, lng: bus.lng },
      { lat: stops[targetIdx].lat, lng: stops[targetIdx].lng }
    );
    const distKm = Number((distMeters / 1000).toFixed(1));
    const effectiveSpeedKmh = Math.max(24, Number(bus.speed_kmh) || 38);

    // If bus is at or before passenger's stop, stopsAway = targetIdx - nearestBusStopIdx (min 1 if > 250m)
    // If bus already passed targetIdx, treat as next approaching cycle or deprioritize
    const rawStopsDiff = targetIdx - nearestBusStopIdx;
    const stopsAway =
      rawStopsDiff > 0
        ? rawStopsDiff
        : rawStopsDiff === 0
          ? distMeters > 250
            ? 1
            : 0
          : Math.abs(rawStopsDiff) + 2;

    const etaMinutes = Math.max(
      1,
      Math.round((distKm / effectiveSpeedKmh) * 60) + (rawStopsDiff < 0 ? 8 : 0)
    );

    const candidate: PassengerStopEtaStatus = {
      stop_id: stops[targetIdx].id,
      stop_name: selectedStop.name,
      municipality: selectedStop.municipality,
      bus_dispatch_id: bus.dispatch_id,
      plate: bus.plate,
      company: bus.company,
      route_name: bus.route_name,
      eta_minutes: etaMinutes,
      stops_away: stopsAway,
      distance_km: distKm,
      is_two_stops_or_closer: stopsAway >= 1 && stopsAway <= 2,
    };

    if (!best || candidate.eta_minutes < best.eta_minutes) {
      best = candidate;
    }
  }

  return best;
}

/**
 * Offline QR Validation & Boarding/Alighting Queue storage helpers (localStorage backed).
 */
export function loadOfflineValidationQueue(
  storage: Pick<Storage, 'getItem'> | null | undefined =
    typeof window !== 'undefined' ? window.localStorage : null
): OfflineValidationQueueItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_VALIDATION_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineValidationQueueItem[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineValidationQueue(
  queue: OfflineValidationQueueItem[],
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined =
    typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    if (!queue || queue.length === 0) {
      storage.removeItem(OFFLINE_VALIDATION_QUEUE_KEY);
    } else {
      storage.setItem(OFFLINE_VALIDATION_QUEUE_KEY, JSON.stringify(queue));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function enqueueOfflineValidationItem(
  queue: OfflineValidationQueueItem[],
  item: Omit<OfflineValidationQueueItem, 'id' | 'queued_at' | 'time_label'>,
  now: Date = new Date()
): OfflineValidationQueueItem[] {
  const entry: OfflineValidationQueueItem = {
    ...item,
    id: `offval-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    queued_at: now.toISOString(),
    time_label: formatCurrentTimeHHMM(now),
  };
  return [entry, ...queue];
}
