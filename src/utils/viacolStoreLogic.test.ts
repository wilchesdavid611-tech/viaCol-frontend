import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPassengerAlightingEvent,
  applyPassengerBoardingEvent,
  buildSeatMapFromSharedBus,
  buildSharedDigitalTicket,
  cloneDefaultBoardingLogs,
  cloneDefaultSharedDispatches,
  computeEnhancedAdminMetrics,
  createApprovedPreopChecklist,
  createEmptyPreopChecklist,
  DEFAULT_SHARED_DISPATCHES,
  formatTicketSeatsSummary,
  generateUniqueTicketCode,
  getTicketSeatsList,
  markSeatOccupiedInDispatches,
  markSeatsOccupiedInDispatches,
  mergeRemoteDispatchesIntoStore,
  mergeRemoteTicketsIntoStore,
  prependDispatchedBus,
  releaseSeatInDispatches,
  releaseSeatsInDispatches,
  sharedBusToCorridorItem,
  validatePreopChecklist,
} from './viacolStoreLogic';

test('DEFAULT_SHARED_DISPATCHES initializes 3 independent multi-corridor buses with 40 seats, stop events & driver planillas', () => {
  assert.equal(DEFAULT_SHARED_DISPATCHES.length, 3);

  const [wnf, dac, skl] = DEFAULT_SHARED_DISPATCHES;
  assert.equal(wnf.plate, 'WNF-482');
  assert.equal(wnf.company, 'Flota Sabana S.A.');
  assert.equal(wnf.driver_name, 'Carlos Méndez');
  assert.equal(wnf.status_label, 'En tránsito');
  assert.deepEqual(wnf.occupied_seats, [1, 2, 5, 6, 10, 14]);
  assert.equal(sharedBusToCorridorItem(wnf).available_seats, 34);
  assert.ok(wnf.stop_events && wnf.stop_events.length >= 2);
  assert.equal(wnf.driver_planilla?.validation_status, 'Validada');

  assert.equal(dac.plate, 'DAC509');
  assert.equal(dac.company, 'Expreso Cundinamarca');
  assert.equal(dac.driver_name, 'Luis Petro');
  assert.equal(dac.status_label, 'En ruta');
  assert.deepEqual(dac.occupied_seats, [3, 4, 8, 12]);
  assert.equal(sharedBusToCorridorItem(dac).available_seats, 36);
  assert.notEqual(dac.route_id, wnf.route_id);

  assert.equal(skl.plate, 'SKL-904');
  assert.equal(skl.company, 'Cootransfaca Ltda.');
  assert.equal(skl.driver_name, 'Eduardo Forero');
  assert.equal(skl.status_label, 'En tránsito (Variante)');
  assert.equal(skl.is_alternate_route, true);
  assert.deepEqual(skl.occupied_seats, [1, 4, 7, 9, 15, 18, 22]);
  assert.equal(sharedBusToCorridorItem(skl).available_seats, 33);
  assert.notEqual(skl.route_id, wnf.route_id);
  assert.notEqual(skl.route_id, dac.route_id);
});

test('mergeRemoteDispatchesIntoStore never deletes local buses when backend returns []', () => {
  const local = cloneDefaultSharedDispatches();
  const merged = mergeRemoteDispatchesIntoStore(local, []);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((b) => b.plate),
    ['WNF-482', 'DAC509', 'SKL-904']
  );
});

test('mergeRemoteDispatchesIntoStore merges new active backend bus while preserving local occupied seats and ignoring finalizado', () => {
  const local = markSeatOccupiedInDispatches(cloneDefaultSharedDispatches(), 'dsp-wnf-482', 20);
  const merged = mergeRemoteDispatchesIntoStore(local, [
    {
      id: 'srv-wnf',
      dispatch_code: 'DSP-WNF-SRV',
      route_id: 'route-c13-troncal',
      line_name: 'Facatativá – Portal Calle 13',
      vehicle_id: 'veh-1',
      plate: 'WNF-482',
      internal_number: '#482',
      company: 'Flota Sabana S.A.',
      driver_id: 'drv-1',
      driver_name: 'Carlos Méndez',
      modality: 'inmediata',
      departure_time: '08:05',
      created_at: '2026-01-01T08:05:00Z',
      status: 'en_ruta',
      location_status: 'En ruta',
      minutes_since_last: 6,
      seconds_since_last: 360,
      headway_warning: false,
    },
    {
      id: 'srv-new',
      dispatch_code: 'DSP-XYZ777',
      route_id: 'route-c13-troncal',
      line_name: 'Facatativá – Portal Calle 13',
      vehicle_id: 'veh-9',
      plate: 'XYZ-777',
      internal_number: '#777',
      company: 'Rápido Occidente',
      driver_id: 'drv-9',
      driver_name: 'Pedro Ruiz',
      modality: 'inmediata',
      departure_time: '08:25',
      created_at: '2026-01-01T08:25:00Z',
      status: 'activo',
      location_status: 'En tránsito',
      minutes_since_last: 7,
      seconds_since_last: 420,
      headway_warning: false,
      available_seats: 38,
      total_seats: 40,
    },
    {
      id: 'srv-closed',
      dispatch_code: 'DSP-FIN',
      route_id: 'route-c13-troncal',
      line_name: 'Facatativá – Portal Calle 13',
      vehicle_id: 'veh-8',
      plate: 'FIN-001',
      internal_number: '#001',
      company: 'Test',
      driver_id: 'drv-8',
      driver_name: 'Closed',
      modality: 'inmediata',
      departure_time: '06:00',
      created_at: '2026-01-01T06:00:00Z',
      status: 'finalizado',
      location_status: 'Finalizado',
      minutes_since_last: 10,
      seconds_since_last: 600,
      headway_warning: false,
    },
  ]);

  assert.equal(merged.length, 4);
  assert.equal(merged.some((b) => b.plate === 'FIN-001'), false);
  const wnf = merged.find((b) => b.plate === 'WNF-482');
  assert.ok(wnf);
  assert.equal(wnf.dispatch_id, 'srv-wnf');
  assert.equal(wnf.occupied_seats.includes(20), true);
  assert.equal(merged[0].plate, 'XYZ-777');
});

test('prependDispatchedBus immediately adds new bus with 40 free seats and digital driver planilla', () => {
  const initial = cloneDefaultSharedDispatches();
  const { nextDispatches, created } = prependDispatchedBus(initial, {
    plate: 'KLM-321',
    company: 'Cootransfaca',
    driver_name: 'Jorge Díaz',
    modality: 'inmediata',
    preop_checklist: createApprovedPreopChecklist('Despachador'),
  });

  assert.equal(nextDispatches.length, 4);
  assert.equal(nextDispatches[0].plate, 'KLM-321');
  assert.deepEqual(created.occupied_seats, []);
  assert.equal(created.driver_planilla?.plate, 'KLM-321');
  assert.equal(created.driver_planilla?.preop_approved, true);
  const seatMap = buildSeatMapFromSharedBus(created);
  assert.equal(seatMap.seats.length, 40);
  assert.equal(seatMap.available_seats, 40);
});

test('buildSeatMapFromSharedBus + markSeatOccupied + releaseSeat stay 100% consistent', () => {
  const initial = cloneDefaultSharedDispatches();
  const afterBuy = markSeatOccupiedInDispatches(initial, 'dsp-dac-509', 17);
  const dac = afterBuy.find((b) => b.plate === 'DAC509')!;
  const seatMap = buildSeatMapFromSharedBus(dac);

  assert.equal(seatMap.seats.length, 40);
  assert.equal(seatMap.available_seats, 35);
  assert.equal(seatMap.seats.find((s) => s.seat_number === 17)?.status, 'ocupada');
  assert.equal(seatMap.seats.find((s) => s.seat_number === 18)?.status, 'disponible');

  const afterCancel = releaseSeatInDispatches(afterBuy, 'dsp-dac-509', 17);
  const dacAfter = afterCancel.find((b) => b.plate === 'DAC509')!;
  assert.equal(buildSeatMapFromSharedBus(dacAfter).available_seats, 36);
});

test('multi-seat purchase issues 1 SINGLE consolidated QR backing all seats and cancellation frees all seats', () => {
  const dispatches = cloneDefaultSharedDispatches();
  const selectedSeats = [7, 8, 9];
  const afterOccupy = markSeatsOccupiedInDispatches(dispatches, 'dsp-wnf-482', selectedSeats);

  const wnfAfterBuy = afterOccupy.find((b) => b.plate === 'WNF-482')!;
  for (const s of selectedSeats) {
    assert.equal(wnfAfterBuy.occupied_seats.includes(s), true);
  }
  assert.equal(buildSeatMapFromSharedBus(wnfAfterBuy).available_seats, 31);

  const ticket = buildSharedDigitalTicket(
    wnfAfterBuy,
    {
      dispatch_id: 'dsp-wnf-482',
      seat_number: 7,
      seat_numbers: selectedSeats,
      passenger_name: 'Camila Torres',
      passenger_document: '1019220331',
      payment_method: 'nequi',
      origin_stop: 'Facatativá Terminal',
      destination_stop: 'Portal Calle 13',
      fare_cop: 25500,
    },
    []
  );

  assert.deepEqual(getTicketSeatsList(ticket), [7, 8, 9]);
  assert.equal(ticket.seat_number, 7);
  assert.equal(ticket.fare_cop, 25500);
  assert.match(ticket.qr_payload, /SILLAS-7,8,9/);
  assert.equal(formatTicketSeatsSummary(ticket), 'Sillas: 7, 8, 9');

  const afterRelease = releaseSeatsInDispatches(afterOccupy, 'dsp-wnf-482', getTicketSeatsList(ticket));
  const wnfAfterCancel = afterRelease.find((b) => b.plate === 'WNF-482')!;
  for (const s of selectedSeats) {
    assert.equal(wnfAfterCancel.occupied_seats.includes(s), false);
  }
  assert.equal(buildSeatMapFromSharedBus(wnfAfterCancel).available_seats, 34);
});

test('validatePreopChecklist enforces all 7 mandatory vehicle readiness items before dispatch', () => {
  const empty = createEmptyPreopChecklist();
  const emptyCheck = validatePreopChecklist(empty);
  assert.equal(emptyCheck.approved, false);
  assert.equal(emptyCheck.completedCount, 0);
  assert.equal(emptyCheck.totalCount, 7);
  assert.equal(emptyCheck.missingLabels.length, 7);

  const partial = { ...createApprovedPreopChecklist(), soat_vigente: false };
  const partialCheck = validatePreopChecklist(partial);
  assert.equal(partialCheck.approved, false);
  assert.equal(partialCheck.completedCount, 6);
  assert.deepEqual(partialCheck.missingLabels, ['SOAT vigente']);

  const approved = createApprovedPreopChecklist('Despachador');
  const fullCheck = validatePreopChecklist(approved);
  assert.equal(fullCheck.approved, true);
  assert.equal(fullCheck.completedCount, 7);
  assert.deepEqual(fullCheck.missingLabels, []);
});

test('applyPassengerBoardingEvent occupies seat and applyPassengerAlightingEvent immediately releases seat & logs event', () => {
  const initialDispatches = cloneDefaultSharedDispatches();
  const initialLogs = cloneDefaultBoardingLogs();

  // Board passenger onto free seat #21 on WNF-482
  const afterBoard = applyPassengerBoardingEvent(initialDispatches, initialLogs, {
    dispatch_id: 'dsp-wnf-482',
    seat_number: 21,
    stop_name: 'Cartagenita',
    municipality: 'Facatativá',
    passenger_name: 'Andrés Salazar',
    ticket_code: 'VC-TEST21',
    validation_method: 'Escaneo QR',
  });

  const wnfBoarded = afterBoard.nextDispatches.find((b) => b.plate === 'WNF-482')!;
  assert.equal(wnfBoarded.occupied_seats.includes(21), true);
  assert.equal(afterBoard.event.event_type, 'subida');
  assert.equal(afterBoard.nextLogs[0].seat_number, 21);

  // Alight passenger from seat #21 at Madrid Parque -> seat #21 must immediately become available
  const afterAlight = applyPassengerAlightingEvent(afterBoard.nextDispatches, afterBoard.nextLogs, {
    dispatch_id: 'dsp-wnf-482',
    seat_number: 21,
    stop_name: 'Madrid Parque',
    municipality: 'Madrid',
    passenger_name: 'Andrés Salazar',
    ticket_code: 'VC-TEST21',
    validation_method: 'Descenso en Parada',
  });

  const wnfReleased = afterAlight.nextDispatches.find((b) => b.plate === 'WNF-482')!;
  assert.equal(wnfReleased.occupied_seats.includes(21), false);
  assert.equal(afterAlight.event.event_type, 'bajada');
  assert.equal(afterAlight.event.stop_name, 'Madrid Parque');
  assert.equal(afterAlight.nextLogs[0].event_type, 'bajada');
  assert.equal(buildSeatMapFromSharedBus(wnfReleased).seats.find((s) => s.seat_number === 21)?.status, 'disponible');
});

test('generateUniqueTicketCode produces VC-XXXXXX codes and buildSharedDigitalTicket updates KPIs', () => {
  const code = generateUniqueTicketCode(['VC-AAAAAA']);
  assert.match(code, /^VC-[A-Z0-9]{6}$/);

  const dispatches = cloneDefaultSharedDispatches();
  const ticket = buildSharedDigitalTicket(
    dispatches[0],
    {
      dispatch_id: dispatches[0].dispatch_id,
      seat_number: 19,
      passenger_name: 'Laura Gómez',
      passenger_document: '1020485912',
      payment_method: 'nequi',
      origin_stop: 'Madrid Parque',
      destination_stop: 'Portal Calle 13',
      fare_cop: 6400,
    },
    []
  );

  assert.equal(ticket.plate, 'WNF-482');
  assert.equal(ticket.seat_number, 19);
  assert.equal(ticket.fare_cop, 6400);
  assert.match(ticket.ticket_code, /^VC-[A-Z0-9]{6}$/);

  const mergedTickets = mergeRemoteTicketsIntoStore([ticket], []);
  assert.equal(mergedTickets.length, 1);

  const metrics = computeEnhancedAdminMetrics(null, dispatches, mergedTickets);
  assert.equal(metrics.ingresos_totales_cop, 6400);
  assert.equal(metrics.tiquetes_vendidos, 1);
  assert.equal(metrics.despachos_en_ruta, 3);
  assert.equal(metrics.ingresos_por_metodo_pago['Nequi'], 6400);
});
