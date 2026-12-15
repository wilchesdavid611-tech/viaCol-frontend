import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFleetOpsChartData,
  buildLiveAssistantReply,
  buildPaymentMethodChartData,
  detectAssistantIntent,
  filterAdminUsers,
  matchCorridorAndStop,
  normalizeAdminMetrics,
  normalizeAdminUsers,
} from './adminAndAssistantLogic';
import { INITIAL_ROUTES } from '../data/seedData';

test('normalizeAdminMetrics parses both nested and flat FastAPI /admin/metricas payloads', () => {
  const nested = normalizeAdminMetrics({
    finanzas: {
      ingresos_totales_cop: 4850000,
      ingresos_por_metodo_pago: { Nequi: 2400000, DaviPlata: 1450000, PSE: 1000000 },
      tiquetes_vendidos: 570,
      tiquetes_abordados: 512,
      tiquetes_cancelados: 18,
    },
    operacion: {
      flota_total: 24,
      flota_activa: 19,
      despachos_en_ruta: 14,
      despachos_finalizados: 86,
      ocupacion_promedio_pct: 78.4,
    },
    calidad_y_vias: {
      alertas_viales_activas: 3,
      calificacion_promedio_estrellas: 4.7,
      total_calificaciones: 312,
    },
  });

  assert.equal(nested.ingresos_totales_cop, 4850000);
  assert.equal(nested.tiquetes_vendidos, 570);
  assert.equal(nested.flota_activa, 19);
  assert.equal(nested.ocupacion_promedio_pct, 78.4);
  assert.equal(nested.calificacion_promedio_estrellas, 4.7);

  const paymentData = buildPaymentMethodChartData(nested.ingresos_por_metodo_pago);
  assert.equal(paymentData[0].method, 'Nequi');
  assert.equal(paymentData[0].sharePct, 49);

  const opsData = buildFleetOpsChartData(nested);
  assert.equal(opsData.length, 4);
  assert.equal(opsData[2].value, 14);
});

test('normalizeAdminUsers and filterAdminUsers handle Spanish fields and search queries', () => {
  const users = normalizeAdminUsers({
    usuarios: [
      {
        id: '1',
        usuario: 'laura.gomez',
        nombre_completo: 'Laura Gómez',
        correo: 'laura@viacol.co',
        cedula: '1073521908',
        rol: 'pasajero_registrado',
      },
      {
        id: '2',
        username: 'mateo.rojas',
        full_name: 'Mateo Rojas',
        email: 'mateo@viacol.co',
        document_id: '80234112',
        role: 'conductor',
      },
    ],
  });

  assert.equal(users.length, 2);
  assert.equal(users[0].full_name, 'Laura Gómez');
  assert.equal(users[0].document_id, '1073521908');
  assert.equal(filterAdminUsers(users, '107352', 'all').length, 1);
  assert.equal(filterAdminUsers(users, '', 'conductor').length, 1);
});

test('matchCorridorAndStop and buildLiveAssistantReply answer ETA, fare, and road alerts from real data', () => {
  const route = INITIAL_ROUTES[0];
  const matched = matchCorridorAndStop('¿Cuánto falta para el próximo bus en Madrid?', INITIAL_ROUTES, route);
  assert.equal(matched.stop.municipality, 'Madrid');
  assert.equal(detectAssistantIntent('¿Cuánto falta para el próximo bus en Madrid?'), 'eta');
  assert.equal(detectAssistantIntent('¿Cuáles son las tarifas vigentes?'), 'fare');
  assert.equal(detectAssistantIntent('¿Hay novedades o accidentes en Calle 13?'), 'alerts');
  assert.equal(detectAssistantIntent('Perdí mi bus / Cambiar hora'), 'reschedule');
  assert.equal(detectAssistantIntent('me dejó el bus de las 3'), 'reschedule');

  const etaReply = buildLiveAssistantReply({
    prompt: '¿Cuánto falta para el próximo bus en Madrid?',
    language: 'es',
    corridors: INITIAL_ROUTES,
    corridor: matched.corridor,
    stop: matched.stop,
    stopEta: {
      route_id: route.id,
      stop_id: matched.stop.id,
      stop_name: matched.stop.name,
      updated_at: new Date().toISOString(),
      buses: [
        {
          dispatch_id: 'DSP-1',
          plate: 'WNF-482',
          internal_number: '#104',
          company: 'Expreso Sabana',
          service_type: 'Directo',
          eta_minutes: 6,
          available_seats: 12,
          total_seats: 40,
          fare_cop: 8500,
          is_full: false,
          delay_warning: false,
          signal_attenuated: false,
          status_label: 'Aproximándose',
        },
      ],
    },
    alerts: [],
  });

  assert.equal(etaReply.intent, 'eta');
  assert.match(etaReply.reply, /WNF-482/);
  assert.match(etaReply.reply, /6 min/);
  assert.equal(etaReply.sources.length, 3);
});
