import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssistantChatPayload,
  buildAssistantHistory,
  buildAssistantOperationalContext,
  buildCreateRoadAlertPayload,
  buildStartDriverTripPayload,
  buildTicketPurchasePayload,
  extractAssistantReplyText,
  getAssistantQuickSuggestions,
  getDriverStopVisualState,
  normalizeAssistantRole,
  normalizeFastApiAlertType,
  resolveWizardAvailableBuses,
} from './apiPayloadBuilders';
import { buildCreateDispatchPayload } from './operationalFixes';
import type { DispatchRecord, LiveBus } from '../types/viacol';

describe('FastAPI 422 Payload Builders & Operational State Helpers', () => {
  it('POST /despachos emits vehicle_plate, driver_username, route_id, and departure/scheduled times', () => {
    const immediate = buildCreateDispatchPayload({
      route_id: 'RUTA-01',
      vehicle_id: 'veh-12',
      vehicle_plate: 'dac509',
      driver_id: 'drv-7',
      driver_username: 'conductor_1112',
      modality: 'inmediata',
      now: new Date('2026-11-26T12:00:00.000Z'),
    });

    assert.equal(immediate.vehicle_plate, 'DAC509');
    assert.equal(immediate.driver_username, 'conductor_1112');
    assert.equal(immediate.route_id, 'RUTA-01');
    assert.equal(immediate.status, 'en_ruta');
    assert.equal(immediate.departure_time, '2026-11-26T12:00:00.000Z');
    assert.equal(immediate.scheduled_time, undefined);

    const scheduled = buildCreateDispatchPayload({
      route_id: 'RUTA-01',
      vehicle_id: 'veh-12',
      vehicle_plate: 'DAC509',
      driver_id: 'drv-7',
      driver_username: 'conductor_1112',
      modality: 'programada',
      scheduled_time: '15:30',
      now: new Date('2026-11-26T12:00:00.000Z'),
    });

    assert.equal(scheduled.status, 'programado');
    assert.equal(scheduled.scheduled_time, '15:30');
    assert.equal(scheduled.vehicle_plate, 'DAC509');
    assert.equal(scheduled.driver_username, 'conductor_1112');
  });

  it('POST /conductor/recorrido/iniciar always emits vehicle_plate, driver_username, and route_id', () => {
    const payload = buildStartDriverTripPayload({
      route_id: 'RUTA-01',
      vehicle_id: 'veh-01',
      vehicle_plate: 'wnf-482',
      driver_username: 'conductor_1112',
      lat: 4.8136,
      lng: -74.3545,
      dispatch_id: 'dsp-standby',
    });

    assert.equal(payload.vehicle_plate, 'WNF-482');
    assert.equal(payload.driver_username, 'conductor_1112');
    assert.equal(payload.route_id, 'RUTA-01');
    assert.equal(payload.dispatch_id, undefined);
  });

  it('POST /tiquetes/comprar emits origin_stop_id and destination_stop_id alongside seat and passenger info', () => {
    const payload = buildTicketPurchasePayload({
      dispatch_id: 'real-dsp-55',
      seat_number: 12,
      passenger_name: 'Ana Gómez',
      passenger_document: '1070945123',
      payment_method: 'efectivo_taquilla',
      payment_account: 'TAQUILLA-FACA',
      origin_stop: 'Facatativá Terminal',
      destination_stop: 'Portal Calle 13',
      origin_stop_id: 'STOP-FACA-01',
      destination_stop_id: 'STOP-BOG-C13',
      fare_cop: 8500,
    });

    assert.equal(payload.dispatch_id, 'real-dsp-55');
    assert.equal(payload.origin_stop_id, 'STOP-FACA-01');
    assert.equal(payload.destination_stop_id, 'STOP-BOG-C13');
    assert.equal(payload.seat_number, 12);
    assert.equal(payload.fare_cop, 8500);
  });

  it('POST /alertas always emits exact lowercase unaccented FastAPI alert_type slugs', () => {
    const payload = buildCreateRoadAlertPayload({
      route_id: 'RUTA-01',
      type: 'bloqueo',
      description: 'Cierre temporal en Mosquera',
      location_label: 'Mosquera Glorieta',
      lat: 4.7059,
      lng: -74.2302,
      rating_stars: 5,
    });

    assert.equal(payload.alert_type, 'bloqueo');
    assert.equal(payload.type, 'bloqueo');
    assert.equal(payload.route_id, 'RUTA-01');
  });

  it('normalizeFastApiAlertType strips accents, lowercases, and maps visual labels strictly to the 6 valid slugs', () => {
    assert.equal(normalizeFastApiAlertType('Accidente'), 'accidente');
    assert.equal(normalizeFastApiAlertType('Trancón'), 'trafico_pesado');
    assert.equal(normalizeFastApiAlertType('Tráfico pesado'), 'trafico_pesado');
    assert.equal(normalizeFastApiAlertType('Tráfico'), 'trafico_pesado');
    assert.equal(normalizeFastApiAlertType('Obra'), 'obra');
    assert.equal(normalizeFastApiAlertType('Obra en vía'), 'obra');
    assert.equal(normalizeFastApiAlertType('Bloqueo'), 'bloqueo');
    assert.equal(normalizeFastApiAlertType('Cierre total'), 'bloqueo');
    assert.equal(normalizeFastApiAlertType('Desvío'), 'desvio');
    assert.equal(normalizeFastApiAlertType('Falla mecánica'), 'mecanica');
    assert.equal(normalizeFastApiAlertType('Falla Mec.'), 'mecanica');

    // Even if a UI label is passed into alert_type, buildCreateRoadAlertPayload normalizes it safely
    const sanitized = buildCreateRoadAlertPayload({
      route_id: 'RUTA-01',
      type: 'mecanica',
      alert_type: 'Falla mecánica',
      description: '',
      location_label: '',
      lat: 4.71,
      lng: -74.22,
      rating_stars: 5,
    });
    assert.equal(sanitized.alert_type, 'mecanica');
    assert.equal(sanitized.type, 'mecanica');
    assert.equal(sanitized.description, 'Falla mecánica reportada en corredor Calle 13');
    assert.equal(sanitized.location_label, 'Corredor Calle 13');
  });

  it('resolveWizardAvailableBuses keeps ONLY real GET /despachos/activos IDs when present (never fake dsp-9019)', () => {
    const realDispatches: DispatchRecord[] = [
      {
        id: 'fastapi-uuid-101',
        dispatch_code: '#FACA-101',
        route_id: 'RUTA-01',
        vehicle_id: 'v1',
        plate: 'DAC509',
        internal_number: '#402',
        driver_id: 'd1',
        driver_name: 'Carlos',
        departure_time: '08:15',
        modality: 'inmediata',
        status: 'en_ruta',
        location_status: 'En ruta',
        minutes_since_last: 6,
        seconds_since_last: 360,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 28,
        total_seats: 40,
      },
    ];

    const simulatedLive: LiveBus[] = [
      {
        dispatch_id: 'dsp-9019',
        route_id: 'route-c13-troncal',
        vehicle_id: 'veh-sim',
        plate: 'SIM-999',
        internal_number: '#999',
        company: 'Simulada',
        service_type: 'Directo',
        line_name: 'C13',
        driver_name: 'Sim',
        lat: 4.7,
        lng: -74.2,
        heading: 90,
        speed_kmh: 40,
        total_seats: 40,
        available_seats: 20,
        fare_cop: 8500,
        is_full: false,
        is_deviated: false,
        deviation_meters: 0,
        signal_attenuated: false,
        last_report_seconds_ago: 2,
        delay_warning: false,
        stationary_seconds: 0,
        status_label: 'En ruta',
        departure_time: '08:00',
        estimated_arrival_time: '09:15',
        next_stop_id: 'STOP-MADR-01',
        next_stop_name: 'Madrid',
        route_progress: 0.3,
      },
    ];

    const result = resolveWizardAvailableBuses(realDispatches, simulatedLive);
    assert.equal(result.length, 1);
    assert.equal(result[0].dispatch_id, 'fastapi-uuid-101');
    assert.equal(result[0].plate, 'DAC509');

    // When GET /despachos/activos is empty, NEVER fall back to simulated live buses
    const emptyResult = resolveWizardAvailableBuses([], simulatedLive);
    assert.equal(emptyResult.length, 0);
  });

  it('resolveWizardAvailableBuses supports dispatch_id fallback when id is omitted', () => {
    const realWithDispatchId: DispatchRecord[] = [
      {
        id: '',
        dispatch_id: '77',
        dispatch_code: '#77',
        route_id: 'RUTA-01',
        vehicle_id: 'v77',
        plate: 'VCL-777',
        company: 'Flota Sabana Real',
        internal_number: '#77',
        driver_id: 'd77',
        driver_name: 'Luis',
        departure_time: '09:00',
        modality: 'inmediata',
        status: 'activo',
        location_status: 'En ruta',
        minutes_since_last: 4,
        seconds_since_last: 240,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 36,
        total_seats: 40,
      },
    ];

    const result = resolveWizardAvailableBuses(realWithDispatchId, []);
    assert.equal(result.length, 1);
    assert.equal(result[0].dispatch_id, '77');
    assert.equal(result[0].plate, 'VCL-777');
    assert.equal(result[0].company, 'Flota Sabana Real');
  });

  it('getDriverStopVisualState marks ALL stops pending in CABINA EN ESPERA and advances only when en route', () => {
    assert.equal(getDriverStopVisualState(0, 'STOP-FACA-01', false, 2, ['STOP-FACA-01']), 'pending');
    assert.equal(getDriverStopVisualState(1, 'STOP-CART-01', false, 2, []), 'pending');
    assert.equal(getDriverStopVisualState(2, 'STOP-MADR-01', false, 2, []), 'pending');

    assert.equal(getDriverStopVisualState(0, 'STOP-FACA-01', true, 1, ['STOP-FACA-01']), 'done');
    assert.equal(getDriverStopVisualState(1, 'STOP-CART-01', true, 1, ['STOP-FACA-01']), 'next');
    assert.equal(getDriverStopVisualState(2, 'STOP-MADR-01', true, 1, ['STOP-FACA-01']), 'pending');
  });

  it('resolveWizardAvailableBuses preserves activo, en_transito, en_ruta, programado, and proximo with En tránsito / En terminal labels', () => {
    const dispatches = [
      {
        id: 'd1',
        dispatch_code: '#1',
        route_id: 'r-real-1',
        vehicle_id: 'v1',
        plate: 'AAA-101',
        internal_number: '#101',
        company: 'Expreso Sabana',
        line_name: 'Corredor Calle 13 Real',
        driver_id: 'dr1',
        driver_name: 'Carlos',
        departure_time: '08:00',
        modality: 'inmediata',
        status: 'En tránsito',
        location_status: 'En tránsito',
        minutes_since_last: 5,
        seconds_since_last: 300,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 15,
        total_seats: 40,
      },
      {
        id: 'd2',
        dispatch_code: '#2',
        route_id: 'r-real-1',
        vehicle_id: 'v2',
        plate: 'BBB-202',
        internal_number: '#202',
        company: 'Cootransfaca',
        line_name: 'Corredor Calle 13 Real',
        driver_id: 'dr2',
        driver_name: 'Ana',
        departure_time: '08:20',
        modality: 'programada',
        status: 'Próximo',
        location_status: 'En terminal',
        minutes_since_last: 10,
        seconds_since_last: 600,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 38,
        total_seats: 40,
      },
      {
        id: 'd3',
        dispatch_code: '#3',
        route_id: 'r-real-1',
        vehicle_id: 'v3',
        plate: 'CCC-303',
        internal_number: '#303',
        company: 'Flota Sabana',
        line_name: 'Corredor Calle 13 Real',
        driver_id: 'dr3',
        driver_name: 'Luis',
        departure_time: '08:05',
        modality: 'inmediata',
        status: 'activo',
        location_status: 'Activo',
        minutes_since_last: 6,
        seconds_since_last: 360,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 22,
        total_seats: 40,
      },
      {
        id: 'd5',
        dispatch_code: '#5',
        route_id: 'r-real-1',
        vehicle_id: 'v5',
        plate: 'EEE-505',
        internal_number: '#505',
        company: 'Expreso Sabana',
        line_name: 'Corredor Calle 13 Real',
        driver_id: 'dr5',
        driver_name: 'Sofía',
        departure_time: '08:12',
        modality: 'inmediata',
        status: 'en_ruta',
        location_status: 'En ruta',
        minutes_since_last: 3,
        seconds_since_last: 180,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 27,
        total_seats: 40,
      },
      {
        id: 'd4',
        dispatch_code: '#4',
        route_id: 'r-real-1',
        vehicle_id: 'v4',
        plate: 'DDD-404',
        internal_number: '#404',
        company: 'Flota Sabana',
        line_name: 'Corredor Calle 13 Real',
        driver_id: 'dr4',
        driver_name: 'Mario',
        departure_time: '07:00',
        modality: 'inmediata',
        status: 'finalizado',
        location_status: 'Finalizado',
        minutes_since_last: 60,
        seconds_since_last: 3600,
        headway_warning: false,
        created_at: new Date().toISOString(),
        available_seats: 0,
        total_seats: 40,
      },
    ] as unknown as DispatchRecord[];

    const result = resolveWizardAvailableBuses(dispatches, []);
    assert.equal(result.length, 4);
    const byPlate = new Map(result.map((b) => [b.plate, b]));
    assert.equal(byPlate.get('AAA-101')?.status_label, 'En tránsito');
    assert.equal(byPlate.get('AAA-101')?.line_name, 'Corredor Calle 13 Real');
    assert.equal(byPlate.get('BBB-202')?.status_label, 'En terminal');
    assert.equal(byPlate.get('CCC-303')?.status_label, 'En tránsito');
    assert.equal(byPlate.get('EEE-505')?.status_label, 'En ruta');
    assert.equal(byPlate.has('DDD-404'), false);
  });

  it('normalizeAssistantRole strictly maps all roles to pasajero | conductor | despachador | admin', () => {
    assert.equal(normalizeAssistantRole('pasajero_registrado'), 'pasajero');
    assert.equal(normalizeAssistantRole('invitado'), 'pasajero');
    assert.equal(normalizeAssistantRole('pasajero'), 'pasajero');
    assert.equal(normalizeAssistantRole('conductor'), 'conductor');
    assert.equal(normalizeAssistantRole('despachador'), 'despachador');
    assert.equal(normalizeAssistantRole('admin'), 'admin');
    assert.equal(normalizeAssistantRole(undefined), 'pasajero');
  });

  it('buildAssistantHistory excludes welcome, maps model -> assistant, and caps at last 6 messages', () => {
    const rawMessages = [
      { id: 'welcome', role: 'model' as const, text: 'Hola bienvenido' },
      { id: 'm1', role: 'user' as const, text: 'Msg 1' },
      { id: 'm2', role: 'model' as const, text: 'Resp 1' },
      { id: 'm3', role: 'user' as const, text: 'Msg 2' },
      { id: 'm4', role: 'model' as const, text: 'Resp 2' },
      { id: 'm5', role: 'user' as const, text: 'Msg 3' },
      { id: 'm6', role: 'model' as const, text: 'Resp 3' },
      { id: 'm7', role: 'user' as const, text: 'Msg 4' },
      { id: 'm8', role: 'model' as const, text: 'Resp 4' },
    ];

    const history = buildAssistantHistory(rawMessages, 6);
    assert.equal(history.length, 6);
    assert.deepEqual(history[0], { role: 'user', content: 'Msg 2' });
    assert.deepEqual(history[1], { role: 'assistant', content: 'Resp 2' });
    assert.deepEqual(history[5], { role: 'assistant', content: 'Resp 4' });
  });

  it('buildAssistantOperationalContext summarizes active dispatches and unresolved road alerts', () => {
    const ctx = buildAssistantOperationalContext(
      [
        {
          plate: 'WNF-482',
          company: 'Flota Sabana S.A.',
          status: 'activo',
          status_label: 'En tránsito',
          departure_time: '07:45',
          total_seats: 40,
          occupied_seats: [1, 2, 3, 4],
        },
        {
          plate: 'DAC509',
          company: 'Expreso Cundinamarca',
          status: 'en_ruta',
          status_label: 'En ruta',
          departure_time: '08:00',
          total_seats: 40,
          occupied_seats: [1, 2],
        },
      ],
      [
        {
          title: 'Trancón fuerte',
          location_label: 'Mosquera Glorieta',
          severity_label: 'Alta',
          delay_minutes: 15,
          resolved: false,
        },
        {
          title: 'Alerta resuelta',
          location_label: 'Madrid',
          severity_label: 'Baja',
          delay_minutes: 0,
          resolved: true,
        },
      ]
    );

    assert.ok(ctx.includes('Facatativá – Portal Calle 13'));
    assert.ok(ctx.includes('WNF-482'));
    assert.ok(ctx.includes('Flota Sabana S.A.'));
    assert.ok(ctx.includes('36/40 cupos libres'));
    assert.ok(ctx.includes('DAC509'));
    assert.ok(ctx.includes('Trancón fuerte en Mosquera Glorieta'));
    assert.ok(!ctx.includes('Alerta resuelta'));
  });

  it('buildAssistantChatPayload emits exact FastAPI contract keys and extractAssistantReplyText reads respuesta', () => {
    const payload = buildAssistantChatPayload({
      mensaje: '¿Cuándo sale el próximo bus?',
      rol_usuario: 'pasajero_registrado',
      nombre_usuario: 'David Morales',
      historialMessages: [
        { id: 'welcome', role: 'model', text: 'Bienvenido' },
        { id: 'u1', role: 'user', text: 'Hola' },
        { id: 'a1', role: 'model', text: '¡Hola David!' },
      ],
      dispatches: [
        {
          plate: 'SKL-904',
          company: 'Cootransfaca Ltda.',
          status_label: 'Programado',
          departure_time: '08:15',
          total_seats: 40,
          occupied_seats: [1],
        },
      ],
      alerts: [],
    });

    assert.equal(payload.mensaje, '¿Cuándo sale el próximo bus?');
    assert.equal(payload.rol_usuario, 'pasajero');
    assert.equal(payload.nombre_usuario, 'David Morales');
    assert.deepEqual(payload.historial, [
      { role: 'user', content: 'Hola' },
      { role: 'assistant', content: '¡Hola David!' },
    ]);
    assert.ok(payload.contexto_operativo.includes('SKL-904'));
    assert.ok(payload.contexto_operativo.includes('Cootransfaca Ltda.'));

    assert.equal(extractAssistantReplyText({ respuesta: 'Sale a las 08:15.' }), 'Sale a las 08:15.');
    assert.equal(extractAssistantReplyText({ respuesta: '   ' }), null);
    assert.equal(extractAssistantReplyText(null), null);
  });

  it('getAssistantQuickSuggestions always returns exactly 3 distinct role-adapted suggestions', () => {
    const roles = ['pasajero_registrado', 'conductor', 'despachador', 'admin'] as const;
    for (const lang of ['es', 'en'] as const) {
      const seenFirst = new Set<string>();
      for (const role of roles) {
        const prompts = getAssistantQuickSuggestions(role, lang);
        assert.equal(prompts.length, 3);
        prompts.forEach((p) => assert.ok(p.trim().length > 5));
        seenFirst.add(prompts[0]);
      }
      assert.equal(seenFirst.size, 4);
    }
  });
});


