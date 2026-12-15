import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  DigitalTicket,
  LiveBus,
  PassengerBoardingEvent,
  PendingYardBus,
} from '../types/viacol';
import {
  applyMechanicalTransfer,
  applyTicketRescheduleInStore,
  computeFleetSettlementSummary,
  computePassengerStopEta,
  computeWaybillSettlement,
  enqueueOfflineValidationItem,
  findEligibleNextTurnDispatches,
  loadOfflineValidationQueue,
  OFFLINE_VALIDATION_QUEUE_KEY,
  saveOfflineValidationQueue,
} from './operationsAdvancedLogic';
import { MASTER_ROUTES_CATALOG } from './routeGeometry';
import {
  buildWhatsAppTripShareText,
  calculateSegmentFare,
  detectOperationalTelemetryAlerts,
} from './telematicsLogic';
import type { SharedDispatchBus } from './viacolStoreLogic';

const ROUTE_C13 = MASTER_ROUTES_CATALOG[0];

function makeBus(overrides: Partial<SharedDispatchBus> = {}): SharedDispatchBus {
  return {
    id: 'dsp-101',
    dispatch_id: 'dsp-101',
    dispatch_code: 'DSP-101',
    plate: 'WOO-114',
    vehicle_plate: 'WOO-114',
    internal_number: '#402',
    company: 'Flota Sabana S.A.',
    driver_name: 'Carlos Mendoza',
    route_id: ROUTE_C13.id,
    route_name: ROUTE_C13.name,
    route_color: ROUTE_C13.route_color || '#1D4ED8',
    service_type: 'Corriente',
    line_name: ROUTE_C13.name,
    status: 'en_ruta',
    status_label: 'En Ruta',
    departure_time: '07:00',
    scheduled_departure_time: '07:00',
    actual_departure_time: '07:02',
    estimated_arrival_time: '07:55',
    eta_minutes: 12,
    total_seats: 40,
    occupied_seats: [1, 2, 5, 6, 7],
    fare_cop: 8500,
    lat: ROUTE_C13.stops[1].lat,
    lng: ROUTE_C13.stops[1].lng,
    heading: 110,
    speed_kmh: 42,
    created_at: '2026-12-14T12:00:00.000Z',
    stop_events: [],
    driver_planilla: {
      planilla_number: 'PL-WOO114-01',
      driver_name: 'Carlos Mendoza',
      driver_document: 'CC 80123456',
      driver_license: 'C2-80123456',
      driver_phone: '3101112233',
      plate: 'WOO-114',
      route_id: ROUTE_C13.id,
      route_name: ROUTE_C13.name,
      dispatch_time: '07:00',
      validation_status: 'Validada',
      preop_approved: true,
    },
    ...overrides,
  };
}

function makeTicket(overrides: Partial<DigitalTicket> = {}): DigitalTicket {
  return {
    id: 'tk-001',
    ticket_code: 'VC-88412',
    qr_payload: 'VIACOL|VC-88412|WOO-114|SILLAS-1,2|Facatativá->Bogotá',
    status: 'activo',
    dispatch_id: 'dsp-101',
    route_id: ROUTE_C13.id,
    corridor_name: ROUTE_C13.name,
    company: 'Flota Sabana S.A.',
    plate: 'WOO-114',
    internal_number: '#402',
    origin: 'Facatativá Terminal',
    origin_terminal: 'Facatativá',
    destination: 'Portal Calle 13',
    destination_terminal: 'Bogotá D.C.',
    seat_number: 1,
    seat_numbers: [1, 2],
    seat_position_label: '2 sillas (1, 2)',
    passenger_name: 'Laura Gómez',
    passenger_document: '1070912345',
    fare_cop: 17000,
    payment_method: 'nequi',
    payment_method_label: 'Nequi',
    payment_reference: 'NQ-9910',
    travel_date_label: '14 dic 2026 · 07:00',
    departure_time: '07:00',
    duration_label: '55 min',
    issued_at: '2026-12-14T12:00:00.000Z',
    ...overrides,
  };
}

function makeYardBus(overrides: Partial<PendingYardBus> = {}): PendingYardBus {
  return {
    id: 'yard-rel-1',
    vehicle_id: 'veh-sxt-778',
    plate: 'SXT-778',
    internal_number: '#512',
    company: 'Flota Sabana S.A.',
    capacity: 40,
    fare_cop: 8500,
    default_route_id: ROUTE_C13.id,
    suggested_departure_time: '07:20',
    yard_bay: 'Bahía 2',
    suggested_driver_name: 'Andrés Rojas',
    suggested_driver_document: 'CC 79445566',
    suggested_driver_license: 'C2-79445566',
    suggested_driver_phone: '3154443322',
    queue_position: 1,
    ...overrides,
  };
}

describe('ViaCol Advanced Operations Logic', () => {
  it('computes automatic Cuadre de Caja per waybill and fleet company', () => {
    const bus1 = makeBus({ occupied_seats: [1, 2, 5, 6, 7], fare_cop: 8500 });
    const bus2 = makeBus({
      id: 'dsp-202',
      dispatch_id: 'dsp-202',
      plate: 'TTR-509',
      company: 'AutoFusa Express',
      occupied_seats: [3, 4],
      fare_cop: 9000,
      driver_planilla: undefined,
    });

    const tickets = [
      makeTicket({ dispatch_id: 'dsp-101', plate: 'WOO-114', seat_numbers: [1, 2], fare_cop: 17000 }),
      makeTicket({
        id: 'tk-002',
        ticket_code: 'VC-99102',
        dispatch_id: 'dsp-202',
        plate: 'TTR-509',
        company: 'AutoFusa Express',
        seat_number: 3,
        seat_numbers: [3],
        fare_cop: 9000,
      }),
    ];

    const logs: PassengerBoardingEvent[] = [
      {
        id: 'log-1',
        event_type: 'subida',
        dispatch_id: 'dsp-101',
        plate: 'WOO-114',
        company: 'Flota Sabana S.A.',
        route_name: ROUTE_C13.name,
        seat_number: 5,
        seat_numbers: [5],
        stop_name: 'Madrid Parque',
        municipality: 'Madrid',
        timestamp: '2026-12-14T12:15:00.000Z',
        time_label: '07:15',
        passenger_name: 'Pasajero en vía',
        validation_method: 'Control Abordaje',
      },
    ];

    const waybill1 = computeWaybillSettlement(bus1, tickets, logs);
    assert.equal(waybill1.digital_qr_total_cop, 17000);
    assert.equal(waybill1.digital_qr_seats_count, 2);
    // 5 occupied seats - 2 QR seats = 3 cash en vía passengers
    assert.equal(waybill1.cash_en_via_passengers_count, 3);
    assert.equal(waybill1.cash_en_via_total_cop, 25500);
    assert.equal(waybill1.net_total_cop, 42500);

    const summary = computeFleetSettlementSummary([bus1, bus2], tickets, logs);
    assert.equal(summary.by_waybill.length, 2);
    assert.equal(summary.by_company.length, 2);
    assert.equal(summary.total_digital_qr_cop, 26000);
    assert.equal(summary.total_cash_en_via_cop, 34500);
    assert.equal(summary.total_net_cop, 60500);
  });

  it('executes 1-step mechanical breakdown transfer migrating seats, QR tickets, and planilla at $0 COP', () => {
    const bus = makeBus({ occupied_seats: [1, 2, 10] });
    const yard = [makeYardBus({ id: 'yard-rel-1', plate: 'SXT-778' })];
    const tickets = [makeTicket({ dispatch_id: bus.dispatch_id, plate: 'WOO-114', seat_numbers: [1, 2] })];

    const res = applyMechanicalTransfer([bus], yard, tickets, [], {
      source_dispatch_id: bus.dispatch_id,
      replacement_yard_bus_id: 'yard-rel-1',
      reason: 'Falla de alternador en peaje',
    });

    assert.equal(res.ok, true);
    assert.equal(res.nextPendingYard.length, 0);
    assert.equal(res.nextDispatches[0].plate, 'SXT-778');
    assert.deepEqual(res.nextDispatches[0].occupied_seats, [1, 2, 10]);
    assert.equal(res.nextTickets[0].plate, 'SXT-778');
    assert.equal(res.nextTickets[0].transferred_from_plate, 'WOO-114');
    assert.ok(res.nextTickets[0].transfer_notice?.includes('SXT-778'));
    assert.equal(res.nextTickets[0].fare_cop, 17000);
    assert.equal(res.transferRecord?.passengers_transferred, 3);
    assert.equal(res.transferRecord?.tickets_transferred, 1);
  });

  it('detects operational telemetry alerts for >5 min off-stop dwell and >200m unauthorized deviation', () => {
    const midPointNotAtStop = {
      lat: (ROUTE_C13.stops[2].lat + ROUTE_C13.stops[3].lat) / 2,
      lng: (ROUTE_C13.stops[2].lng + ROUTE_C13.stops[3].lng) / 2,
    };

    const buses: LiveBus[] = [
      {
        dispatch_id: 'dsp-dwell',
        route_id: ROUTE_C13.id,
        vehicle_id: 'veh-1',
        plate: 'AAA-111',
        internal_number: '#101',
        company: 'Flota Sabana S.A.',
        service_type: 'Corriente',
        line_name: ROUTE_C13.name,
        driver_name: 'Conductor 1',
        lat: midPointNotAtStop.lat,
        lng: midPointNotAtStop.lng,
        heading: 90,
        speed_kmh: 0,
        total_seats: 40,
        available_seats: 20,
        fare_cop: 8500,
        is_full: false,
        is_deviated: true,
        deviation_meters: 350,
        is_alternate_route: false,
        signal_attenuated: false,
        last_report_seconds_ago: 5,
        delay_warning: false,
        stationary_seconds: 360,
        status_label: 'Detenido',
        departure_time: '07:00',
        estimated_arrival_time: '07:55',
        next_stop_id: ROUTE_C13.stops[3].id,
        next_stop_name: ROUTE_C13.stops[3].name,
        route_progress: 0.4,
      },
      {
        dispatch_id: 'dsp-alt-ok',
        route_id: ROUTE_C13.id,
        vehicle_id: 'veh-2',
        plate: 'BBB-222',
        internal_number: '#102',
        company: 'Flota Sabana S.A.',
        service_type: 'Variante',
        line_name: ROUTE_C13.name,
        driver_name: 'Conductor 2',
        lat: midPointNotAtStop.lat,
        lng: midPointNotAtStop.lng,
        heading: 90,
        speed_kmh: 45,
        total_seats: 40,
        available_seats: 15,
        fare_cop: 8500,
        is_full: false,
        is_deviated: true,
        deviation_meters: 480,
        is_alternate_route: true, // Authorized alternate route must NOT trigger unauthorized_deviation
        signal_attenuated: false,
        last_report_seconds_ago: 4,
        delay_warning: false,
        stationary_seconds: 0,
        status_label: 'Alterna',
        departure_time: '07:10',
        estimated_arrival_time: '08:05',
        next_stop_id: ROUTE_C13.stops[3].id,
        next_stop_name: ROUTE_C13.stops[3].name,
        route_progress: 0.4,
      },
    ];

    const { alerts } = detectOperationalTelemetryAlerts(
      buses,
      ROUTE_C13.stops,
      {},
      Date.now(),
      MASTER_ROUTES_CATALOG
    );
    assert.ok(alerts.some((a) => a.plate === 'AAA-111' && a.kind === 'dwell_over_5min'));
    assert.ok(alerts.some((a) => a.plate === 'AAA-111' && a.kind === 'unauthorized_deviation'));
    assert.equal(
      alerts.some((a) => a.plate === 'BBB-222' && a.kind === 'unauthorized_deviation'),
      false
    );
  });

  it('allows exactly 1 free $0 reschedule to next turn, preserving or reassigning seats, and blocks 2nd reschedule', () => {
    const bus1 = makeBus({ dispatch_id: 'dsp-101', plate: 'WOO-114', occupied_seats: [1, 2] });
    const bus2 = makeBus({
      id: 'dsp-102',
      dispatch_id: 'dsp-102',
      plate: 'WOO-228',
      departure_time: '07:15',
      occupied_seats: [2, 3], // seat 2 occupied, seat 1 free -> should preserve seat 1 and pick 4
    });
    const ticket = makeTicket({ dispatch_id: 'dsp-101', plate: 'WOO-114', seat_numbers: [1, 2] });

    const eligible = findEligibleNextTurnDispatches(ticket, [bus1, bus2]);
    assert.equal(eligible.sameFleet.length, 1);
    assert.equal(eligible.sameFleet[0].plate, 'WOO-228');

    const firstReschedule = applyTicketRescheduleInStore(
      [bus1, bus2],
      [ticket],
      ticket.ticket_code,
      'dsp-102'
    );
    assert.equal(firstReschedule.ok, true);
    assert.equal(firstReschedule.updatedTicket?.plate, 'WOO-228');
    assert.deepEqual(firstReschedule.updatedTicket?.seat_numbers, [1, 4]);
    assert.equal(firstReschedule.updatedTicket?.rescheduled, true);
    assert.equal(firstReschedule.updatedTicket?.rescheduled_count, 1);
    assert.equal(firstReschedule.nextDispatches[0].occupied_seats.length, 0);

    // Attempt a 2nd reschedule -> must be blocked
    const secondReschedule = applyTicketRescheduleInStore(
      firstReschedule.nextDispatches,
      firstReschedule.nextTickets,
      ticket.ticket_code,
      'dsp-101'
    );
    assert.equal(secondReschedule.ok, false);
    assert.ok(secondReschedule.error?.includes('única reprogramación'));
  });

  it('computes dynamic passenger stop ETA and triggers 2-stops proximity alert', () => {
    const busAtCartagenita = makeBus({
      lat: ROUTE_C13.stops[1].lat,
      lng: ROUTE_C13.stops[1].lng,
      speed_kmh: 40,
    });
    const targetStopMosquera = ROUTE_C13.stops[3]; // 2 stops ahead of index 1
    const eta = computePassengerStopEta(targetStopMosquera, [busAtCartagenita], MASTER_ROUTES_CATALOG);

    assert.ok(eta);
    assert.equal(eta.plate, 'WOO-114');
    assert.equal(eta.stops_away, 2);
    assert.equal(eta.is_two_stops_or_closer, true);
    assert.ok(eta.eta_minutes >= 1);
  });

  it('calculates proportional segment fare using corridorDistanceKm and builds WhatsApp share text with tracking link', () => {
    const partial = calculateSegmentFare(
      ROUTE_C13.stops[0],
      ROUTE_C13.stops[2],
      ROUTE_C13.base_fare_cop,
      ROUTE_C13.distance_km
    );
    const full = calculateSegmentFare(
      ROUTE_C13.stops[0],
      ROUTE_C13.stops[ROUTE_C13.stops.length - 1],
      ROUTE_C13.base_fare_cop,
      ROUTE_C13.distance_km
    );
    assert.ok(partial.fareCop < full.fareCop);
    assert.equal(full.fareCop, ROUTE_C13.base_fare_cop);

    const shareText = buildWhatsAppTripShareText(
      makeTicket(),
      'https://viacol.co/?track=dsp-101&ticket=VC-88412'
    );
    assert.ok(shareText.includes('WOO-114'));
    assert.ok(shareText.includes('https://viacol.co/?track=dsp-101&ticket=VC-88412'));
  });

  it('queues and persists offline QR/boarding validations in storage', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    const q1 = enqueueOfflineValidationItem([], {
      kind: 'qr_boarding',
      dispatch_id: 'dsp-101',
      plate: 'WOO-114',
      ticket_code: 'VC-88412',
      seat_number: 1,
      stop_name: 'Madrid Parque',
      municipality: 'Madrid',
      passenger_name: 'Laura Gómez',
      validation_method: 'Escaneo QR',
    });

    saveOfflineValidationQueue(q1, mockStorage);
    assert.ok(store.has(OFFLINE_VALIDATION_QUEUE_KEY));

    const loaded = loadOfflineValidationQueue(mockStorage);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].ticket_code, 'VC-88412');
    assert.equal(loaded[0].kind, 'qr_boarding');
  });
});
