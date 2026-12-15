import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRescheduleRequestBody,
  evaluateTicketsForReschedule,
  extractTicketDepartureTime,
  filterActiveNonFinishedDispatches,
  filterEligibleRescheduleDispatches,
  isReschedulePrompt,
  normalizeActiveDispatches,
  RESCHEDULE_QUICK_PROMPT_ES,
  resolveUnifiedActiveDispatches,
} from './rescheduleLogic';
import type { DigitalTicket, DispatchRecord } from '../types/viacol';

const BASE_TICKET: DigitalTicket = {
  id: 'tkt-894201',
  ticket_code: 'VC-894201',
  dispatch_id: 'dsp-9021',
  route_id: 'route-c13-troncal',
  status: 'activo',
  issued_at: '2026-11-20T14:00:00Z',
  travel_date_label: 'Hoy · 14:30 COT',
  origin: 'Facatativá',
  origin_terminal: 'Terminal Facatativá',
  destination: 'Bogotá',
  destination_terminal: 'Portal Calle 13',
  duration_label: '1h 15m',
  seat_number: 14,
  seat_position_label: 'Pasillo B',
  plate: 'WNF-482',
  internal_number: '#104 Expreso',
  company: 'Expreso Sabana',
  passenger_name: 'David Morales',
  passenger_document: 'CC 1020485912',
  fare_cop: 8500,
  payment_method: 'nequi',
  payment_method_label: 'Nequi',
  payment_reference: 'PAY-NE-48210',
  qr_payload: '{"v":2,"code":"VC-894201","dispatch":"dsp-9021","seat":14,"plate":"WNF-482"}',
};

test('isReschedulePrompt detects all natural missed-bus and reschedule phrases without false positives', () => {
  const positives = [
    RESCHEDULE_QUICK_PROMPT_ES,
    'perdí mi bus',
    'Perdi mi bus de las 2',
    'no alcancé la flota',
    'me dejó el bus de las 3',
    'quiero cambiar horario',
    'necesito reprogramar tiquete',
    'cambiar de bus por favor',
    'Missed my bus / Change time',
    'reschedule my ticket',
  ];
  for (const phrase of positives) {
    assert.equal(isReschedulePrompt(phrase), true, `Expected reschedule match for: ${phrase}`);
  }

  const negatives = [
    '¿Cuánto falta para el próximo bus en Madrid?',
    '¿Cuánto cuesta el pasaje?',
    '¿Hay accidentes o trancón en la Calle 13?',
    '¿Cómo abordo el bus usando mi tiquete digital QR?',
  ];
  for (const phrase of negatives) {
    assert.equal(isReschedulePrompt(phrase), false, `Unexpected reschedule match for: ${phrase}`);
  }
});

test('evaluateTicketsForReschedule forbids boarded (usado), cancelled, and already-rescheduled tickets', () => {
  const tickets: DigitalTicket[] = [
    BASE_TICKET,
    { ...BASE_TICKET, id: 'tkt-used', ticket_code: 'VC-111111', status: 'usado' },
    { ...BASE_TICKET, id: 'tkt-cancel', ticket_code: 'VC-222222', status: 'cancelado' },
    {
      ...BASE_TICKET,
      id: 'tkt-reprog',
      ticket_code: 'VC-333333',
      status: 'activo',
      rescheduled: true,
      rescheduled_count: 1,
    },
  ];

  const evaluation = evaluateTicketsForReschedule(tickets);
  assert.equal(evaluation.eligibleTickets.length, 1);
  assert.equal(evaluation.eligibleTickets[0].ticket_code, 'VC-894201');
  assert.equal(evaluation.alreadyRescheduledTickets.length, 1);
  assert.equal(evaluation.alreadyRescheduledTickets[0].ticket_code, 'VC-333333');
  assert.equal(evaluation.boardedOrCancelledCount, 2);
});

test('filterEligibleRescheduleDispatches filters same corridor, active buses, open seats, and excludes missed bus', () => {
  const dispatches: DispatchRecord[] = normalizeActiveDispatches([
    {
      id: 'dsp-9021',
      route_id: 'route-c13-troncal',
      placa: 'WNF-482',
      hora_salida: '14:30',
      estado: 'en_transito',
      cupos_libres: 14,
      capacidad: 40,
    },
    {
      id: 'dsp-9020',
      route_id: 'route-c13-troncal',
      placa: 'SKL-904',
      hora_salida: '14:45',
      estado: 'en_transito',
      cupos_libres: 6,
      capacidad: 40,
      empresa: 'Cootransfaca',
    },
    {
      id: 'dsp-9019',
      route_id: 'route-c13-troncal',
      placa: 'TKN-312',
      hora_salida: '14:55',
      estado: 'en_transito',
      cupos_libres: 0,
      cupo_lleno: true,
      capacidad: 36,
    },
    {
      id: 'dsp-9022',
      route_id: 'route-c13-troncal',
      placa: 'UZZ-012',
      hora_salida: '15:05',
      estado: 'programado',
      cupos_libres: 28,
      capacidad: 40,
      empresa: 'Expreso Sabana',
    },
    {
      id: 'dsp-other-route',
      route_id: 'route-otra-99',
      placa: 'XYZ-999',
      hora_salida: '15:10',
      estado: 'programado',
      cupos_libres: 20,
      capacidad: 40,
    },
    {
      id: 'dsp-finished',
      route_id: 'route-c13-troncal',
      placa: 'SKZ-889',
      hora_salida: '13:10',
      estado: 'finalizado',
      cupos_libres: 10,
      capacidad: 40,
    },
  ]);

  const filtered = filterEligibleRescheduleDispatches(dispatches, BASE_TICKET, 'route-c13-troncal');
  assert.equal(filtered.length, 2);
  assert.deepEqual(
    filtered.map((d) => d.plate),
    ['SKL-904', 'UZZ-012']
  );
  assert.equal(extractTicketDepartureTime(BASE_TICKET), '14:30 COT');
});

test('buildRescheduleRequestBody produces exact PATCH payload contract', () => {
  const payload = buildRescheduleRequestBody(' dsp-9022 ', 22);
  assert.deepEqual(payload, {
    nuevo_dispatch_id: 'dsp-9022',
    nuevo_seat_number: 22,
  });
});

test('normalizeActiveDispatches supports { data } and { despachos } wrappers and accent/case-insensitive statuses', () => {
  const fromData = normalizeActiveDispatches({
    data: [
      {
        id: 'dsp-a1',
        vehicle_plate: 'DAC-509',
        company: 'Expreso Sabana',
        route_name: 'Facatativá - Portal Calle 13',
        estado: 'En tránsito',
        departure_time: '08:10',
        available_seats: 18,
        total_seats: 40,
      },
      {
        dispatch_id: 'dsp-a2',
        vehicle_plate: 'KLM-204',
        empresa: 'Cootransfaca',
        status: 'PRÓXIMO',
        hora_salida: '08:35',
        sillas_disponibles: 32,
        capacidad: 40,
      },
      {
        id: 'dsp-a3',
        vehicle_plate: 'XYZ-777',
        status: 'ACTIVO',
        available_seats: 25,
      },
    ],
  });

  assert.equal(fromData.length, 3);
  assert.equal(fromData[0].id, 'dsp-a1');
  assert.equal(fromData[0].plate, 'DAC-509');
  assert.equal(fromData[0].status, 'en_transito');
  assert.equal(fromData[0].line_name, 'Facatativá - Portal Calle 13');
  assert.equal(fromData[1].id, 'dsp-a2');
  assert.equal(fromData[1].status, 'programado');
  assert.equal(fromData[2].status, 'activo');

  const fromDespachos = normalizeActiveDispatches({
    despachos: [
      { id: 'dsp-b1', vehicle_plate: 'QWE-111', status: 'en_ruta', available_seats: 12 },
      { id: 'dsp-b2', vehicle_plate: 'RTY-222', status: 'programado', available_seats: 40 },
    ],
  });

  assert.equal(fromDespachos.length, 2);
  assert.deepEqual(
    fromDespachos.map((d) => [d.id, d.status]),
    [
      ['dsp-b1', 'en_ruta'],
      ['dsp-b2', 'programado'],
    ]
  );
});

test('normalizeActiveDispatches computes available_seats as (total - ocupadas) when occupied_seats or arrays are provided', () => {
  const dispatches = normalizeActiveDispatches([
    {
      id: 'dsp-occ-num',
      vehicle_plate: 'DAC-509',
      company: 'Expreso Sabana',
      status: 'en_ruta',
      departure_time: '09:10',
      occupied_seats: 12,
    },
    {
      dispatch_id: 'dsp-occ-arr',
      vehicle_plate: 'WNF-482',
      empresa: 'Cootransfaca',
      estado: 'en_transito',
      hora_salida: '09:25',
      asientos_ocupados: [1, 2, 3, 4, 5],
      capacidad: 40,
    },
    {
      id: 'dsp-occ-full',
      vehicle_plate: 'SKL-904',
      status: 'activo',
      ocupadas: 40,
      total_seats: 40,
    },
  ]);

  assert.equal(dispatches.length, 3);
  assert.equal(dispatches[0].available_seats, 28);
  assert.equal(dispatches[0].total_seats, 40);
  assert.equal(dispatches[1].id, 'dsp-occ-arr');
  assert.equal(dispatches[1].available_seats, 35);
  assert.equal(dispatches[2].available_seats, 0);
});

test('resolveUnifiedActiveDispatches falls back from /despachos/activos to /despachos and filters out finalizado/cancelado', async () => {
  const calls: string[] = [];
  const res = await resolveUnifiedActiveDispatches({
    fetchActivos: async () => {
      calls.push('activos');
      return [];
    },
    fetchAll: async () => {
      calls.push('all');
      return [
        { id: 'd-skl', vehicle_plate: 'SKL-904', driver_username: 'cond_1', status: 'En tránsito' },
        { dispatch_id: 'd-dac', placa: 'DAC509', driver_name: 'Carlos Ruiz' },
        { id: 'd-wnf', vehicle_plate: 'WNF-482', status: 'en_ruta' },
        { id: 'd-fin', vehicle_plate: 'FIN-001', status: 'finalizado' },
        { id: 'd-can', vehicle_plate: 'CAN-002', status: 'cancelado' },
      ];
    },
    fetchFrequencies: async () => {
      calls.push('freq');
      return { dispatches: [] };
    },
  });

  assert.deepEqual(calls, ['activos', 'all']);
  assert.equal(res.anyLiveSucceeded, true);
  assert.deepEqual(
    res.dispatches.map((d) => [d.id, d.vehicle_plate, d.driver_name, d.status]),
    [
      ['d-skl', 'SKL-904', 'cond_1', 'en_transito'],
      ['d-dac', 'DAC509', 'Carlos Ruiz', 'en_transito'],
      ['d-wnf', 'WNF-482', 'Conductor asignado', 'en_ruta'],
    ]
  );
});

test('resolveUnifiedActiveDispatches falls back to frequencies when activos & all fail or return empty', async () => {
  const calls: string[] = [];
  const res = await resolveUnifiedActiveDispatches({
    fetchActivos: async () => {
      calls.push('activos');
      throw new Error('404 Not Found');
    },
    fetchAll: async () => {
      calls.push('all');
      throw new Error('404 Not Found');
    },
    fetchFrequencies: async () => {
      calls.push('freq');
      return {
        dispatches: [
          { id: 'f-1', placa: 'SKL-904', status: 'En tránsito' },
          { id: 'f-2', placa: 'OLD-999', status: 'finalizado' },
        ],
      };
    },
  });

  assert.deepEqual(calls, ['activos', 'all', 'freq']);
  assert.equal(res.anyLiveSucceeded, true);
  assert.equal(res.dispatches.length, 1);
  assert.equal(res.dispatches[0].plate, 'SKL-904');
  assert.equal(filterActiveNonFinishedDispatches(res.dispatches).length, 1);
});



