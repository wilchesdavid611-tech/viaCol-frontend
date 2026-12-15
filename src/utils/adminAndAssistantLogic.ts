import type {
  AdminMetricsResponse,
  AdminUserRecord,
  CorridorStop,
  MasterRoute,
  RoadAlert,
  StopEtaResponse,
  UserRole,
} from '../types/viacol';
import { formatCOP } from './transitLogic';
import { isReschedulePrompt } from './rescheduleLogic';

const VALID_ROLES: UserRole[] = [
  'pasajero_registrado',
  'conductor',
  'despachador',
  'admin',
  'invitado',
];

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeRole(val: unknown): UserRole {
  const s = String(val ?? 'pasajero_registrado').trim().toLowerCase();
  if (VALID_ROLES.includes(s as UserRole)) return s as UserRole;
  if (s === 'pasajero' || s === 'passenger') return 'pasajero_registrado';
  if (s === 'driver') return 'conductor';
  if (s === 'dispatcher') return 'despachador';
  if (s === 'administrador' || s === 'administrator') return 'admin';
  return 'pasajero_registrado';
}

/**
 * Normalizes GET /admin/metricas whether FastAPI returns flat keys or nested
 * { finanzas, operacion, calidad_y_vias } objects.
 */
export function normalizeAdminMetrics(raw: unknown): AdminMetricsResponse {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fin = (obj.finanzas && typeof obj.finanzas === 'object'
    ? obj.finanzas
    : obj) as Record<string, unknown>;
  const op = (obj.operacion && typeof obj.operacion === 'object'
    ? obj.operacion
    : obj) as Record<string, unknown>;
  const cal = (
    obj.calidad_y_vias && typeof obj.calidad_y_vias === 'object'
      ? obj.calidad_y_vias
      : obj.calidad && typeof obj.calidad === 'object'
        ? obj.calidad
        : obj
  ) as Record<string, unknown>;

  const rawPaymentMap =
    fin.ingresos_por_metodo_pago ??
    obj.ingresos_por_metodo_pago ??
    fin.revenue_by_payment_method ??
    {};

  const ingresos_por_metodo_pago: Record<string, number> = {};
  if (Array.isArray(rawPaymentMap)) {
    for (const item of rawPaymentMap) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const key = String(rec.metodo ?? rec.method ?? rec.name ?? 'Otro');
        ingresos_por_metodo_pago[key] = safeNum(rec.total ?? rec.ingresos ?? rec.amount ?? 0);
      }
    }
  } else if (rawPaymentMap && typeof rawPaymentMap === 'object') {
    for (const [k, v] of Object.entries(rawPaymentMap as Record<string, unknown>)) {
      ingresos_por_metodo_pago[k] = safeNum(v, 0);
    }
  }

  return {
    ingresos_totales_cop: safeNum(fin.ingresos_totales_cop ?? obj.ingresos_totales_cop, 0),
    ingresos_por_metodo_pago,
    tiquetes_vendidos: safeNum(fin.tiquetes_vendidos ?? obj.tiquetes_vendidos, 0),
    tiquetes_abordados: safeNum(fin.tiquetes_abordados ?? obj.tiquetes_abordados, 0),
    tiquetes_cancelados: safeNum(fin.tiquetes_cancelados ?? obj.tiquetes_cancelados, 0),
    flota_total: safeNum(op.flota_total ?? obj.flota_total, 0),
    flota_activa: safeNum(op.flota_activa ?? obj.flota_activa, 0),
    despachos_en_ruta: safeNum(op.despachos_en_ruta ?? obj.despachos_en_ruta, 0),
    despachos_finalizados: safeNum(op.despachos_finalizados ?? obj.despachos_finalizados, 0),
    ocupacion_promedio_pct: Math.max(
      0,
      Math.min(100, safeNum(op.ocupacion_promedio_pct ?? obj.ocupacion_promedio_pct, 0))
    ),
    alertas_viales_activas: safeNum(cal.alertas_viales_activas ?? obj.alertas_viales_activas, 0),
    calificacion_promedio_estrellas: Math.max(
      0,
      Math.min(5, safeNum(cal.calificacion_promedio_estrellas ?? obj.calificacion_promedio_estrellas, 0))
    ),
    total_calificaciones: safeNum(cal.total_calificaciones ?? obj.total_calificaciones, 0),
    updated_at: typeof obj.updated_at === 'string' ? obj.updated_at : new Date().toISOString(),
  };
}

export interface PaymentChartDatum {
  method: string;
  amount: number;
  sharePct: number;
}

export function buildPaymentMethodChartData(
  map: Record<string, number>
): PaymentChartDatum[] {
  const entries = Object.entries(map).map(([method, amount]) => ({
    method,
    amount: Math.max(0, safeNum(amount, 0)),
  }));
  const total = entries.reduce((sum, e) => sum + e.amount, 0);
  return entries
    .sort((a, b) => b.amount - a.amount)
    .map((e) => ({
      ...e,
      sharePct: total > 0 ? Math.round((e.amount / total) * 100) : 0,
    }));
}

export function buildTicketFunnelChartData(metrics: AdminMetricsResponse) {
  return [
    { name: 'Vendidos', value: metrics.tiquetes_vendidos, color: '#0F172A' },
    { name: 'Abordados', value: metrics.tiquetes_abordados, color: '#16A34A' },
    { name: 'Cancelados', value: metrics.tiquetes_cancelados, color: '#DC2626' },
  ];
}

export function buildFleetOpsChartData(metrics: AdminMetricsResponse) {
  return [
    { name: 'Flota Total', value: metrics.flota_total, color: '#0F172A' },
    { name: 'Flota Activa', value: metrics.flota_activa, color: '#1D4ED8' },
    { name: 'En Ruta', value: metrics.despachos_en_ruta, color: '#16A34A' },
    { name: 'Finalizados', value: metrics.despachos_finalizados, color: '#64748B' },
  ];
}

/**
 * Normalizes GET /admin/usuarios from FastAPI (supports Spanish and English keys).
 */
export function normalizeAdminUsers(raw: unknown): AdminUserRecord[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Array.isArray((raw as Record<string, unknown>).usuarios)
        ? ((raw as Record<string, unknown>).usuarios as unknown[])
        : Array.isArray((raw as Record<string, unknown>).users)
          ? ((raw as Record<string, unknown>).users as unknown[])
          : []
      : [];

  return list.map((item, idx) => {
    const u = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const username = String(u.username ?? u.usuario ?? u.correo ?? `usuario_${idx + 1}`);
    return {
      id: String(u.id ?? username),
      username,
      full_name: String(u.full_name ?? u.nombre_completo ?? u.nombre ?? username),
      email: String(u.email ?? u.correo ?? (username.includes('@') ? username : '—')),
      document_id: String(u.document_id ?? u.documento ?? u.cedula ?? '—'),
      role: normalizeRole(u.role ?? u.rol),
      is_active: u.is_active === undefined ? true : Boolean(u.is_active),
      created_at: typeof u.created_at === 'string' ? u.created_at : undefined,
    };
  });
}

export function filterAdminUsers(
  users: AdminUserRecord[],
  query: string,
  roleFilter: 'all' | UserRole = 'all'
): AdminUserRecord[] {
  const q = query.trim().toLowerCase();
  return users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (!q) return true;
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.document_id.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });
}

export type AssistantIntent = 'reschedule' | 'eta' | 'fare' | 'alerts' | 'overview';

function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function detectAssistantIntent(prompt: string): AssistantIntent {
  if (isReschedulePrompt(prompt)) {
    return 'reschedule';
  }
  const n = normalizeSearchText(prompt);
  if (
    /(alerta|accidente|trancon|trafico|novedad|bloqueo|obra|desvio|retraso|demora|incidente|road|traffic|alert|accident|delay)/.test(
      n
    )
  ) {
    return 'alerts';
  }
  if (
    /(tarifa|precio|cuesta|valor|pasaje|costo|nequi|daviplata|pse|pago|pagar|fare|price|cost|ticket)/.test(
      n
    )
  ) {
    return 'fare';
  }
  if (
    /(cuanto falta|proximo bus|proxima ruta|eta|llega|llegada|paradero|hora|cuando pasa|next bus|arrive|eta|stop|schedule|bus en)/.test(
      n
    )
  ) {
    return 'eta';
  }
  return 'overview';
}

export function matchCorridorAndStop(
  prompt: string,
  corridors: MasterRoute[],
  fallbackCorridor: MasterRoute
): { corridor: MasterRoute; stop: CorridorStop } {
  const n = normalizeSearchText(prompt);
  const routes = corridors.length > 0 ? corridors : [fallbackCorridor];

  // Try matching any stop name or municipality mentioned in the prompt
  for (const route of routes) {
    for (const stop of route.stops) {
      const stopName = normalizeSearchText(stop.name);
      const muni = normalizeSearchText(stop.municipality);
      if (
        (stopName.length >= 4 && n.includes(stopName)) ||
        (muni.length >= 4 && n.includes(muni)) ||
        (muni.includes('facatativa') && n.includes('faca')) ||
        (stopName.includes('calle 13') && (n.includes('c13') || n.includes('calle 13') || n.includes('portal')))
      ) {
        return { corridor: route, stop };
      }
    }
  }

  // Try matching route name/origin/destination
  for (const route of routes) {
    const rText = normalizeSearchText(`${route.code} ${route.name} ${route.origin} ${route.destination}`);
    if (n.includes(normalizeSearchText(route.code)) || (route.origin.length >= 4 && n.includes(normalizeSearchText(route.origin)))) {
      const defaultStop =
        route.stops.find((s) => normalizeSearchText(s.municipality).includes('mosquera')) ||
        route.stops[0];
      return { corridor: route, stop: defaultStop };
    }
    if (rText.includes('mosquera') && n.includes('mosquera')) {
      return { corridor: route, stop: route.stops[2] || route.stops[0] };
    }
  }

  const defaultRoute = routes[0];
  const defaultStop =
    defaultRoute.stops.find((s) => normalizeSearchText(s.name).includes('mosquera')) ||
    defaultRoute.stops[Math.min(2, defaultRoute.stops.length - 1)] ||
    defaultRoute.stops[0];

  return { corridor: defaultRoute, stop: defaultStop };
}

export function buildLiveAssistantReply(params: {
  prompt: string;
  language: 'es' | 'en';
  corridors: MasterRoute[];
  corridor: MasterRoute;
  stop: CorridorStop;
  stopEta: StopEtaResponse | null;
  alerts: RoadAlert[];
}): { intent: AssistantIntent; reply: string; sources: string[] } {
  const { prompt, language, corridors, corridor, stop, stopEta, alerts } = params;
  const intent = detectAssistantIntent(prompt);
  const isEs = language === 'es';
  const activeAlerts = alerts.filter((a) => !a.resolved);
  const etaBuses = stopEta?.buses ?? [];
  const sources = [
    'GET /corredores',
    `GET /paraderos/${corridor.id}/${stop.id}/eta`,
    `GET /alertas/ruta/${corridor.id}`,
  ];

  if (intent === 'eta') {
    if (etaBuses.length === 0) {
      return {
        intent,
        sources,
        reply: isEs
          ? `Consulté en tiempo real el paradero **${stop.name}** (${corridor.name}). En este momento no hay buses activos reportando llegada próxima; la tarifa vigente del corredor es **${formatCOP(corridor.base_fare_cop)}**.`
          : `I queried **${stop.name}** (${corridor.name}) in real time. No active buses are currently reporting an ETA; the corridor fare is **${formatCOP(corridor.base_fare_cop)}**.`,
      };
    }

    const lines = etaBuses.slice(0, 3).map((b, idx) => {
      const seatsText = b.is_full
        ? isEs
          ? 'CUPO LLENO'
          : 'FULL'
        : isEs
          ? `${b.available_seats} sillas libres`
          : `${b.available_seats} open seats`;
      return isEs
        ? `${idx + 1}. **${b.plate}** (${b.company} ${b.internal_number}): llega en **${b.eta_minutes} min** · ${seatsText} · ${formatCOP(b.fare_cop)}`
        : `${idx + 1}. **${b.plate}** (${b.company} ${b.internal_number}): arrives in **${b.eta_minutes} min** · ${seatsText} · ${formatCOP(b.fare_cop)}`;
    });

    const alertNote =
      activeAlerts.length > 0
        ? isEs
          ? `\n\n⚠️ Hay **${activeAlerts.length} novedad(es) vial(es)** en el corredor (${activeAlerts[0].title}, +${activeAlerts[0].delay_minutes} min).`
          : `\n\n⚠️ There are **${activeAlerts.length} active road alert(s)** on this corridor (${activeAlerts[0].title}, +${activeAlerts[0].delay_minutes} min).`
        : '';

    return {
      intent,
      sources,
      reply:
        (isEs
          ? `🚌 **Próximos buses en ${stop.name}** (${corridor.code}):\n${lines.join('\n')}`
          : `🚌 **Upcoming buses at ${stop.name}** (${corridor.code}):\n${lines.join('\n')}`) +
        alertNote,
    };
  }

  if (intent === 'fare') {
    const routeLines = (corridors.length > 0 ? corridors : [corridor]).map((r) =>
      isEs
        ? `• **${r.name}** (${r.code}): **${formatCOP(r.base_fare_cop)}** · ${r.stops.length} paraderos · ${r.distance_km} km`
        : `• **${r.name}** (${r.code}): **${formatCOP(r.base_fare_cop)}** · ${r.stops.length} stops · ${r.distance_km} km`
    );
    return {
      intent,
      sources,
      reply: isEs
        ? `💳 **Tarifas vigentes consultadas en vivo:**\n${routeLines.join('\n')}\n\nPuedes reservar tu silla desde el mapa y pagar con **Nequi, DaviPlata, PSE o Tarjeta** recibiendo tu pase digital con código QR al instante.`
        : `💳 **Live corridor fares:**\n${routeLines.join('\n')}\n\nReserve your seat from the live map and pay with **Nequi, DaviPlata, PSE, or Card** for an instant QR boarding pass.`,
    };
  }

  if (intent === 'alerts') {
    if (activeAlerts.length === 0) {
      return {
        intent,
        sources,
        reply: isEs
          ? `✅ **Estado de la vía (${corridor.name}):** No hay novedades ni accidentes activos reportados en este momento. Velocidad promedio del corredor: **${corridor.corridor_avg_speed_kmh} km/h**.`
          : `✅ **Road status (${corridor.name}):** No active accidents or road alerts reported right now. Average corridor speed: **${corridor.corridor_avg_speed_kmh} km/h**.`,
      };
    }

    const alertLines = activeAlerts.slice(0, 4).map(
      (a) =>
        `• **[${a.severity_label}] ${a.title}** — ${a.location_label} (+${a.delay_minutes} min · ${a.confirmations} confirmaciones)`
    );

    return {
      intent,
      sources,
      reply: isEs
        ? `🚧 **Novedades activas en ${corridor.name} (${activeAlerts.length}):**\n${alertLines.join('\n')}\n\nEstado general: ${corridor.status_summary}.`
        : `🚧 **Active road alerts on ${corridor.name} (${activeAlerts.length}):**\n${alertLines.join('\n')}\n\nCorridor summary: ${corridor.status_summary}.`,
    };
  }

  // Overview combining all three live endpoints
  const nextBus = etaBuses[0];
  const nextBusSummary = nextBus
    ? isEs
      ? `Próximo bus en **${stop.name}**: **${nextBus.plate}** (${nextBus.company}) en **${nextBus.eta_minutes} min** (${nextBus.is_full ? 'Cupo lleno' : `${nextBus.available_seats} sillas libres`}).`
      : `Next bus at **${stop.name}**: **${nextBus.plate}** (${nextBus.company}) in **${nextBus.eta_minutes} min** (${nextBus.is_full ? 'Full' : `${nextBus.available_seats} open seats`}).`
    : isEs
      ? `No hay llegadas inmediatas registradas en ${stop.name}.`
      : `No immediate arrivals reported at ${stop.name}.`;

  const alertSummary =
    activeAlerts.length > 0
      ? isEs
        ? `Hay **${activeAlerts.length} alerta(s) vial(es) activa(s)** (principal: ${activeAlerts[0].title}, +${activeAlerts[0].delay_minutes} min).`
        : `There are **${activeAlerts.length} active road alert(s)** (top: ${activeAlerts[0].title}, +${activeAlerts[0].delay_minutes} min).`
      : isEs
        ? 'Corredor sin alertas viales activas.'
        : 'No active road alerts on the corridor.';

  return {
    intent,
    sources,
    reply: isEs
      ? `📍 **Resumen en vivo — ${corridor.name}**\n• ${nextBusSummary}\n• Tarifa base vigente: **${formatCOP(corridor.base_fare_cop)}** (${corridors.length} corredor(es) activo(s)).\n• ${alertSummary}\n\nPregúntame por cualquier paradero (Facatativá, Madrid, Mosquera, Funza o Portal Calle 13), tarifas o novedades en la vía.`
      : `📍 **Live Summary — ${corridor.name}**\n• ${nextBusSummary}\n• Base fare: **${formatCOP(corridor.base_fare_cop)}** (${corridors.length} active corridor(s)).\n• ${alertSummary}\n\nAsk me about any stop (Facatativá, Madrid, Mosquera, Funza, or Portal Calle 13), fares, or road alerts.`,
  };
}
