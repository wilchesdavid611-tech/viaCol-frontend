import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBusSeatMatrix,
  calculateStopEtaMinutes,
  createTicketQrPayload,
  enqueueOfflineTelemetry,
  evaluateHeadway,
  evaluateRouteDeviation,
  evaluateTelemetryStatus,
  formatCOP,
  haversineDistanceMeters,
  headingToCardinal,
  interpolateAlongPolyline,
} from './transitLogic';

test('haversineDistanceMeters computes realistic distance between Facatativá and Mosquera', () => {
  const faca = { lat: 4.8136, lng: -74.3545 };
  const mosquera = { lat: 4.7059, lng: -74.2302 };
  const distKm = haversineDistanceMeters(faca, mosquera) / 1000;
  assert.ok(distKm > 16 && distKm < 21, `Expected ~18.2km, got ${distKm}`);
});

test('evaluateRouteDeviation flags deviations strictly over 200m', () => {
  const polyline = [
    { lat: 4.706, lng: -74.230 },
    { lat: 4.685, lng: -74.165 },
  ];
  const onRoute = evaluateRouteDeviation({ lat: 4.706, lng: -74.230 }, polyline);
  assert.equal(onRoute.isDeviated, false);
  assert.ok(onRoute.distanceMeters < 10);

  // Offset by ~0.003 deg lat (~333m)
  const offRoute = evaluateRouteDeviation({ lat: 4.709, lng: -74.230 }, polyline);
  assert.equal(offRoute.isDeviated, true);
  assert.ok(offRoute.distanceMeters > 200);
});

test('evaluateTelemetryStatus flags >45s attenuation and >=3min delay', () => {
  assert.deepEqual(evaluateTelemetryStatus(12, 0), {
    signalAttenuated: false,
    lastReportMinutes: 1,
    delayWarning: false,
  });
  assert.deepEqual(evaluateTelemetryStatus(95, 210), {
    signalAttenuated: true,
    lastReportMinutes: 2,
    delayWarning: true,
  });
});

test('evaluateHeadway warns when interval is below 5 minutes (300s)', () => {
  const warned = evaluateHeadway(220); // 3m 40s
  assert.equal(warned.headwayWarning, true);
  assert.equal(warned.recommendedWaitSeconds, 80);
  assert.equal(warned.formattedElapsed, '3m 40s');
  assert.equal(warned.formattedWait, '1m 20s');

  const clear = evaluateHeadway(360);
  assert.equal(clear.headwayWarning, false);
  assert.equal(clear.recommendedWaitSeconds, 0);
});

test('buildBusSeatMatrix creates 40 seats with accurate window/aisle labels and occupancy', () => {
  const seats = buildBusSeatMatrix(40, [10, 11, 14]);
  assert.equal(seats.length, 40);
  assert.equal(seats[0].code, 'A1');
  assert.equal(seats[0].position_label, 'Ventana A');
  assert.equal(seats[13].seat_number, 14);
  assert.equal(seats[13].status, 'ocupada');
  assert.equal(seats[14].status, 'disponible');
});

test('enqueueOfflineTelemetry caps offline buffer at 100 points per FRNF-002', () => {
  let queue: Array<{
    dispatch_id: string;
    lat: number;
    lng: number;
    speed_kmh: number;
    heading: number;
    timestamp: string;
    accuracy_m: number;
  }> = [];
  for (let i = 0; i < 115; i++) {
    queue = enqueueOfflineTelemetry(queue, {
      dispatch_id: 'dsp-1',
      lat: 4.7 + i * 0.0001,
      lng: -74.2,
      speed_kmh: 45,
      heading: 120,
      timestamp: `2026-11-19T10:00:${i}`,
      accuracy_m: 3.2,
    });
  }
  assert.equal(queue.length, 100);
  assert.equal(queue[0].timestamp, '2026-11-19T10:00:15');
  assert.equal(queue[99].timestamp, '2026-11-19T10:00:114');
});

test('formatCOP, createTicketQrPayload, ETA, and polyline interpolation work accurately', () => {
  assert.equal(formatCOP(8500), '$8.500 COP');
  assert.equal(formatCOP(12500), '$12.500 COP');

  const payload = JSON.parse(
    createTicketQrPayload({
      ticketCode: 'VC-894201',
      dispatchId: 'dsp-104',
      seatNumber: 14,
      plate: 'WNF-482',
      passengerDocument: '1020485912',
    })
  );
  assert.equal(payload.code, 'VC-894201');
  assert.equal(payload.seat, 14);

  const etaNormal = calculateStopEtaMinutes(
    { lat: 4.73, lng: -74.26, speed_kmh: 48, delay_warning: false },
    { lat: 4.706, lng: -74.23 }
  );
  const etaDelayed = calculateStopEtaMinutes(
    { lat: 4.73, lng: -74.26, speed_kmh: 48, delay_warning: true },
    { lat: 4.706, lng: -74.23 }
  );
  assert.equal(etaDelayed - etaNormal, 4);

  const mid = interpolateAlongPolyline(
    [
      { lat: 4.8, lng: -74.3 },
      { lat: 4.7, lng: -74.2 },
    ],
    0.5
  );
  assert.ok(Math.abs(mid.lat - 4.75) < 0.0001);
  assert.equal(headingToCardinal(mid.heading), 'SE');
});
