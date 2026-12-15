import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCreateDispatchPayload,
  CALLE_13_HIGHWAY_POLYLINE,
  computeAdminTicketsSummary,
  computeCompanyOccupancyComparison,
  computeHeadwayCompliancePct,
  formatFastApiErrorDetail,
  getDriverDisplayedSpeed,
  isPreTripChecklistComplete,
  mergeActiveDispatchesForMap,
  normalizeDriverStartResponse,
  pickNextQueueDispatchCandidate,
  resolveSafeDriverBus,
} from './operationalFixes';
import type {
  DigitalTicket,
  DispatchRecord,
  DriverOption,
  LiveBus,
  StopEtaBus,
  Vehicle,
} from '../types/viacol';

describe('buildCreateDispatchPayload (POST /despachos)', () => {
  it('includes all required FastAPI fields for inmediata modality', () => {
    const fixedNow = new Date('2026-11-22T15:30:00.000Z');
    const payload = buildCreateDispatchPayload({
      route_id: 'route-1',
      vehicle_id: 'veh-1',
      driver_id: 'drv-1',
      modality: 'inmediata',
      now: fixedNow,
    });

    assert.equal(payload.route_id, 'route-1');
    assert.equal(payload.vehicle_id, 'veh-1');
    assert.equal(payload.driver_id, 'drv-1');
    assert.equal(payload.departure_time, '2026-11-22T15:30:00.000Z');
    assert.equal(payload.status, 'en_ruta');
    assert.equal(payload.modality, 'inmediata');
  });

  it('includes scheduled departure_time and status=programado for programada modality', () => {
    const fixedNow = new Date('2026-11-22T10:00:00.000Z');
    const payload = buildCreateDispatchPayload({
      route_id: 'route-1',
      vehicle_id: 'veh-2',
      driver_id: 'drv-2',
      modality: 'programada',
      scheduled_time: '14:45',
      now: fixedNow,
    });

    assert.equal(payload.status, 'programado');
    assert.equal(payload.scheduled_time, '14:45');
    assert.ok(payload.departure_time.includes('T'));
    assert.ok(!Number.isNaN(Date.parse(payload.departure_time)));
  });
});

describe('formatFastApiErrorDetail (422 Pydantic details)', () => {
  it('formats array of FastAPI 422 errors including field names', () => {
    const detail = formatFastApiErrorDetail(
      {
        detail: [
          { loc: ['body', 'departure_time'], msg: 'Field required' },
          { loc: ['body', 'status'], msg: 'Field required' },
        ],
      },
      422
    );
    assert.equal(detail, 'departure_time: Field required · status: Field required');
  });

  it('returns string detail or fallback status cleanly', () => {
    assert.equal(formatFastApiErrorDetail({ detail: 'Conflicto 409' }, 409), 'Conflicto 409');
    assert.equal(formatFastApiErrorDetail(null, 500), 'Error HTTP 500');
  });
});

describe('Driver Cabin safety, pre-trip gate, and initial speed', () => {
  it('returns safe default bus when buses list and stops are empty', () => {
    const safeBus = resolveSafeDriverBus([], null);
    assert.equal(safeBus.dispatch_id, 'dsp-standby');
    assert.equal(safeBus.plate, 'SIN-ASIGNAR');
    assert.equal(safeBus.total_seats, 40);
    assert.equal(safeBus.speed_kmh, 0);
  });

  it('displays 0 KM/H whenever CABINA EN ESPERA (!tripActive) or doorsOpen', () => {
    assert.equal(getDriverDisplayedSpeed(false, false, 54), 0);
    assert.equal(getDriverDisplayedSpeed(true, true, 48), 0);
    assert.equal(getDriverDisplayedSpeed(true, false, 48.4), 48);
  });

  it('gates INICIAR RECORRIDO until all pre-trip safety items are checked', () => {
    assert.equal(isPreTripChecklistComplete([]), false);
    assert.equal(
      isPreTripChecklistComplete([{ checked: true }, { checked: false }]),
      false
    );
    assert.equal(
      isPreTripChecklistComplete([
        { checked: true },
        { checked: true },
        { checked: true },
      ]),
      true
    );
  });

  it('normalizes partial POST /conductor/recorrido/iniciar response without undefined fields', () => {
    const fallback = resolveSafeDriverBus([], null);
    const merged = normalizeDriverStartResponse(
      { id: 'dsp-live-99', status: 'en_ruta', speed_kmh: 35 },
      fallback
    );
    assert.equal(merged.dispatch_id, 'dsp-live-99');
    assert.equal(merged.plate, 'SIN-ASIGNAR');
    assert.equal(merged.total_seats, 40);
    assert.equal(merged.status_label, 'En ruta');
    assert.equal(merged.speed_kmh, 35);
  });
});

describe('mergeActiveDispatchesForMap (Mapa en Vivo)', () => {
  it('includes activo, en_ruta, and programado dispatches without hiding by stop_id', () => {
    const dispatches: DispatchRecord[] = [
      {
        id: 'dsp-1',
        dispatch_code: '#1',
        route_id: 'r1',
        vehicle_id: 'v1',
        plate: 'AAA-111',
        internal_number: '#101',
        driver_id: 'd1',
        driver_name: 'Carlos',
        departure_time: '08:00',
        modality: 'inmediata',
        status: 'en_ruta',
        location_status: 'En ruta',
        minutes_since_last: 5,
        seconds_since_last: 300,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 12,
        total_seats: 40,
      },
      {
        id: 'dsp-2',
        dispatch_code: '#2',
        route_id: 'r1',
        vehicle_id: 'v2',
        plate: 'BBB-222',
        internal_number: '#202',
        driver_id: 'd2',
        driver_name: 'Luis',
        departure_time: '09:30',
        modality: 'programada',
        status: 'programado',
        location_status: 'En bahía',
        minutes_since_last: 10,
        seconds_since_last: 600,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 36,
        total_seats: 40,
      },
      {
        id: 'dsp-3',
        dispatch_code: '#3',
        route_id: 'r1',
        vehicle_id: 'v3',
        plate: 'CCC-333',
        internal_number: '#303',
        driver_id: 'd3',
        driver_name: 'Ana',
        departure_time: '08:15',
        modality: 'inmediata',
        status: 'activo',
        location_status: 'Activo',
        minutes_since_last: 8,
        seconds_since_last: 480,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 20,
        total_seats: 40,
      },
      {
        id: 'dsp-done',
        dispatch_code: '#4',
        route_id: 'r1',
        vehicle_id: 'v4',
        plate: 'ZZZ-999',
        internal_number: '#999',
        driver_id: 'd4',
        driver_name: 'Pedro',
        departure_time: '06:00',
        modality: 'inmediata',
        status: 'finalizado',
        location_status: 'Finalizado',
        minutes_since_last: 60,
        seconds_since_last: 3600,
        headway_warning: false,
        created_at: new Date().toISOString(),
      },
    ];

    const eta: StopEtaBus[] = [
      {
        dispatch_id: 'dsp-1',
        plate: 'AAA-111',
        internal_number: '#101',
        company: 'Flota Sabana S.A.',
        service_type: 'Directo',
        eta_minutes: 6,
        available_seats: 11,
        total_seats: 40,
        fare_cop: 8500,
        is_full: false,
        delay_warning: false,
        signal_attenuated: false,
        last_report_minutes: 0,
        status_label: 'Aproximándose',
      },
    ];

    const merged = mergeActiveDispatchesForMap(dispatches, eta, [] as LiveBus[]);
    assert.equal(merged.length, 3);
    assert.deepEqual(
      merged.map((m) => m.plate),
      ['AAA-111', 'CCC-333', 'BBB-222']
    );
    assert.equal(merged[0].eta_minutes, 6);
    assert.equal(merged[2].status_code, 'programado');
  });
});

describe('Dispatcher 1-click queue selection & Calle 13 highway polyline', () => {
  it('picks first available vehicle and matching available driver', () => {
    const vehicles: Vehicle[] = [
      {
        id: 'v1',
        plate: 'AAA-111',
        internal_number: '#101',
        capacity: 40,
        company: 'Flota Sabana S.A.',
        line_name: 'Diamante',
        fare_cop: 8500,
        status: 'en_ruta',
      },
      {
        id: 'v2',
        plate: 'BBB-222',
        internal_number: '#102',
        capacity: 40,
        company: 'Expreso Cundinamarca',
        line_name: 'Directo',
        fare_cop: 8500,
        status: 'disponible',
        assigned_driver: 'Jairo Beltrán',
      },
    ];
    const drivers: DriverOption[] = [
      { id: 'd1', username: 'c1', full_name: 'Carlos', license_label: 'C2', available: true },
      { id: 'd2', username: 'c2', full_name: 'Jairo Beltrán', license_label: 'C3', available: true },
    ];

    const pick = pickNextQueueDispatchCandidate(vehicles, drivers);
    assert.ok(pick);
    assert.equal(pick.vehicle.id, 'v2');
    assert.equal(pick.driver.id, 'd2');
  });

  it('defines realistic multi-waypoint Calle 13 polyline (> 15 waypoints)', () => {
    assert.ok(CALLE_13_HIGHWAY_POLYLINE.length >= 20);
    assert.equal(CALLE_13_HIGHWAY_POLYLINE[0].lat, 4.8136);
    assert.equal(
      CALLE_13_HIGHWAY_POLYLINE[CALLE_13_HIGHWAY_POLYLINE.length - 1].lat,
      4.6662
    );
  });
});

describe('Admin executive analytics KPIs', () => {
  it('compares Flota Sabana S.A. vs Expreso Cundinamarca occupancy', () => {
    const buses = [
      { company: 'Flota Sabana S.A.', total_seats: 40, available_seats: 8 },
      { company: 'Expreso Cundinamarca', total_seats: 40, available_seats: 16 },
    ] as LiveBus[];

    const comparison = computeCompanyOccupancyComparison([], buses);
    const sabana = comparison.find((c) => c.company === 'Flota Sabana S.A.');
    const cundi = comparison.find((c) => c.company === 'Expreso Cundinamarca');
    assert.equal(sabana?.avgOccupancyPct, 80);
    assert.equal(cundi?.avgOccupancyPct, 60);
  });

  it('computes < 8 min headway compliance percentage accurately', () => {
    const sampleDispatches = [
      { seconds_since_last: 240 },
      { seconds_since_last: 480 },
      { seconds_since_last: 540 },
      { seconds_since_last: 420 },
    ] as DispatchRecord[];

    const metrics = computeHeadwayCompliancePct(sampleDispatches, 480);
    assert.equal(metrics.compliantCount, 3);
    assert.equal(metrics.totalEvaluated, 4);
    assert.equal(metrics.compliancePct, 75);
  });

  it('computes KPI totals excluding cancelled tickets from revenue', () => {
    const sample = [
      { status: 'activo', fare_cop: 8500 },
      { status: 'usado', fare_cop: 9000 },
      { status: 'cancelado', fare_cop: 8500 },
    ] as DigitalTicket[];

    const summary = computeAdminTicketsSummary(sample);
    assert.equal(summary.total_tickets, 3);
    assert.equal(summary.active_tickets, 1);
    assert.equal(summary.boarded_tickets, 1);
    assert.equal(summary.cancelled_tickets, 1);
    assert.equal(summary.total_revenue_cop, 17500);
  });
});
