import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMinutesToHHMM,
  buildInterleavedSchedule,
  collectOfficialStopsByCity,
  formatBoardingPolicyLabel,
  MASTER_ROUTES_CATALOG,
  ROUTE_ID_CALLE_13,
  ROUTE_ID_CALLE_80,
  ROUTE_ID_VARIANTE,
} from './routeGeometry';

test('MASTER_ROUTES_CATALOG defines 3 independent corridors with distinct polylines, colors, and official stops', () => {
  assert.equal(MASTER_ROUTES_CATALOG.length, 3);
  const ids = MASTER_ROUTES_CATALOG.map((r) => r.id);
  assert.deepEqual(ids, [ROUTE_ID_CALLE_13, ROUTE_ID_CALLE_80, ROUTE_ID_VARIANTE]);

  const colors = new Set(MASTER_ROUTES_CATALOG.map((r) => r.route_color));
  assert.equal(colors.size, 3);

  for (const route of MASTER_ROUTES_CATALOG) {
    assert.ok(route.polyline.length >= 15, `Route ${route.id} should have high-res road polyline`);
    assert.ok(route.stops.length >= 5, `Route ${route.id} should have detailed stops`);
    assert.ok(route.fleet_company && route.fleet_company.length > 0);
  }
});

test('collectOfficialStopsByCity covers Facatativá, Madrid, Mosquera, Funza, and Bogotá portals with policies', () => {
  const byCity = collectOfficialStopsByCity(MASTER_ROUTES_CATALOG);
  const cities = byCity.map((c) => c.municipality);

  assert.equal(cities.includes('Facatativá'), true);
  assert.equal(cities.includes('Madrid'), true);
  assert.equal(cities.includes('Mosquera'), true);
  assert.equal(cities.includes('Funza'), true);
  assert.equal(cities.includes('Bogotá D.C.'), true);

  const bogotaStops = byCity.find((c) => c.municipality === 'Bogotá D.C.')?.stops || [];
  assert.equal(bogotaStops.some((s) => s.name.includes('Portal Calle 13')), true);
  assert.equal(bogotaStops.some((s) => s.name.includes('Portal 80')), true);

  assert.equal(formatBoardingPolicyLabel('solo_subida'), 'Solo subida');
  assert.equal(formatBoardingPolicyLabel('subida_y_bajada'), 'Subida y bajada');
  assert.equal(formatBoardingPolicyLabel('solo_bajada'), 'Solo bajada');
});

test('buildInterleavedSchedule alternates fleets without consecutive duplicate companies and computes valid times', () => {
  const schedule = buildInterleavedSchedule(
    {
      shift_start: '05:30',
      shift_end: '21:30',
      interval_minutes: 8,
      corridor_mode: 'intercalado',
    },
    MASTER_ROUTES_CATALOG,
    ['WNF-482', 'DAC509', 'SKL-904'],
    9
  );

  assert.equal(schedule.length, 9);
  assert.equal(schedule[0].departure_time, '05:30');
  assert.equal(schedule[1].departure_time, '05:38');
  assert.equal(schedule[2].departure_time, '05:46');
  assert.equal(schedule[0].assigned_plate, 'WNF-482');

  for (let i = 1; i < schedule.length; i++) {
    assert.notEqual(
      schedule[i].company,
      schedule[i - 1].company,
      `Interleaved schedule slot ${i} must not duplicate previous company`
    );
    assert.notEqual(schedule[i].route_id, schedule[i - 1].route_id);
  }

  assert.equal(addMinutesToHHMM('07:45', 72), '08:57');
  assert.equal(addMinutesToHHMM('23:30', 45), '00:15');
});
