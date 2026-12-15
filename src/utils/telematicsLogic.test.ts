import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CorridorStop, DigitalTicket, LiveBus, TelemetryPoint } from '../types/viacol';
import {
  buildWhatsAppTripShareText,
  calculateSegmentFare,
  detectOperationalTelemetryAlerts,
  detectStopGeofenceEntry,
  evaluateDropoffAlarm,
  loadOfflineTelemetryQueue,
  saveOfflineTelemetryQueue,
} from './telematicsLogic';

const SAMPLE_STOPS: CorridorStop[] = [
  {
    id: 'STOP-FACA-01',
    code: 'STOP-FACA-01',
    name: 'Terminal Facatativá',
    municipality: 'Facatativá',
    direction_label: 'Sentido Bogotá',
    flow_status: 'Flujo Normal',
    lat: 4.8136,
    lng: -74.3545,
    order: 1,
    km_from_start: 0,
  },
  {
    id: 'STOP-CART-01',
    code: 'STOP-CART-01',
    name: 'Cartagenita',
    municipality: 'Facatativá',
    direction_label: 'Sentido Bogotá',
    flow_status: 'Flujo Normal',
    lat: 4.7892,
    lng: -74.3248,
    order: 2,
    km_from_start: 4.4,
  },
  {
    id: 'STOP-MADR-01',
    code: 'STOP-MADR-01',
    name: 'Madrid Parque Central',
    municipality: 'Madrid',
    direction_label: 'Sentido Bogotá',
    flow_status: 'Flujo Normal',
    lat: 4.7324,
    lng: -74.2642,
    order: 3,
    km_from_start: 13.8,
  },
  {
    id: 'STOP-BOG-C13',
    code: 'STOP-BOG-C13',
    name: 'Portal Calle 13',
    municipality: 'Bogotá D.C.',
    direction_label: 'Destino',
    flow_status: 'Tráfico Moderado',
    lat: 4.6662,
    lng: -74.1462,
    order: 6,
    km_from_start: 34.5,
  },
];

describe('Segment Fare Calculation (Facatativá – Calle 13)', () => {
  it('computes lower fare for short hops and full base fare for entire corridor', () => {
    const shortHop = calculateSegmentFare(SAMPLE_STOPS[0], SAMPLE_STOPS[1], 8500);
    const fullCorridor = calculateSegmentFare(SAMPLE_STOPS[0], SAMPLE_STOPS[3], 8500);

    assert.equal(fullCorridor.fareCop, 8500);
    assert.ok(shortHop.fareCop >= 3800 && shortHop.fareCop < 5000);
    assert.ok(shortHop.fareCop < fullCorridor.fareCop);
    assert.equal(shortHop.fareCop % 100, 0);
  });
});

describe('Automatic 100m Driver Geofencing', () => {
  it('detects entry within 100m of an unvisited official stop and ignores visited ones', () => {
    // ~33m from Madrid Parque Central
    const nearMadrid = { lat: 4.7326, lng: -74.2643 };
    const match = detectStopGeofenceEntry(nearMadrid, SAMPLE_STOPS, ['STOP-FACA-01'], 100);
    assert.ok(match);
    assert.equal(match.stop.id, 'STOP-MADR-01');
    assert.ok(match.distanceMeters <= 100);

    // Once visited, should not re-trigger
    const afterVisit = detectStopGeofenceEntry(
      nearMadrid,
      SAMPLE_STOPS,
      ['STOP-FACA-01', 'STOP-MADR-01'],
      100
    );
    assert.equal(afterVisit, null);
  });
});

describe('Passenger Drop-Off Alarm (500m)', () => {
  it('triggers within 500m of destination stop and stays idle beyond 500m', () => {
    const dest = SAMPLE_STOPS[3];
    const farAway = evaluateDropoffAlarm({ lat: 4.7059, lng: -74.2302 }, dest, 500);
    assert.equal(farAway.shouldTrigger, false);
    assert.ok(farAway.distanceMeters > 500);
    assert.match(farAway.formattedDistance, /km/);

    const approaching = evaluateDropoffAlarm({ lat: 4.6675, lng: -74.1475 }, dest, 500);
    assert.equal(approaching.shouldTrigger, true);
    assert.ok(approaching.distanceMeters <= 500);
    assert.match(approaching.formattedDistance, /m/);
  });
});

describe('Operational Control Telemetry Alerts (Overspeed > 80 & Tortugueo < 5 km/h >= 3 min)', () => {
  const makeBus = (overrides: Partial<LiveBus>): LiveBus => ({
    dispatch_id: 'dsp-test-1',
    route_id: 'route-c13-troncal',
    vehicle_id: 'veh-104',
    plate: 'WNF-482',
    internal_number: '#104',
    company: 'Flota Sabana S.A.',
    driver_name: 'Carlos Gómez',
    service_type: 'Directo',
    line_name: 'Línea Diamante',
    lat: 4.715, // midway, > 1km away from any official stop
    lng: -74.245,
    speed_kmh: 52,
    heading: 120,
    available_seats: 12,
    total_seats: 40,
    fare_cop: 8500,
    is_full: false,
    is_deviated: false,
    deviation_meters: 10,
    signal_attenuated: false,
    delay_warning: false,
    last_report_seconds_ago: 4,
    stationary_seconds: 0,
    departure_time: '07:00',
    estimated_arrival_time: '07:55',
    next_stop_id: 'STOP-MOSQ-01',
    next_stop_name: 'Mosquera Glorieta',
    route_progress: 0.45,
    status_label: 'En Ruta',
    ...overrides,
  });

  it('flags overspeed (> 80 km/h) and prolonged dwell (< 5 km/h for >= 3 min outside stops)', () => {
    const now = 1_700_000_000_000;
    const fastBus = makeBus({ dispatch_id: 'dsp-fast', plate: 'SPD-999', speed_kmh: 88 });
    const stuckBus = makeBus({ dispatch_id: 'dsp-slow', plate: 'SLW-111', speed_kmh: 2 });
    const stoppedAtTerminal = makeBus({
      dispatch_id: 'dsp-stop',
      plate: 'OKB-222',
      speed_kmh: 0,
      lat: SAMPLE_STOPS[0].lat,
      lng: SAMPLE_STOPS[0].lng,
    });

    const tracker = {
      'dsp-slow': { slowSinceMs: now - 200_000 }, // 200s (> 3 min)
      'dsp-stop': { slowSinceMs: now - 300_000 },
    };

    const { alerts } = detectOperationalTelemetryAlerts(
      [fastBus, stuckBus, stoppedAtTerminal],
      SAMPLE_STOPS,
      tracker,
      now
    );

    assert.equal(alerts.length, 2);
    assert.equal(alerts.find((a) => a.plate === 'SPD-999')?.kind, 'overspeed');
    assert.equal(alerts.find((a) => a.plate === 'SLW-111')?.kind, 'dwell_tortugueo');
    assert.equal(alerts.find((a) => a.plate === 'OKB-222'), undefined);
  });
});

describe('WhatsApp Share Text & Offline Telemetry Storage', () => {
  it('formats safety share text with plate, route, time, and destination', () => {
    const ticket: DigitalTicket = {
      id: 'tkt-1',
      ticket_code: 'VC-889201',
      dispatch_id: 'dsp-1',
      plate: 'WNF-482',
      internal_number: '#104',
      company: 'Flota Sabana S.A.',
      origin: 'Terminal Facatativá',
      origin_terminal: 'Terminal Facatativá',
      destination: 'Portal Calle 13',
      destination_terminal: 'Portal Calle 13',
      duration_label: '55 min',
      seat_number: 14,
      seat_position_label: 'Ventana',
      passenger_name: 'Camila Rodríguez',
      passenger_document: 'C.C. 1012345678',
      fare_cop: 8500,
      payment_method: 'nequi',
      payment_method_label: 'Nequi',
      payment_reference: '3124589021',
      status: 'activo',
      qr_payload: 'VIACOL:VC-889201',
      issued_at: new Date().toISOString(),
      travel_date_label: 'Hoy · 07:30 AM',
    };

    const text = buildWhatsAppTripShareText(ticket);
    assert.match(text, /WNF-482/);
    assert.match(text, /Terminal Facatativá/);
    assert.match(text, /Portal Calle 13/);
    assert.match(text, /Hoy · 07:30 AM/);
  });

  it('persists and restores offline telemetry queue safely', () => {
    const mem = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };

    const pts: TelemetryPoint[] = [
      {
        dispatch_id: 'dsp-1',
        lat: 4.71,
        lng: -74.24,
        speed_kmh: 44,
        heading: 110,
        timestamp: new Date().toISOString(),
        accuracy_m: 3.5,
      },
    ];

    saveOfflineTelemetryQueue(pts, fakeStorage);
    const restored = loadOfflineTelemetryQueue(fakeStorage);
    assert.equal(restored.length, 1);
    assert.equal(restored[0].speed_kmh, 44);

    saveOfflineTelemetryQueue([], fakeStorage);
    assert.equal(loadOfflineTelemetryQueue(fakeStorage).length, 0);
  });
});
