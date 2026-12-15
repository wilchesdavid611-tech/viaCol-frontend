import type {
  AlertType,
  CreateAlertRequest,
  DispatchRecord,
  LiveBus,
  MasterRoute,
  TicketPurchaseRequest,
} from '../types/viacol';
import { mergeActiveDispatchesForMap, type CorridorMapBusItem } from './operationalFixes';

/**
 * Strict FastAPI enum values for `alert_type` (lowercase, unaccented).
 */
export const FASTAPI_VALID_ALERT_TYPES = [
  'accidente',
  'obra',
  'bloqueo',
  'desvio',
  'mecanica',
  'trafico_pesado',
] as const;

/**
 * Maps internal ViaCol alert slugs to exact FastAPI `alert_type` identifiers
 * (`accidente`, `obra`, `bloqueo`, `desvio`, `mecanica`, `trafico_pesado`).
 */
export const FASTAPI_ALERT_TYPE_MAP: Record<AlertType, AlertType> = {
  accidente: 'accidente',
  obra: 'obra',
  bloqueo: 'bloqueo',
  desvio: 'desvio',
  mecanica: 'mecanica',
  trafico_pesado: 'trafico_pesado',
};

export const ALERT_TYPE_DEFAULT_DESCRIPTIONS: Record<AlertType, string> = {
  accidente: 'Accidente reportado en corredor Calle 13',
  obra: 'Obra en vía reportada en corredor Calle 13',
  bloqueo: 'Bloqueo reportado en corredor Calle 13',
  desvio: 'Desvío reportado en corredor Calle 13',
  mecanica: 'Falla mecánica reportada en corredor Calle 13',
  trafico_pesado: 'Trancón reportado en corredor Calle 13',
};

/**
 * Normalizes any UI label, accented string, or slug into one of the 6 exact
 * lowercase unaccented `alert_type` values accepted by FastAPI.
 */
export function normalizeFastApiAlertType(
  raw: string | AlertType | null | undefined
): AlertType {
  const cleaned = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '_');

  if (
    cleaned === 'accidente' ||
    cleaned === 'obra' ||
    cleaned === 'bloqueo' ||
    cleaned === 'desvio' ||
    cleaned === 'mecanica' ||
    cleaned === 'trafico_pesado'
  ) {
    return cleaned;
  }

  if (cleaned.includes('accident') || cleaned.includes('choque')) {
    return 'accidente';
  }
  if (
    cleaned.includes('trancon') ||
    cleaned.includes('trafico') ||
    cleaned.includes('traffic') ||
    cleaned.includes('congestion')
  ) {
    return 'trafico_pesado';
  }
  if (cleaned.includes('obra') || cleaned.includes('construc') || cleaned.includes('roadwork')) {
    return 'obra';
  }
  if (
    cleaned.includes('bloqueo') ||
    cleaned.includes('cierre') ||
    cleaned.includes('manifestacion') ||
    cleaned.includes('roadblock')
  ) {
    return 'bloqueo';
  }
  if (cleaned.includes('desvio') || cleaned.includes('detour')) {
    return 'desvio';
  }
  if (
    cleaned.includes('mecanic') ||
    cleaned.includes('falla') ||
    cleaned.includes('varado') ||
    cleaned.includes('mech')
  ) {
    return 'mecanica';
  }

  return 'trafico_pesado';
}

export interface StartDriverTripPayloadInput {
  route_id: string;
  vehicle_id: string;
  vehicle_plate: string;
  driver_username: string;
  lat: number;
  lng: number;
  dispatch_id?: string;
}

export interface StartDriverTripFastApiPayload {
  route_id: string;
  vehicle_id: string;
  vehicle_plate: string;
  driver_username: string;
  lat: number;
  lng: number;
  dispatch_id?: string;
}

/**
 * Builds the FastAPI POST /conductor/recorrido/iniciar JSON payload,
 * guaranteeing `vehicle_plate`, `driver_username`, and `route_id`.
 */
export function buildStartDriverTripPayload(
  input: StartDriverTripPayloadInput
): StartDriverTripFastApiPayload {
  const plate = String(input.vehicle_plate || '').trim().toUpperCase();
  const driverUsername = String(input.driver_username || 'conductor_viacol').trim();
  const routeId = String(input.route_id || 'RUTA-01').trim();
  const vehicleId = String(input.vehicle_id || plate || 'veh-01').trim();

  const payload: StartDriverTripFastApiPayload = {
    route_id: routeId,
    vehicle_id: vehicleId,
    vehicle_plate: plate || 'SIN-PLACA',
    driver_username: driverUsername,
    lat: Number.isFinite(input.lat) ? input.lat : 4.8136,
    lng: Number.isFinite(input.lng) ? input.lng : -74.3545,
  };

  if (input.dispatch_id && input.dispatch_id !== 'dsp-standby') {
    payload.dispatch_id = input.dispatch_id.trim();
  }

  return payload;
}

/**
 * Builds the FastAPI POST /tiquetes/comprar JSON payload, ensuring both stop IDs
 * (`origin_stop_id`, `destination_stop_id`) and human stop names are always present.
 */
export function buildTicketPurchasePayload(
  req: TicketPurchaseRequest
): TicketPurchaseRequest & { origin_stop_id: string; destination_stop_id: string } {
  const originStopId = String(req.origin_stop_id || 'STOP-FACA-01').trim();
  const destinationStopId = String(req.destination_stop_id || 'STOP-BOG-C13').trim();

  return {
    ...req,
    dispatch_id: String(req.dispatch_id || '').trim(),
    seat_number: Number(req.seat_number),
    passenger_name: String(req.passenger_name || '').trim(),
    passenger_document: String(req.passenger_document || '').trim(),
    origin_stop: String(req.origin_stop || 'Facatativá Terminal').trim(),
    destination_stop: String(req.destination_stop || 'Portal Calle 13').trim(),
    origin_stop_id: originStopId,
    destination_stop_id: destinationStopId,
    ...(Number.isFinite(req.fare_cop) ? { fare_cop: Number(req.fare_cop) } : {}),
  };
}

/**
 * Builds the FastAPI POST /alertas (and /incidentes) JSON payload, guaranteeing
 * `alert_type` and `type` are strictly normalized to one of the 6 valid
 * lowercase unaccented enum values alongside GPS coordinates and description.
 */
export function buildCreateRoadAlertPayload(
  req: CreateAlertRequest
): CreateAlertRequest & { type: AlertType; alert_type: AlertType } {
  const normalizedAlertType = normalizeFastApiAlertType(req.alert_type || req.type);
  const cleanDescription =
    String(req.description || '').trim() ||
    ALERT_TYPE_DEFAULT_DESCRIPTIONS[normalizedAlertType];
  const cleanLocation =
    String(req.location_label || '').trim() || 'Corredor Calle 13';

  return {
    ...req,
    type: normalizedAlertType,
    alert_type: normalizedAlertType,
    route_id: String(req.route_id || 'RUTA-01').trim(),
    description: cleanDescription,
    location_label: cleanLocation,
    lat: Number.isFinite(req.lat) ? req.lat : 4.7062,
    lng: Number.isFinite(req.lng) ? req.lng : -74.2291,
    rating_stars: Math.max(1, Math.min(5, Number(req.rating_stars) || 4)),
  };
}

/**
 * Resolves selectable buses for Live Map, Ticket Purchase Wizard, Seat Selection, & Box Office.
 * Strictly returns ONLY real active dispatches from GET /despachos/activos.
 * If GET /despachos/activos is empty, returns [] (NEVER injects simulated/hardcoded buses).
 */
export function resolveWizardAvailableBuses(
  activeDispatches: DispatchRecord[] | null | undefined,
  liveBuses: LiveBus[] | null | undefined,
  activeRoute?: MasterRoute | null
): CorridorMapBusItem[] {
  const extractRealDispatchId = (d: DispatchRecord): string => {
    const rawId = d.id !== undefined && d.id !== null ? String(d.id).trim() : '';
    if (rawId) return rawId;
    return d.dispatch_id !== undefined && d.dispatch_id !== null
      ? String(d.dispatch_id).trim()
      : '';
  };

  const realActive = Array.isArray(activeDispatches)
    ? activeDispatches.filter((d) => {
        const realId = extractRealDispatchId(d);
        const st = String(d.status || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, '_');
        return (
          Boolean(realId) &&
          st !== 'finalizado' &&
          st !== 'cancelado' &&
          st !== 'cancelled' &&
          st !== 'completado' &&
          st !== 'completed' &&
          st !== 'cerrado'
        );
      })
    : [];

  if (realActive.length === 0) {
    return [];
  }

  const normalizedReal = realActive.map((d) => {
    const realId = extractRealDispatchId(d);
    return { ...d, id: realId, dispatch_id: realId };
  });

  const realIds = new Set(normalizedReal.map((d) => d.id));
  const realPlates = new Set(
    normalizedReal.map((d) => (d.plate || '').toUpperCase()).filter(Boolean)
  );
  const matchingLive = (Array.isArray(liveBuses) ? liveBuses : []).filter(
    (b) => realIds.has(b.dispatch_id) || realPlates.has((b.plate || '').toUpperCase())
  );

  return mergeActiveDispatchesForMap(normalizedReal, [], matchingLive, activeRoute).filter((item) =>
    realIds.has(item.dispatch_id)
  );
}

export type DriverStopVisualState = 'done' | 'next' | 'pending';

/**
 * Computes visual checkpoint status for each stop in Cabina Conductor.
 * Guarantees that while the cabin is in STANDBY (!tripActive), EVERY stop
 * displays as 'pending' (never 'done' before starting the route).
 */
export function getDriverStopVisualState(
  stopIndex: number,
  stopId: string,
  tripActive: boolean,
  currentStopIdx: number,
  visitedStopIds: ReadonlyArray<string>
): DriverStopVisualState {
  if (!tripActive) {
    return 'pending';
  }
  if (visitedStopIds.includes(stopId) || stopIndex < currentStopIdx) {
    return 'done';
  }
  if (stopIndex === currentStopIdx) {
    return 'next';
  }
  return 'pending';
}

// ---------- FASTAPI ASISTENTE VIACOL IA (POST /asistente/chat) ----------

export type AssistantUserRole = 'pasajero' | 'conductor' | 'despachador' | 'admin';

export interface AssistantHistoryEntry {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantChatRequest {
  mensaje: string;
  rol_usuario: AssistantUserRole;
  nombre_usuario: string;
  historial: AssistantHistoryEntry[];
  contexto_operativo: string;
}

export interface AssistantChatResponse {
  respuesta: string;
}

export interface AssistantHistorySourceMessage {
  id?: string;
  role: 'user' | 'model' | 'assistant';
  text?: string;
  content?: string;
}

export interface AssistantOperationalDispatchLike {
  plate: string;
  company?: string;
  status?: string;
  status_label?: string;
  departure_time?: string;
  total_seats?: number;
  occupied_seats?: ReadonlyArray<number>;
  available_seats?: number;
  route_name?: string;
}

export interface AssistantOperationalAlertLike {
  type?: string;
  title?: string;
  location_label?: string;
  severity_label?: string;
  delay_minutes?: number;
  resolved?: boolean;
}

/**
 * Maps internal ViaCol roles strictly to the 4 roles accepted by FastAPI
 * POST /asistente/chat: 'pasajero' | 'conductor' | 'despachador' | 'admin'.
 */
export function normalizeAssistantRole(
  role: string | null | undefined
): AssistantUserRole {
  const cleaned = String(role ?? '')
    .trim()
    .toLowerCase();
  if (cleaned === 'admin' || cleaned === 'administrador') return 'admin';
  if (cleaned === 'despachador' || cleaned === 'dispatcher') return 'despachador';
  if (cleaned === 'conductor' || cleaned === 'driver') return 'conductor';
  return 'pasajero';
}

/**
 * Formats the last `limit` (default 6) conversation messages into the FastAPI
 * `historial` contract: `[{ role: "user" | "assistant", content: "..." }]`.
 * Excludes the synthetic welcome greeting and empty messages.
 */
export function buildAssistantHistory(
  messages: ReadonlyArray<AssistantHistorySourceMessage>,
  limit = 6
): AssistantHistoryEntry[] {
  if (!Array.isArray(messages) || limit <= 0) return [];
  const normalized: AssistantHistoryEntry[] = [];

  for (const msg of messages) {
    if (!msg || msg.id === 'welcome') continue;
    const rawContent = typeof msg.content === 'string' ? msg.content : msg.text;
    const content = String(rawContent ?? '').trim();
    if (!content) continue;
    normalized.push({
      role: msg.role === 'user' ? 'user' : 'assistant',
      content,
    });
  }

  return normalized.slice(-limit);
}

/**
 * Builds a concise operational summary of active dispatches (plates, companies,
 * statuses, seat availability) and active road alerts along the
 * Facatativá – Portal Calle 13 corridor for FastAPI `contexto_operativo`.
 */
export function buildAssistantOperationalContext(
  dispatches: ReadonlyArray<AssistantOperationalDispatchLike>,
  alerts: ReadonlyArray<AssistantOperationalAlertLike>,
  corridorName = 'Facatativá – Portal Calle 13'
): string {
  const safeDispatches = Array.isArray(dispatches) ? dispatches.slice(0, 10) : [];
  const activeAlerts = (Array.isArray(alerts) ? alerts : [])
    .filter((a) => a && !a.resolved)
    .slice(0, 8);

  const dispatchesText =
    safeDispatches.length > 0
      ? safeDispatches
          .map((d) => {
            const plate = String(d.plate || 'SIN-PLACA').trim().toUpperCase();
            const company = String(d.company || 'ViaCol').trim();
            const status = String(d.status_label || d.status || 'Activo').trim();
            const total = Number.isFinite(d.total_seats) && (d.total_seats ?? 0) > 0
              ? Number(d.total_seats)
              : 40;
            const available =
              typeof d.available_seats === 'number' && Number.isFinite(d.available_seats)
                ? Math.max(0, d.available_seats)
                : Array.isArray(d.occupied_seats)
                  ? Math.max(0, total - d.occupied_seats.length)
                  : total;
            const dep = d.departure_time ? `, salida ${d.departure_time}` : '';
            return `${plate} (${company}, estado: ${status}${dep}, ${available}/${total} cupos libres)`;
          })
          .join('; ')
      : 'Sin despachos activos registrados en este momento';

  const alertsText =
    activeAlerts.length > 0
      ? activeAlerts
          .map((a) => {
            const title = String(a.title || a.type || 'Alerta vial').trim();
            const loc = String(a.location_label || 'Corredor Calle 13').trim();
            const sev = a.severity_label ? ` [${a.severity_label}]` : '';
            const delay =
              typeof a.delay_minutes === 'number' && a.delay_minutes > 0
                ? ` (+${a.delay_minutes} min)`
                : '';
            return `${title} en ${loc}${sev}${delay}`;
          })
          .join('; ')
      : 'Sin alertas viales activas en el corredor';

  return `Corredor: ${corridorName}. Despachos activos (${safeDispatches.length}): ${dispatchesText}. Alertas viales vigentes (${activeAlerts.length}): ${alertsText}.`;
}

/**
 * Constructs the exact JSON request body for POST ${VITE_API_URL}/asistente/chat.
 */
export function buildAssistantChatPayload(params: {
  mensaje: string;
  rol_usuario: string | null | undefined;
  nombre_usuario: string | null | undefined;
  historialMessages: ReadonlyArray<AssistantHistorySourceMessage>;
  dispatches: ReadonlyArray<AssistantOperationalDispatchLike>;
  alerts: ReadonlyArray<AssistantOperationalAlertLike>;
  corridorName?: string;
}): AssistantChatRequest {
  const cleanName = String(params.nombre_usuario ?? '').trim() || 'Viajero ViaCol';
  return {
    mensaje: String(params.mensaje ?? '').trim(),
    rol_usuario: normalizeAssistantRole(params.rol_usuario),
    nombre_usuario: cleanName,
    historial: buildAssistantHistory(params.historialMessages, 6),
    contexto_operativo: buildAssistantOperationalContext(
      params.dispatches,
      params.alerts,
      params.corridorName || 'Facatativá – Portal Calle 13'
    ),
  };
}

/**
 * Extracts `response.respuesta` from FastAPI POST /asistente/chat response.
 */
export function extractAssistantReplyText(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const candidates = [rec.respuesta, rec.reply, rec.message];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

/**
 * Returns exactly 3 role-adapted quick suggestion prompts for the ViaCol Assistant.
 */
export function getAssistantQuickSuggestions(
  role: string | null | undefined,
  language: 'es' | 'en'
): [string, string, string] {
  const normalizedRole = normalizeAssistantRole(role);

  if (language === 'en') {
    switch (normalizedRole) {
      case 'conductor':
        return [
          'What road alerts are active on Calle 13 now?',
          'How do I report an incident or full capacity?',
          'How do I sync offline GPS coordinates?',
        ];
      case 'despachador':
        return [
          'Summary of active dispatches and open seats',
          'Which alerts are delaying the Calle 13 corridor?',
          'What is the minimum headway between departures?',
        ];
      case 'admin':
        return [
          'Operational summary of fleet and active alerts',
          'How is current corridor occupancy performing?',
          'Which Calle 13 incidents need priority attention?',
        ];
      case 'pasajero':
      default:
        return [
          'When is the next bus to Portal Calle 13?',
          'Are there traffic alerts on Calle 13 right now?',
          'How do I buy and board with my QR ticket?',
        ];
    }
  }

  switch (normalizedRole) {
    case 'conductor':
      return [
        '¿Qué alertas viales hay en la Calle 13 ahora?',
        '¿Cómo reporto un incidente o cupo lleno?',
        '¿Cómo sincronizo el GPS si pierdo señal?',
      ];
    case 'despachador':
      return [
        'Resumen de buses despachados y cupos libres',
        '¿Qué alertas retrasan el corredor Calle 13?',
        '¿Cuál es el intervalo mínimo entre salidas?',
      ];
    case 'admin':
      return [
        'Resumen operativo de flota y alertas activas',
        '¿Cómo está la ocupación actual del corredor?',
        '¿Qué incidentes en Calle 13 requieren atención?',
      ];
    case 'pasajero':
    default:
      return [
        '¿Cuál es el próximo bus a Portal Calle 13?',
        '¿Hay trancón o alertas en la Calle 13 ahora?',
        '¿Cómo compro y abordo con mi tiquete QR?',
      ];
  }
}

