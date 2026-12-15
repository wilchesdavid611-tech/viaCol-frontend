import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canResolveRoadAlert,
  extractTicketCodeFromQr,
  formatCountdownMMSS,
  normalizeDigitalTicket,
  normalizePaymentMethods,
  normalizeSeatMapResponse,
  normalizeSeatStatus,
  normalizeVehicle,
  reconcileStopEtaBusWithSeats,
} from './fastapiAdapters';

test('normalizeSeatStatus handles Spanish and English seat statuses', () => {
  assert.equal(normalizeSeatStatus('disponible'), 'disponible');
  assert.equal(normalizeSeatStatus('bloqueado'), 'bloqueado');
  assert.equal(normalizeSeatStatus('locked'), 'bloqueado');
  assert.equal(normalizeSeatStatus('ocupado'), 'ocupada');
  assert.equal(normalizeSeatStatus('ocupada'), 'ocupada');
  assert.equal(normalizeSeatStatus('vendido'), 'ocupada');
});

test('formatCountdownMMSS formats 5-minute seat lock countdown cleanly', () => {
  assert.equal(formatCountdownMMSS(300), '05:00');
  assert.equal(formatCountdownMMSS(299), '04:59');
  assert.equal(formatCountdownMMSS(9), '00:09');
  assert.equal(formatCountdownMMSS(0), '00:00');
  assert.equal(formatCountdownMMSS(-5), '00:00');
});

test('normalizeSeatMapResponse supports price_cop and bloqueado seats', () => {
  const res = normalizeSeatMapResponse(
    {
      dispatch_id: 'dsp-500',
      placa: 'ABC-123',
      price_cop: 9500,
      seats: [
        { seat_number: 1, status: 'disponible' },
        { seat_number: 2, status: 'bloqueado', locked_until: '2026-11-19T18:05:00Z' },
        { seat_number: 3, status: 'ocupado' },
      ],
    },
    'dsp-500'
  );

  assert.equal(res.plate, 'ABC-123');
  assert.equal(res.fare_cop, 9500);
  assert.equal(res.available_seats, 1);
  assert.equal(res.is_full, false);
  assert.equal(res.seats[1].status, 'bloqueado');
  assert.equal(res.seats[2].status, 'ocupada');
});

test('normalizeSeatMapResponse parses direct seat arrays and occupied_seats / asientos_ocupados formats with busFallback', () => {
  const fromArray = normalizeSeatMapResponse(
    [
      { seat_number: 1, occupied: true },
      { seat_number: 2, occupied: false },
      { numero_silla: 3, ocupada: true },
      { seat_number: 4, disponible: true },
    ],
    '77',
    { plate: 'VCL-777', company: 'Flota Sabana Real', fare_cop: 9000 }
  );

  assert.equal(fromArray.dispatch_id, '77');
  assert.equal(fromArray.plate, 'VCL-777');
  assert.equal(fromArray.company, 'Flota Sabana Real');
  assert.equal(fromArray.total_seats, 4);
  assert.equal(fromArray.available_seats, 2);
  assert.equal(fromArray.seats[0].status, 'ocupada');
  assert.equal(fromArray.seats[1].status, 'disponible');
  assert.equal(fromArray.seats[2].status, 'ocupada');
  assert.equal(fromArray.seats[3].status, 'disponible');

  const fromOccupiedList = normalizeSeatMapResponse(
    {
      total_seats: 20,
      occupied_seats: [1, 5, 10],
    },
    '88',
    { plate: 'KLM-888', company: 'Expreso Cundinamarca' }
  );

  assert.equal(fromOccupiedList.plate, 'KLM-888');
  assert.equal(fromOccupiedList.total_seats, 20);
  assert.equal(fromOccupiedList.available_seats, 17);
  assert.equal(fromOccupiedList.seats[0].status, 'ocupada');
  assert.equal(fromOccupiedList.seats[1].status, 'disponible');
  assert.equal(fromOccupiedList.seats[4].status, 'ocupada');

  const fromSpanishOccupied = normalizeSeatMapResponse(
    {
      capacidad: 16,
      asientos_ocupados: [3, 7],
      vehiculo_placa: 'XYZ-321',
    },
    '99'
  );

  assert.equal(fromSpanishOccupied.plate, 'XYZ-321');
  assert.equal(fromSpanishOccupied.total_seats, 16);
  assert.equal(fromSpanishOccupied.available_seats, 14);
  assert.equal(fromSpanishOccupied.seats[2].status, 'ocupada');
  assert.equal(fromSpanishOccupied.seats[6].status, 'ocupada');
});

test('reconcileStopEtaBusWithSeats prevents CUPO LLENO / available seats contradiction', () => {
  const rawBus = {
    dispatch_id: 'dsp-9019',
    plate: 'TKN-312',
    internal_number: '#42',
    company: 'Flota San Vicente',
    service_type: 'Expreso',
    eta_minutes: 10,
    available_seats: 6, // stale mismatch!
    total_seats: 36,
    fare_cop: 8500,
    is_full: true,
    delay_warning: false,
    signal_attenuated: false,
    status_label: 'En tránsito',
  };

  const reconciledFull = reconcileStopEtaBusWithSeats(rawBus, {
    available_seats: 0,
    total_seats: 36,
    is_full: true,
    fare_cop: 8500,
  });
  assert.equal(reconciledFull.is_full, true);
  assert.equal(reconciledFull.available_seats, 0);
  assert.equal(reconciledFull.status_label, 'Cupo lleno');

  const reconciledOpen = reconcileStopEtaBusWithSeats(rawBus, {
    available_seats: 8,
    total_seats: 36,
    is_full: false,
    fare_cop: 9000,
  });
  assert.equal(reconciledOpen.is_full, false);
  assert.equal(reconciledOpen.available_seats, 8);
  assert.equal(reconciledOpen.fare_cop, 9000);
});

test('extractTicketCodeFromQr parses both raw codes and JSON QR payloads', () => {
  assert.equal(extractTicketCodeFromQr('vc-912345'), 'VC-912345');
  assert.equal(
    extractTicketCodeFromQr('{"v":2,"code":"VC-778899","dispatch":"dsp-9021","seat":14}'),
    'VC-778899'
  );
  assert.equal(extractTicketCodeFromQr('  Tiquete VC-102030 válido  '), 'VC-102030');
});

test('canResolveRoadAlert enforces RBAC for conductor, despachador, and admin only', () => {
  assert.equal(canResolveRoadAlert('conductor'), true);
  assert.equal(canResolveRoadAlert('despachador'), true);
  assert.equal(canResolveRoadAlert('admin'), true);
  assert.equal(canResolveRoadAlert('pasajero_registrado'), false);
  assert.equal(canResolveRoadAlert('invitado'), false);
  assert.equal(canResolveRoadAlert(null), false);
});

test('normalizePaymentMethods, normalizeDigitalTicket, and normalizeVehicle handle Spanish FastAPI fields', () => {
  const methods = normalizePaymentMethods(['nequi', { codigo: 'pse', nombre: 'PSE Bancos' }]);
  assert.equal(methods.length, 2);
  assert.equal(methods[0].name, 'Nequi');
  assert.equal(methods[1].name, 'PSE Bancos');

  const ticket = normalizeDigitalTicket({
    ticket_code: 'VC-555111',
    estado: 'cancelado',
    nombre_pasajero: 'Laura Rojas',
    cedula: '1019884512',
    numero_silla: 8,
    placa: 'WNF-482',
    price_cop: 8500,
  });
  assert.equal(ticket.ticket_code, 'VC-555111');
  assert.equal(ticket.status, 'cancelado');
  assert.equal(ticket.passenger_name, 'Laura Rojas');
  assert.equal(ticket.seat_number, 8);

  const vehicle = normalizeVehicle({
    placa: 'vcl-990',
    numero_interno: '#115',
    capacidad: 40,
    empresa: 'Expreso Sabana',
    tarifa_cop: 9200,
    estado: 'mantenimiento',
  });
  assert.equal(vehicle.plate, 'VCL-990');
  assert.equal(vehicle.fare_cop, 9200);
  assert.equal(vehicle.status, 'mantenimiento');
});
