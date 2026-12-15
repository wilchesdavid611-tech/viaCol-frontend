import {
  INITIAL_ALERTS,
  INITIAL_DISPATCHES,
  INITIAL_DRIVERS,
  INITIAL_LIVE_BUSES,
  INITIAL_OCCUPIED_SEATS,
  INITIAL_ROUTES,
  INITIAL_TICKETS,
  INITIAL_VEHICLES,
  PAYMENT_METHODS,
} from '../data/seedData';
import type {
  AdminMetricsResponse,
  AdminUserRecord,
  AlertSeverity,
  AlertType,
  AuthResponse,
  BackendHealthStatus,
  CreateAlertRequest,
  CreateRouteRequest,
  CreateVehicleRequest,
  DigitalTicket,
  DispatchRecord,
  DriverOption,
  FrequencyResponse,
  LiveBus,
  MasterRoute,
  PaymentMethod,
  RescheduleTicketRequest,
  RoadAlert,
  SeatLockResponse,
  SeatMapResponse,
  StopEtaResponse,
  TelemetryPoint,
  TicketBoardingResult,
  TicketPurchaseRequest,
  TripSummary,
  UpdateVehicleRequest,
  UserProfile,
  UserRole,
  Vehicle,
} from '../types/viacol';
import {
  normalizeAdminMetrics,
  normalizeAdminUsers,
} from '../utils/adminAndAssistantLogic';
import {
  buildBackendHealthStatus,
  createJwtHttpExecutor,
  extractAuthTokens,
  normalizeUserProfile,
  resolveApiBaseUrl,
  sanitizeApiBaseUrl,
} from '../utils/apiAuthHelpers';
import {
  normalizeDigitalTicket,
  normalizePaymentMethods,
  normalizeSeatMapResponse,
  normalizeVehicle,
  type SeatMapBusFallback,
} from '../utils/fastapiAdapters';
import {
  buildRescheduleRequestBody,
  filterActiveNonFinishedDispatches,
  normalizeActiveDispatches,
  resolveUnifiedActiveDispatches,
} from '../utils/rescheduleLogic';
import {
  type AssistantChatRequest,
  type AssistantChatResponse,
  buildCreateRoadAlertPayload,
  buildStartDriverTripPayload,
  buildTicketPurchasePayload,
  extractAssistantReplyText,
  normalizeFastApiAlertType,
} from '../utils/apiPayloadBuilders';
import {
  buildCreateDispatchPayload,
  formatFastApiErrorDetail,
  normalizeDriverStartResponse,
  resolveSafeDriverBus,
} from '../utils/operationalFixes';
import {
  buildBusSeatMatrix,
  calculateStopEtaMinutes,
  createTicketQrPayload,
  evaluateHeadway,
  evaluateRouteDeviation,
  evaluateTelemetryStatus,
  interpolateAlongPolyline,
} from '../utils/transitLogic';

const API_URL_STORAGE_KEY = 'viacol_api_url';
const API_URL_ENV_SNAPSHOT_KEY = 'viacol_api_url_env_snapshot';
const TOKEN_STORAGE_KEY = 'viacol_jwt_token';
const REFRESH_TOKEN_STORAGE_KEY = 'viacol_refresh_token';

export type BackendConnectionMode = 'live' | 'local';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  const cleanedEnv = sanitizeApiBaseUrl(envUrl);
  if (cleanedEnv) return cleanedEnv;
  const stored =
    typeof window !== 'undefined' ? window.localStorage.getItem(API_URL_STORAGE_KEY) : null;
  const snapshot =
    typeof window !== 'undefined' ? window.localStorage.getItem(API_URL_ENV_SNAPSHOT_KEY) : null;
  return resolveApiBaseUrl(stored, envUrl, snapshot);
}

export function setApiBaseUrl(url: string): void {
  const cleaned = sanitizeApiBaseUrl(url);
  const cleanEnv = sanitizeApiBaseUrl(import.meta.env.VITE_API_URL as string | undefined);
  if (typeof window !== 'undefined') {
    if (cleaned) {
      window.localStorage.setItem(API_URL_STORAGE_KEY, cleaned);
      window.localStorage.setItem(API_URL_ENV_SNAPSHOT_KEY, cleanEnv);
    } else {
      window.localStorage.removeItem(API_URL_STORAGE_KEY);
      window.localStorage.removeItem(API_URL_ENV_SNAPSHOT_KEY);
    }
  }
  backendProbeState = 'unknown';
}

export function getWsBaseUrl(): string {
  const apiUrl = getApiBaseUrl();
  const cleanEnvApi = sanitizeApiBaseUrl(import.meta.env.VITE_API_URL as string | undefined);
  const cleanEnvWs = sanitizeApiBaseUrl(import.meta.env.VITE_WS_URL as string | undefined);
  // If user configured a manual API override different from VITE_API_URL, derive WS from that override
  if (cleanEnvApi && apiUrl !== cleanEnvApi) {
    return apiUrl.replace(/^http/, 'ws');
  }
  if (cleanEnvWs) return cleanEnvWs;
  return apiUrl.replace(/^http/, 'ws');
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null, refreshToken?: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
  if (refreshToken !== undefined) {
    if (refreshToken) {
      window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, refreshToken);
    } else {
      window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    }
  }
}

export function clearStoredTokens(): void {
  setStoredToken(null, null);
}

// Session expiration listeners triggered by the 401 JWT interceptor when refresh fails
const sessionExpiredListeners = new Set<(reason?: string) => void>();

export function subscribeSessionExpired(cb: (reason?: string) => void): () => void {
  sessionExpiredListeners.add(cb);
  return () => sessionExpiredListeners.delete(cb);
}

function notifySessionExpired(reason?: string) {
  sessionExpiredListeners.forEach((cb) => cb(reason));
}

// Centralized HTTP client with automatic Authorization: Bearer <token> & 401 -> POST /usuarios/refresh retry
const executeAuthorizedFetch = createJwtHttpExecutor({
  fetchImpl: (...args) => fetch(...args),
  getBaseUrl: getApiBaseUrl,
  getAccessToken: getStoredToken,
  getRefreshToken: getStoredRefreshToken,
  setTokens: setStoredToken,
  onSessionExpired: notifySessionExpired,
});

// Operational corridor cache (for map geometry / preview resilience when FastAPI is offline).
// NOTE: Authentication & user profiles NEVER use simulated in-memory users.
class LocalBackendState {
  routes: MasterRoute[] = INITIAL_ROUTES.map((r) => ({
    ...r,
    polyline: [...r.polyline],
    stops: r.stops.map((s) => ({ ...s })),
  }));
  vehicles: Vehicle[] = INITIAL_VEHICLES.map((v) => ({ ...v }));
  drivers: DriverOption[] = INITIAL_DRIVERS.map((d) => ({ ...d }));
  liveBuses: LiveBus[] = INITIAL_LIVE_BUSES.map((b) => ({ ...b }));
  occupiedSeats: Record<string, number[]> = Object.fromEntries(
    Object.entries(INITIAL_OCCUPIED_SEATS).map(([k, v]) => [k, [...v]])
  );
  lockedSeats: Record<string, Record<number, number>> = {};
  tickets: DigitalTicket[] = INITIAL_TICKETS.map((t) => ({ ...t }));
  alerts: RoadAlert[] = INITIAL_ALERTS.map((a) => ({ ...a }));
  dispatches: DispatchRecord[] = INITIAL_DISPATCHES.map((d) => ({ ...d }));
  lastDispatchTimestampMs = Date.now() - 220 * 1000;
  gpsPointsSyncedCount: Record<string, number> = { 'dsp-9021': 42 };
  tripStartTimes: Record<string, number> = { 'dsp-9021': Date.now() - 32 * 60 * 1000 };
  adminUsers: AdminUserRecord[] = [
    {
      id: 'usr-admin-01',
      username: 'admin@viacol.co',
      full_name: 'Sofía Mendoza (Dirección Flota)',
      email: 'admin@viacol.co',
      document_id: 'CC 52.890.112',
      role: 'admin',
      is_active: true,
    },
    {
      id: 'usr-dsp-01',
      username: 'despacho.faca',
      full_name: 'Andrés Castellanos',
      email: 'despacho.faca@viacol.co',
      document_id: 'CC 80.145.320',
      role: 'despachador',
      is_active: true,
    },
    {
      id: 'usr-cond-01',
      username: 'carlos.rodriguez',
      full_name: 'Carlos Rodríguez',
      email: 'carlos.rodriguez@viacol.co',
      document_id: 'CC 1.024.589.010',
      role: 'conductor',
      is_active: true,
    },
    {
      id: 'usr-pas-01',
      username: 'david.morales',
      full_name: 'David Morales',
      email: 'david.morales@correo.co',
      document_id: 'CC 1.020.485.912',
      role: 'pasajero_registrado',
      is_active: true,
    },
  ];
}

const localState = new LocalBackendState();
let lastConnectionMode: BackendConnectionMode = 'local';
let backendProbeState: 'unknown' | 'live' | 'unreachable' = 'unknown';
let lastBackendHealth: BackendHealthStatus = {
  status: 'checking',
  label: 'Verificando conexión...',
  baseUrl: getApiBaseUrl(),
};

const modeListeners = new Set<(mode: BackendConnectionMode) => void>();
const healthListeners = new Set<(health: BackendHealthStatus) => void>();
const ticketsChangedListeners = new Set<() => void>();

export function getConnectionMode(): BackendConnectionMode {
  return lastConnectionMode;
}

export function getBackendHealth(): BackendHealthStatus {
  return lastBackendHealth;
}

export function subscribeConnectionMode(cb: (mode: BackendConnectionMode) => void): () => void {
  modeListeners.add(cb);
  return () => modeListeners.delete(cb);
}

export function subscribeBackendHealth(cb: (health: BackendHealthStatus) => void): () => void {
  healthListeners.add(cb);
  return () => healthListeners.delete(cb);
}

export function subscribeTicketsChanged(cb: () => void): () => void {
  ticketsChangedListeners.add(cb);
  return () => ticketsChangedListeners.delete(cb);
}

function notifyTicketsChanged() {
  ticketsChangedListeners.forEach((cb) => cb());
}

function updateConnectionMode(mode: BackendConnectionMode) {
  if (lastConnectionMode !== mode) {
    lastConnectionMode = mode;
    modeListeners.forEach((cb) => cb(mode));
  }
}

function updateBackendHealth(next: BackendHealthStatus) {
  lastBackendHealth = next;
  healthListeners.forEach((cb) => cb(next));
}

async function parseErrorDetail(response: Response): Promise<string> {
  try {
    const body = await response.json();
    return formatFastApiErrorDetail(body, response.status);
  } catch {
    return `Error HTTP ${response.status}`;
  }
}

/**
 * Live health probe against FastAPI root endpoint (GET /).
 * Displays "Conectado: Supabase Cloud (PostgreSQL)" when HTTP 200 is returned.
 */
export async function checkBackendHealth(
  language: 'es' | 'en' = 'es'
): Promise<BackendHealthStatus> {
  const baseUrl = getApiBaseUrl();
  updateBackendHealth({
    status: 'checking',
    label: language === 'en' ? 'Checking connection...' : 'Verificando conexión...',
    baseUrl,
  });

  try {
    const response = await executeAuthorizedFetch('/', {
      method: 'GET',
      skipAuth: true,
      timeoutMs: 3000,
    });

    if (response.ok) {
      const payload = await response.json().catch(() => ({}));
      backendProbeState = 'live';
      updateConnectionMode('live');
      const healthy = buildBackendHealthStatus(true, baseUrl, payload, language);
      updateBackendHealth(healthy);
      return healthy;
    }

    const detail = await parseErrorDetail(response);
    backendProbeState = 'unreachable';
    updateConnectionMode('local');
    const unhealthy = buildBackendHealthStatus(false, baseUrl, undefined, language, detail);
    updateBackendHealth(unhealthy);
    return unhealthy;
  } catch {
    backendProbeState = 'unreachable';
    updateConnectionMode('local');
    const offline = buildBackendHealthStatus(
      false,
      baseUrl,
      undefined,
      language,
      language === 'en'
        ? `FastAPI server unreachable at ${baseUrl}`
        : `No se pudo conectar con FastAPI en ${baseUrl}`
    );
    updateBackendHealth(offline);
    return offline;
  }
}

/**
 * Strict FastAPI request (no silent simulated fallback). Used for Authentication,
 * JWT profile hydration, registration, and persistent user preferences.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; timeoutMs?: number } = {}
): Promise<T> {
  try {
    const response = await executeAuthorizedFetch(path, options);
    if (!response.ok) {
      const detail = await parseErrorDetail(response);
      backendProbeState = 'live';
      updateConnectionMode('live');
      throw new ApiError(detail, response.status);
    }

    backendProbeState = 'live';
    updateConnectionMode('live');
    if (lastBackendHealth.status !== 'connected') {
      updateBackendHealth(buildBackendHealthStatus(true, getApiBaseUrl(), undefined, 'es'));
    }

    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    backendProbeState = 'unreachable';
    updateConnectionMode('local');
    const baseUrl = getApiBaseUrl();
    updateBackendHealth(
      buildBackendHealthStatus(
        false,
        baseUrl,
        undefined,
        'es',
        `No se pudo conectar con el servidor FastAPI (${baseUrl}).`
      )
    );
    throw new ApiError(
      `No se pudo conectar con el backend FastAPI en ${baseUrl}. Verifica que el servidor esté encendido y con CORS habilitado.`,
      0
    );
  }
}

async function requestWithFallback<T>(
  path: string,
  options: RequestInit,
  localFallback: () => T | Promise<T>,
  config: { alwaysAttemptLive?: boolean; timeoutMs?: number } = {}
): Promise<T> {
  const { alwaysAttemptLive = false, timeoutMs = 4000 } = config;
  if (!alwaysAttemptLive && backendProbeState === 'unreachable') {
    updateConnectionMode('local');
    return await localFallback();
  }

  try {
    const response = await executeAuthorizedFetch(path, {
      ...options,
      timeoutMs,
    });

    if (!response.ok) {
      const detail = await parseErrorDetail(response);
      backendProbeState = 'live';
      updateConnectionMode('live');
      throw new ApiError(detail, response.status);
    }

    backendProbeState = 'live';
    updateConnectionMode('live');
    if (lastBackendHealth.status !== 'connected') {
      updateBackendHealth(buildBackendHealthStatus(true, getApiBaseUrl(), undefined, 'es'));
    }
    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (!alwaysAttemptLive) {
      backendProbeState = 'unreachable';
    }
    updateConnectionMode('local');
    return await localFallback();
  }
}

// ---------- 1. USUARIOS & AUTENTICACIÓN JWT REAL (FASTAPI + SUPABASE) ----------

export async function getUserProfile(): Promise<UserProfile> {
  const raw = await apiRequest<unknown>('/usuarios/perfil', { method: 'GET' });
  return normalizeUserProfile(raw);
}

export async function loginJson(username: string, password: string): Promise<AuthResponse> {
  const rawAuth = await apiRequest<unknown>('/usuarios/login-json', {
    method: 'POST',
    skipAuth: true,
    timeoutMs: 20000,
    body: JSON.stringify({
      username: username.trim(),
      password,
    }),
  });

  const { accessToken, refreshToken, tokenType, embeddedUser } = extractAuthTokens(rawAuth);
  if (!accessToken) {
    throw new ApiError('El servidor no devolvió un token de acceso válido.', 502);
  }

  setStoredToken(accessToken, refreshToken ?? null);

  // Immediately hydrate authoritative user profile from GET /usuarios/perfil
  let profile: UserProfile;
  try {
    profile = await getUserProfile();
  } catch (err) {
    if (embeddedUser) {
      profile = embeddedUser;
    } else {
      clearStoredTokens();
      throw err;
    }
  }

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: tokenType,
    user: profile,
  };
}

export async function registerUser(payload: {
  full_name: string;
  username: string;
  password: string;
  role: UserRole;
  document_id?: string;
  email?: string;
}): Promise<AuthResponse> {
  const cleanedUsername = payload.username.trim();
  const cleanedFullName = payload.full_name.trim();
  const cleanedDocument = payload.document_id?.trim() || undefined;
  const cleanedEmail = payload.email?.trim() || undefined;

  const rawReg = await apiRequest<unknown>('/usuarios/registro', {
    method: 'POST',
    skipAuth: true,
    timeoutMs: 20000,
    body: JSON.stringify({
      username: cleanedUsername,
      password: payload.password,
      full_name: cleanedFullName,
      nombre_completo: cleanedFullName,
      role: payload.role,
      rol: payload.role,
      document_id: cleanedDocument,
      cedula: cleanedDocument,
      email: cleanedEmail,
      correo: cleanedEmail,
    }),
  });

  const { accessToken, refreshToken, tokenType, embeddedUser } = extractAuthTokens(rawReg);

  if (accessToken) {
    setStoredToken(accessToken, refreshToken ?? null);
    let profile: UserProfile;
    try {
      profile = await getUserProfile();
    } catch {
      profile = embeddedUser ?? normalizeUserProfile(rawReg);
    }
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: tokenType,
      user: profile,
    };
  }

  // If FastAPI /usuarios/registro returns 201 User without token, immediately sign in via /usuarios/login-json
  return loginJson(cleanedUsername, payload.password);
}

export async function updateUserFavorites(
  favorite_stops: string[],
  push_alerts_enabled: boolean
): Promise<UserProfile> {
  const raw = await apiRequest<unknown>('/usuarios/favoritos', {
    method: 'PUT',
    body: JSON.stringify({
      favorite_stops,
      paraderos_favoritos: favorite_stops,
      push_alerts_enabled,
      alertas_push: push_alerts_enabled,
    }),
  });
  return normalizeUserProfile(raw);
}

// ---------- 2. CORREDORES, BUSES EN VIVO & ETA (ESTILO MOOVIT) ----------

export async function getCorridors(): Promise<MasterRoute[]> {
  const raw = await requestWithFallback<unknown>(
    '/corredores',
    { method: 'GET' },
    () => localState.routes.map((r) => ({ ...r, polyline: [...r.polyline], stops: r.stops.map((s) => ({ ...s })) })),
    { alwaysAttemptLive: true, timeoutMs: 8000 }
  );

  const recRaw = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const list = Array.isArray(raw)
    ? raw
    : recRaw
      ? Array.isArray(recRaw.corredores)
        ? (recRaw.corredores as unknown[])
        : Array.isArray(recRaw.rutas)
          ? (recRaw.rutas as unknown[])
          : Array.isArray(recRaw.routes)
            ? (recRaw.routes as unknown[])
            : Array.isArray(recRaw.data)
              ? (recRaw.data as unknown[])
              : localState.routes
      : localState.routes;

  return list.map((item, idx) => {
    const r = (item ?? {}) as Record<string, unknown>;
    const fallback = localState.routes[idx] || localState.routes[0];
    const rawStops: unknown[] = Array.isArray(r.stops ?? r.paraderos)
      ? ((r.stops ?? r.paraderos) as unknown[])
      : fallback.stops;

    const stops = rawStops.map((rawStop, sIdx) => {
      const s = (rawStop ?? {}) as Record<string, unknown>;
      const fbStop = fallback.stops[sIdx];
      const rawFlow = String(s.flow_status ?? fbStop?.flow_status ?? 'Flujo Normal');
      const flowStatus: 'Flujo Normal' | 'Tráfico Moderado' | 'Congestión Alta' =
        rawFlow === 'Tráfico Moderado' || rawFlow === 'Congestión Alta' ? rawFlow : 'Flujo Normal';
      return {
        id: String(s.id ?? s.codigo ?? fbStop?.id ?? `stop-${sIdx + 1}`),
        code: String(s.code ?? s.codigo ?? s.id ?? fbStop?.code ?? `STOP-${sIdx + 1}`),
        name: String(s.name ?? s.nombre ?? fbStop?.name ?? `Paradero ${sIdx + 1}`),
        municipality: String(s.municipality ?? s.municipio ?? fbStop?.municipality ?? 'Sabana Occidente'),
        lat: Number(s.lat ?? s.latitud ?? fbStop?.lat ?? 4.71),
        lng: Number(s.lng ?? s.lon ?? s.longitud ?? fbStop?.lng ?? -74.23),
        order: Number(s.order ?? s.orden ?? fbStop?.order ?? sIdx + 1),
        km_from_start: Number(s.km_from_start ?? s.km ?? fbStop?.km_from_start ?? sIdx * 6),
        direction_label: String(s.direction_label ?? fbStop?.direction_label ?? 'Sentido Bogotá (Calle 13)'),
        flow_status: flowStatus,
      };
    });

    const rawPoly = Array.isArray(r.polyline ?? r.polilinea)
      ? ((r.polyline ?? r.polilinea) as unknown[])
      : [];

    const normalizedPoly = rawPoly
      .map((pt) => {
        if (Array.isArray(pt) && pt.length >= 2) {
          const lat = Number(pt[0]);
          const lng = Number(pt[1]);
          return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
        }
        if (pt && typeof pt === 'object') {
          const o = pt as Record<string, unknown>;
          const lat = Number(o.lat ?? o.latitud);
          const lng = Number(o.lng ?? o.lon ?? o.longitud);
          return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
        }
        return null;
      })
      .filter((pt): pt is { lat: number; lng: number } => pt !== null);

    const resolvedRouteId = String(r.id ?? r.route_id ?? fallback.id).trim() || fallback.id;
    return {
      ...fallback,
      id: resolvedRouteId,
      code: String(r.code ?? r.codigo ?? resolvedRouteId ?? fallback.code),
      name: String(r.name ?? r.nombre ?? fallback.name),
      origin: String(r.origin ?? r.origen ?? fallback.origin),
      destination: String(r.destination ?? r.destino ?? fallback.destination),
      base_fare_cop: Number(r.base_fare_cop ?? r.tarifa_base ?? fallback.base_fare_cop),
      distance_km: Number(r.distance_km ?? r.distancia_km ?? fallback.distance_km),
      corridor_avg_speed_kmh: Number(
        r.corridor_avg_speed_kmh ?? r.velocidad_promedio ?? fallback.corridor_avg_speed_kmh
      ),
      status_summary: String(r.status_summary ?? fallback.status_summary),
      delay_summary_min: Number(r.delay_summary_min ?? fallback.delay_summary_min),
      stops: stops.length > 0 ? stops : fallback.stops,
      polyline:
        normalizedPoly.length >= 2
          ? normalizedPoly
          : stops.length >= 2
            ? stops.map((s) => ({ lat: s.lat, lng: s.lng }))
            : fallback.polyline,
    };
  });
}

export async function getLiveBuses(routeId: string): Promise<LiveBus[]> {
  const raw = await requestWithFallback<unknown>(
    `/corredores/${routeId}/buses-en-vivo`,
    { method: 'GET' },
    () => localState.liveBuses.filter((b) => b.route_id === routeId).map((b) => ({ ...b })),
    { alwaysAttemptLive: true, timeoutMs: 8000 }
  );

  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).buses)
      ? ((raw as Record<string, unknown>).buses as unknown[])
      : [];

  return list
    .map((item, idx): LiveBus | null => {
      const b = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawId = b.id ?? b.dispatch_id ?? b.despacho_id;
      const dispatchId = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';
      if (!dispatchId) return null;

      const totalSeats = Number(b.total_seats ?? b.total_capacity ?? b.capacidad ?? 40);
      const safeTotal = Number.isFinite(totalSeats) && totalSeats > 0 ? totalSeats : 40;
      const availSeats = Number(b.available_seats ?? b.sillas_disponibles ?? safeTotal);
      const safeAvail = Number.isFinite(availSeats)
        ? Math.max(0, Math.min(safeTotal, availSeats))
        : safeTotal;
      const speed = Number(b.speed_kmh ?? b.velocidad ?? 42);
      const heading = Number(b.heading ?? b.heading_deg ?? b.rumbo ?? 110);
      const fare = Number(b.fare_cop ?? b.price_cop ?? b.tarifa_base ?? 8500);
      const isFull = Boolean(b.is_full ?? b.cupo_lleno ?? safeAvail <= 0);
      const plate = String(b.vehicle_plate ?? b.plate ?? b.placa ?? '')
        .trim()
        .toUpperCase();

      return {
        dispatch_id: dispatchId,
        route_id: String(b.route_id ?? routeId),
        vehicle_id: String(b.vehicle_id ?? plate ?? `veh-${idx + 1}`),
        plate: plate || `BUS-${idx + 1}`,
        internal_number: String(b.internal_number ?? b.numero_interno ?? '').trim(),
        company: String(b.company ?? b.empresa ?? 'ViaCol').trim(),
        service_type: String(b.service_type ?? b.tipo_servicio ?? 'Servicio Directo'),
        line_name: String(b.line_name ?? b.linea ?? 'Corredor Calle 13'),
        driver_name: String(b.driver_name ?? b.conductor ?? 'Conductor asignado'),
        lat: Number(b.lat ?? b.latitud ?? 4.715),
        lng: Number(b.lng ?? b.lon ?? b.longitud ?? -74.24),
        heading: Number.isFinite(heading) ? heading : 110,
        speed_kmh: Number.isFinite(speed) ? speed : 42,
        total_seats: safeTotal,
        available_seats: isFull ? 0 : safeAvail,
        fare_cop: Number.isFinite(fare) ? fare : 8500,
        is_full: isFull,
        is_deviated: Boolean(b.is_deviated ?? false),
        deviation_meters: Number(b.deviation_meters ?? 0),
        signal_attenuated: Boolean(b.signal_attenuated ?? false),
        last_report_seconds_ago: Number(b.last_report_seconds_ago ?? 3),
        delay_warning: Boolean(b.delay_warning ?? Number(b.delay_minutes ?? 0) > 3),
        stationary_seconds: Number(b.stationary_seconds ?? 0),
        status_label: String(b.status_label ?? (isFull ? 'Cupo lleno' : 'En tránsito')),
        departure_time: String(b.departure_time ?? b.hora_salida ?? '--:--'),
        estimated_arrival_time: String(b.estimated_arrival_time ?? '--:--'),
        next_stop_id: String(b.next_stop_id ?? 'STOP-MOSQ-01'),
        next_stop_name: String(b.next_stop_name ?? 'Mosquera Centro'),
        route_progress: Number(b.route_progress ?? 0.5),
      };
    })
    .filter((b): b is LiveBus => b !== null);
}

export async function getStopEta(routeId: string, stopId: string): Promise<StopEtaResponse> {
  return requestWithFallback<StopEtaResponse>(
    `/paraderos/${routeId}/${stopId}/eta`,
    { method: 'GET' },
    () => {
      const route = localState.routes.find((r) => r.id === routeId) || localState.routes[0];
      const stop = route.stops.find((s) => s.id === stopId) || route.stops[2] || route.stops[0];
      const buses = localState.liveBuses
        .filter((b) => b.route_id === route.id)
        .map((bus) => {
          const telemetry = evaluateTelemetryStatus(bus.last_report_seconds_ago, bus.stationary_seconds);
          const etaMinutes = calculateStopEtaMinutes(bus, stop);

          return {
            dispatch_id: bus.dispatch_id,
            plate: bus.plate,
            internal_number: bus.internal_number,
            company: bus.company,
            service_type: bus.service_type,
            eta_minutes: etaMinutes,
            available_seats: bus.is_full ? 0 : bus.available_seats,
            total_seats: bus.total_seats,
            fare_cop: bus.fare_cop,
            is_full: bus.is_full || bus.available_seats <= 0,
            delay_warning: telemetry.delayWarning || bus.delay_warning,
            delay_reason:
              telemetry.delayWarning || bus.delay_warning
                ? 'Retraso detectado: detenido > 3 min en glorieta por tráfico lento.'
                : undefined,
            signal_attenuated: telemetry.signalAttenuated || bus.signal_attenuated,
            last_report_minutes: telemetry.signalAttenuated ? telemetry.lastReportMinutes : undefined,
            status_label: bus.is_full
              ? 'Cupo lleno'
              : etaMinutes <= 5
                ? 'Aproximándose'
                : 'En tránsito',
            next_service_minutes: bus.is_full ? etaMinutes + 8 : undefined,
          };
        })
        .sort((a, b) => a.eta_minutes - b.eta_minutes)
        .slice(0, 4);

      return {
        route_id: route.id,
        stop_id: stop.id,
        stop_name: stop.name,
        updated_at: new Date().toISOString(),
        buses,
      };
    }
  );
}

/**
 * Connects to WS /ws/corredor/{route_id} with automatic reconnection.
 * When local FastAPI is unavailable, runs a smooth deterministic live corridor ticker
 * moving buses along the Facatativá - Bogotá Calle 13 polyline every 3.5 seconds.
 */
export function createCorridorWebSocket(
  routeId: string,
  onBusesUpdate: (buses: LiveBus[]) => void,
  onStatusChange: (status: 'connected' | 'reconnecting' | 'simulated') => void
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let simTimer: ReturnType<typeof setInterval> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const startLocalSimulation = () => {
    if (simTimer || closed) return;
    onStatusChange('simulated');
    simTimer = setInterval(() => {
      if (closed) return;
      const route = localState.routes.find((r) => r.id === routeId) || localState.routes[0];
      localState.liveBuses = localState.liveBuses.map((bus) => {
        if (bus.route_id !== route.id) return bus;
        const step = bus.delay_warning ? 0.002 : 0.008;
        const nextProgress = bus.route_progress + step > 0.96 ? 0.08 : bus.route_progress + step;
        const pos = interpolateAlongPolyline(route.polyline, nextProgress);
        const latOffset = bus.is_deviated ? 0.0021 : 0;
        const nextLat = pos.lat + latOffset;
        const dev = evaluateRouteDeviation({ lat: nextLat, lng: pos.lng }, route.polyline);
        const nextStopIdx = Math.min(
          route.stops.length - 1,
          Math.max(1, Math.ceil(nextProgress * (route.stops.length - 1)))
        );
        const nextStop = route.stops[nextStopIdx];

        return {
          ...bus,
          lat: nextLat,
          lng: pos.lng,
          heading: pos.heading,
          route_progress: nextProgress,
          deviation_meters: dev.distanceMeters,
          is_deviated: dev.isDeviated,
          next_stop_id: nextStop?.id ?? bus.next_stop_id,
          next_stop_name: nextStop?.name ?? bus.next_stop_name,
        };
      });
      onBusesUpdate(localState.liveBuses.filter((b) => b.route_id === routeId).map((b) => ({ ...b })));
    }, 3500);
  };

  const connect = () => {
    if (closed) return;
    if (backendProbeState === 'unreachable') {
      startLocalSimulation();
      return;
    }
    try {
      ws = new WebSocket(`${getWsBaseUrl()}/ws/corredor/${routeId}`);
      const connectGuard = setTimeout(() => {
        if (ws && ws.readyState !== WebSocket.OPEN) {
          ws.close();
          startLocalSimulation();
        }
      }, 1200);

      ws.onopen = () => {
        clearTimeout(connectGuard);
        if (simTimer) {
          clearInterval(simTimer);
          simTimer = null;
        }
        onStatusChange('connected');
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (Array.isArray(payload.buses)) {
            onBusesUpdate(payload.buses);
          } else if (payload.dispatch_id) {
            localState.liveBuses = localState.liveBuses.map((b) =>
              b.dispatch_id === payload.dispatch_id
                ? {
                    ...b,
                    lat: payload.lat ?? b.lat,
                    lng: payload.lng ?? b.lng,
                    heading: payload.heading ?? b.heading,
                    speed_kmh: payload.spd ?? b.speed_kmh,
                    is_full: payload.full ?? b.is_full,
                    is_deviated: payload.dev ?? b.is_deviated,
                  }
                : b
            );
            onBusesUpdate([...localState.liveBuses]);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        clearTimeout(connectGuard);
        startLocalSimulation();
      };

      ws.onclose = () => {
        clearTimeout(connectGuard);
        if (!closed && !simTimer) {
          onStatusChange('reconnecting');
          reconnectTimer = setTimeout(startLocalSimulation, 1000);
        }
      };
    } catch {
      startLocalSimulation();
    }
  };

  connect();

  return () => {
    closed = true;
    if (ws) ws.close();
    if (simTimer) clearInterval(simTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
  };
}

// ---------- 3. SELECCIÓN DE SILLAS, PAGOS & TIQUETES QR (ESTILO REDBUS) ----------

export async function getPaymentMethods(): Promise<PaymentMethod[]> {
  const raw = await requestWithFallback<unknown>(
    '/tiquetes/metodos-pago',
    { method: 'GET' },
    () => PAYMENT_METHODS.map((m) => ({ ...m }))
  );
  const normalized = normalizePaymentMethods(raw);
  return normalized.length > 0 ? normalized : PAYMENT_METHODS.map((m) => ({ ...m }));
}

export async function getBusSeatMap(
  dispatchId: string,
  busFallback?: SeatMapBusFallback
): Promise<SeatMapResponse> {
  const cleanId = String(dispatchId || '').trim();
  if (!cleanId) {
    throw new ApiError('Despacho o bus no encontrado.', 404);
  }
  const raw = await requestWithFallback<unknown>(
    `/tiquetes/bus/${encodeURIComponent(cleanId)}/asientos`,
    { method: 'GET' },
    () => {
      const bus = localState.liveBuses.find((b) => b.dispatch_id === cleanId);
      if (!bus) {
        throw new ApiError('Despacho o bus no encontrado.', 404);
      }
      const occupied = localState.occupiedSeats[bus.dispatch_id] || [];
      const locks = localState.lockedSeats[bus.dispatch_id] || {};
      const now = Date.now();
      const baseSeats = buildBusSeatMatrix(bus.total_seats, occupied).map((s) => {
        const exp = locks[s.seat_number];
        if (s.status === 'disponible' && exp && exp > now) {
          return {
            ...s,
            status: 'bloqueado' as const,
            price_cop: bus.fare_cop,
            locked_until: new Date(exp).toISOString(),
          };
        }
        return { ...s, price_cop: bus.fare_cop };
      });
      const freeCount = baseSeats.filter((s) => s.status === 'disponible').length;

      return {
        dispatch_id: bus.dispatch_id,
        plate: bus.plate,
        internal_number: bus.internal_number,
        company: bus.company,
        line_name: bus.line_name,
        origin: 'Term. Facatativá',
        destination: 'Bogotá Calle 13 (Portal)',
        departure_time: bus.departure_time,
        arrival_time: bus.estimated_arrival_time,
        fare_cop: bus.fare_cop,
        total_seats: bus.total_seats,
        available_seats: bus.is_full ? 0 : freeCount,
        is_full: bus.is_full || freeCount === 0,
        seats: baseSeats,
      } as unknown as Record<string, unknown>;
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );
  return normalizeSeatMapResponse(raw, cleanId, busFallback);
}

export async function lockBusSeat(
  dispatchId: string,
  seatNumber: number
): Promise<SeatLockResponse> {
  const cleanId = String(dispatchId || '').trim();
  const raw = await requestWithFallback<Record<string, unknown>>(
    `/tiquetes/bus/${encodeURIComponent(cleanId)}/bloquear-silla`,
    {
      method: 'POST',
      body: JSON.stringify({
        seat_number: seatNumber,
        numero_silla: seatNumber,
      }),
    },
    () => {
      const bus = localState.liveBuses.find((b) => b.dispatch_id === cleanId);
      if (!bus) {
        throw new ApiError('Despacho o bus no encontrado.', 404);
      }
      const occupied = localState.occupiedSeats[bus.dispatch_id] || [];
      if (bus.is_full || occupied.includes(seatNumber)) {
        throw new ApiError(`La silla #${seatNumber} ya no está disponible.`, 409);
      }
      const ttlSeconds = 300;
      const expiresAtMs = Date.now() + ttlSeconds * 1000;
      localState.lockedSeats[bus.dispatch_id] = {
        ...(localState.lockedSeats[bus.dispatch_id] || {}),
        [seatNumber]: expiresAtMs,
      };
      return {
        dispatch_id: bus.dispatch_id,
        seat_number: seatNumber,
        status: 'bloqueado',
        expires_at: new Date(expiresAtMs).toISOString(),
        ttl_seconds: ttlSeconds,
      };
    }
  );

  const ttlSeconds = Number(raw.ttl_seconds ?? raw.segundos_restantes ?? 300) || 300;
  const expiresAt =
    typeof raw.expires_at === 'string'
      ? raw.expires_at
      : new Date(Date.now() + ttlSeconds * 1000).toISOString();

  return {
    dispatch_id: String(raw.dispatch_id ?? cleanId),
    seat_number: Number(raw.seat_number ?? seatNumber),
    status: 'bloqueado',
    expires_at: expiresAt,
    ttl_seconds: ttlSeconds,
  };
}

export async function purchaseTicket(req: TicketPurchaseRequest): Promise<DigitalTicket> {
  const purchaseBody = buildTicketPurchasePayload(req);
  const raw = await requestWithFallback<Record<string, unknown>>(
    '/tiquetes/comprar',
    {
      method: 'POST',
      body: JSON.stringify(purchaseBody),
    },
    () => {
      const bus = localState.liveBuses.find((b) => b.dispatch_id === req.dispatch_id);
      if (!bus) {
        throw new ApiError('Despacho o bus no encontrado.', 404);
      }

      if (bus.is_full) {
        throw new ApiError('Este bus reportó Cupo Lleno y no admite reservas nuevas.', 409);
      }

      const occupied = localState.occupiedSeats[bus.dispatch_id] || [];
      if (occupied.includes(req.seat_number)) {
        throw new ApiError(
          `La silla #${req.seat_number} acaba de ser reservada por otro pasajero. Selecciona otra silla libre.`,
          409
        );
      }

      occupied.push(req.seat_number);
      localState.occupiedSeats[bus.dispatch_id] = occupied;
      if (localState.lockedSeats[bus.dispatch_id]) {
        delete localState.lockedSeats[bus.dispatch_id][req.seat_number];
      }

      const remaining = Math.max(0, bus.total_seats - occupied.length);
      bus.available_seats = remaining;
      if (remaining === 0) {
        bus.is_full = true;
      }

      const seats = buildBusSeatMatrix(bus.total_seats, occupied);
      const seatMeta = seats.find((s) => s.seat_number === req.seat_number);
      const methodMeta =
        PAYMENT_METHODS.find((m) => m.code === req.payment_method) || PAYMENT_METHODS[0];
      const randomNum = Math.floor(895000 + Math.random() * 99000);
      const ticketCode = `VC-${randomNum}`;
      const payPrefix = req.payment_method.slice(0, 2).toUpperCase();
      const paymentReference = `PAY-${payPrefix}-${Math.floor(10000 + Math.random() * 89999)}`;

      const extractCityName = (stopLabel: string, fallback: string) => {
        const matched = localState.routes
          .flatMap((r) => r.stops)
          .find((s) => s.name.toLowerCase() === stopLabel.trim().toLowerCase());
        if (matched) return matched.municipality.replace(' D.C.', '');
        if (/bogot[aá]|calle 13|portal/i.test(stopLabel)) return 'Bogotá';
        if (/facatativ/i.test(stopLabel)) return 'Facatativá';
        return stopLabel || fallback;
      };

      const cleanDoc = req.passenger_document.replace(/[^\d]/g, '') || '000000';
      const newTicket: DigitalTicket = {
        id: `tkt-${randomNum}`,
        ticket_code: ticketCode,
        dispatch_id: bus.dispatch_id,
        route_id: bus.route_id,
        departure_time: bus.departure_time,
        status: 'activo',
        issued_at: new Date().toISOString(),
        travel_date_label: `Hoy · ${bus.departure_time} COT`,
        origin: extractCityName(req.origin_stop, 'Facatativá'),
        origin_terminal: req.origin_stop || 'Terminal de Transportes',
        destination: extractCityName(req.destination_stop, 'Bogotá'),
        destination_terminal: req.destination_stop || 'Portal Calle 13',
        duration_label: '1h 15m',
        seat_number: req.seat_number,
        seat_position_label: seatMeta?.position_label || 'Ventana',
        plate: bus.plate,
        internal_number: `${bus.internal_number} ${bus.company.split(' ')[0]}`,
        company: bus.company || 'ViaCol Express',
        passenger_name: req.passenger_name.trim(),
        passenger_document: req.passenger_document.startsWith('CC')
          ? req.passenger_document
          : `CC ${req.passenger_document.trim()}`,
        fare_cop: purchaseBody.fare_cop ?? bus.fare_cop,
        payment_method: req.payment_method,
        payment_method_label: methodMeta.name,
        payment_reference: paymentReference,
        qr_payload: createTicketQrPayload({
          ticketCode,
          dispatchId: bus.dispatch_id,
          seatNumber: req.seat_number,
          plate: bus.plate,
          passengerDocument: cleanDoc,
        }),
        rescheduled: false,
        rescheduled_count: 0,
      };

      localState.tickets.unshift(newTicket);
      return newTicket as unknown as Record<string, unknown>;
    },
    { alwaysAttemptLive: true, timeoutMs: 12000 }
  );
  const rawTicket = (
    raw && typeof raw === 'object' && raw.ticket && typeof raw.ticket === 'object'
      ? raw.ticket
      : raw && typeof raw === 'object' && raw.tiquete && typeof raw.tiquete === 'object'
        ? raw.tiquete
        : raw
  ) as Record<string, unknown>;
  const methodMeta = PAYMENT_METHODS.find((m) => m.code === req.payment_method);
  const ticket = normalizeDigitalTicket({
    dispatch_id: req.dispatch_id,
    seat_number: req.seat_number,
    passenger_name: req.passenger_name,
    passenger_document: req.passenger_document,
    origin_terminal: req.origin_stop,
    destination_terminal: req.destination_stop,
    origin: req.origin_stop,
    destination: req.destination_stop,
    payment_method: req.payment_method,
    payment_method_label: methodMeta?.name ?? req.payment_method,
    fare_cop: purchaseBody.fare_cop ?? 8500,
    ...rawTicket,
  });
  if (cachedAdminTickets) {
    cachedAdminTickets = [ticket, ...cachedAdminTickets.filter((t) => t.ticket_code !== ticket.ticket_code)];
  }
  notifyTicketsChanged();
  return ticket;
}

export async function getMyTickets(): Promise<DigitalTicket[]> {
  if (!getStoredToken()) {
    return [];
  }
  const raw = await requestWithFallback<unknown>(
    '/tiquetes/mis-tiquetes',
    { method: 'GET' },
    () => localState.tickets.map((t) => ({ ...t })),
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>)?.tiquetes)
      ? ((raw as Record<string, unknown>).tiquetes as unknown[])
      : Array.isArray((raw as Record<string, unknown>)?.tickets)
        ? ((raw as Record<string, unknown>).tickets as unknown[])
        : [];
  return list.map((item) => normalizeDigitalTicket((item ?? {}) as Record<string, unknown>));
}

export async function cancelTicket(ticketCode: string): Promise<DigitalTicket> {
  const raw = await requestWithFallback<Record<string, unknown>>(
    `/tiquetes/${encodeURIComponent(ticketCode)}/cancelar`,
    { method: 'POST' },
    () => {
      const target = localState.tickets.find(
        (t) => t.ticket_code.toUpperCase() === ticketCode.toUpperCase()
      );
      if (!target) {
        throw new ApiError(`No se encontró el tiquete ${ticketCode}.`, 404);
      }
      target.status = 'cancelado';
      // Release seat on the bus
      const occupied = localState.occupiedSeats[target.dispatch_id];
      if (occupied) {
        localState.occupiedSeats[target.dispatch_id] = occupied.filter(
          (n) => n !== target.seat_number
        );
      }
      const bus = localState.liveBuses.find((b) => b.dispatch_id === target.dispatch_id);
      if (bus) {
        bus.available_seats = Math.min(bus.total_seats, bus.available_seats + 1);
        bus.is_full = false;
      }
      return { ...target } as unknown as Record<string, unknown>;
    }
  );
  const cancelled = normalizeDigitalTicket(raw);
  notifyTicketsChanged();
  return cancelled;
}

/**
 * Reschedules an active, unboarded, never-before-rescheduled ticket to a new dispatch & seat
 * at $0 COP additional cost via PATCH /tiquetes/{ticket_code}/reprogramar.
 */
export async function rescheduleTicket(
  ticketCode: string,
  payload: RescheduleTicketRequest
): Promise<DigitalTicket> {
  const cleanCode = ticketCode.trim().toUpperCase();
  const requestBody = buildRescheduleRequestBody(
    payload.nuevo_dispatch_id,
    payload.nuevo_seat_number
  );

  const raw = await requestWithFallback<Record<string, unknown>>(
    `/tiquetes/${encodeURIComponent(cleanCode)}/reprogramar`,
    {
      method: 'PATCH',
      body: JSON.stringify(requestBody),
    },
    () => {
      const target = localState.tickets.find(
        (t) => t.ticket_code.toUpperCase() === cleanCode
      );
      if (!target) {
        throw new ApiError(`No se encontró el tiquete ${cleanCode}.`, 404);
      }
      if (target.status === 'usado') {
        throw new ApiError(
          `El tiquete ${cleanCode} ya fue abordado y no puede ser reprogramado.`,
          409
        );
      }
      if (target.status === 'cancelado') {
        throw new ApiError(
          `El tiquete ${cleanCode} está cancelado y no puede ser reprogramado.`,
          409
        );
      }
      if (target.rescheduled || (target.rescheduled_count ?? 0) >= 1) {
        throw new ApiError(
          `El tiquete ${cleanCode} ya fue reprogramado una vez. Solo se permite un cambio sin costo por tiquete.`,
          409
        );
      }

      const newBus = localState.liveBuses.find(
        (b) => b.dispatch_id === requestBody.nuevo_dispatch_id
      );
      if (!newBus) {
        throw new ApiError('El bus seleccionado ya no tiene despacho activo.', 404);
      }
      if (newBus.is_full) {
        throw new ApiError('El bus seleccionado reportó Cupo Lleno.', 409);
      }

      const newOccupied = localState.occupiedSeats[newBus.dispatch_id] || [];
      if (newOccupied.includes(requestBody.nuevo_seat_number)) {
        throw new ApiError(
          `La silla #${requestBody.nuevo_seat_number} en ${newBus.plate} ya fue ocupada. Elige otra silla libre.`,
          409
        );
      }

      const oldDispatchId = target.dispatch_id;
      const oldPlate = target.plate;
      const oldSeat = target.seat_number;
      const oldTime = target.departure_time || target.travel_date_label;

      // 1. Release previous seat on old bus automatically
      const oldOccupied = localState.occupiedSeats[oldDispatchId];
      if (oldOccupied) {
        localState.occupiedSeats[oldDispatchId] = oldOccupied.filter((n) => n !== oldSeat);
      }
      const oldBus = localState.liveBuses.find((b) => b.dispatch_id === oldDispatchId);
      if (oldBus) {
        oldBus.available_seats = Math.min(oldBus.total_seats, oldBus.available_seats + 1);
        oldBus.is_full = false;
      }

      // 2. Occupy new seat on replacement bus
      newOccupied.push(requestBody.nuevo_seat_number);
      localState.occupiedSeats[newBus.dispatch_id] = newOccupied;
      const remaining = Math.max(0, newBus.total_seats - newOccupied.length);
      newBus.available_seats = remaining;
      if (remaining === 0) {
        newBus.is_full = true;
      }

      // 3. Update ticket in-place with $0 COP extra cost and fresh QR payload
      const newSeatMeta = buildBusSeatMatrix(newBus.total_seats, newOccupied).find(
        (s) => s.seat_number === requestBody.nuevo_seat_number
      );
      const cleanDoc = target.passenger_document.replace(/[^\d]/g, '') || '000000';

      target.dispatch_id = newBus.dispatch_id;
      target.route_id = newBus.route_id;
      target.plate = newBus.plate;
      target.internal_number = `${newBus.internal_number} ${newBus.company.split(' ')[0]}`;
      target.company = newBus.company;
      target.seat_number = requestBody.nuevo_seat_number;
      target.seat_position_label = newSeatMeta?.position_label || 'Asiento';
      target.departure_time = newBus.departure_time;
      target.travel_date_label = `Hoy · ${newBus.departure_time} COT`;
      target.rescheduled = true;
      target.rescheduled_count = 1;
      target.rescheduled_from_plate = oldPlate;
      target.rescheduled_from_seat = oldSeat;
      target.rescheduled_from_time = oldTime;
      target.rescheduled_at = new Date().toISOString();
      target.qr_payload = createTicketQrPayload({
        ticketCode: target.ticket_code,
        dispatchId: newBus.dispatch_id,
        seatNumber: requestBody.nuevo_seat_number,
        plate: newBus.plate,
        passengerDocument: cleanDoc,
      });

      return { ...target } as unknown as Record<string, unknown>;
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );

  const normalized = normalizeDigitalTicket({
    ...raw,
    rescheduled: true,
    rescheduled_count: Math.max(1, Number(raw.rescheduled_count ?? raw.reprogramaciones ?? 1) || 1),
  });
  notifyTicketsChanged();
  return normalized;
}

export async function boardPassengerTicket(ticketCode: string): Promise<TicketBoardingResult> {
  const cleanCode = ticketCode.trim().toUpperCase();
  try {
    const raw = await requestWithFallback<Record<string, unknown>>(
      `/tiquetes/${encodeURIComponent(cleanCode)}/abordar`,
      { method: 'PATCH' },
      () => {
        const matched = localState.tickets.find(
          (t) => t.ticket_code.toUpperCase() === cleanCode
        );
        if (!matched) {
          throw new ApiError(`El tiquete ${cleanCode} no existe en el sistema.`, 404);
        }
        if (matched.status === 'usado') {
          throw new ApiError(`El tiquete ${cleanCode} ya fue abordado anteriormente.`, 409);
        }
        if (matched.status === 'cancelado') {
          throw new ApiError(`El tiquete ${cleanCode} fue cancelado y no es válido.`, 409);
        }
        matched.status = 'usado';
        return {
          valid: true,
          ticket_code: matched.ticket_code,
          passenger_name: matched.passenger_name,
          seat_number: matched.seat_number,
          status: 'usado',
          message: `Abordaje válido: ${matched.passenger_name} · Silla #${matched.seat_number}.`,
        };
      }
    );

    const passengerName = String(raw.passenger_name ?? raw.nombre_pasajero ?? '');
    const seatNumber = raw.seat_number ?? raw.numero_silla;
    return {
      valid: raw.valid !== false,
      ticket_code: String(raw.ticket_code ?? cleanCode),
      passenger_name: passengerName || undefined,
      seat_number: seatNumber !== undefined ? Number(seatNumber) : undefined,
      status: typeof raw.status === 'string' ? raw.status : 'usado',
      message:
        typeof raw.message === 'string'
          ? raw.message
          : typeof raw.detail === 'string'
            ? raw.detail
            : passengerName
              ? `Abordaje validado: ${passengerName}${seatNumber ? ` · Silla #${seatNumber}` : ''}.`
              : `Abordaje validado para tiquete ${cleanCode}.`,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : `No se pudo validar el tiquete ${cleanCode}.`;
    return {
      valid: false,
      ticket_code: cleanCode,
      message: msg,
    };
  }
}

// ---------- 4. ALERTAS VIALES COMUNITARIAS (ESTILO WAZE) ----------

export async function getRouteAlerts(routeId: string): Promise<RoadAlert[]> {
  const raw = await requestWithFallback<unknown>(
    `/alertas/ruta/${routeId}`,
    { method: 'GET' },
    () => localState.alerts.filter((a) => a.route_id === routeId).map((a) => ({ ...a }))
  );

  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).alertas)
      ? ((raw as Record<string, unknown>).alertas as unknown[])
      : [];

  return list.map((item, idx) => {
    const a = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawType = String(a.alert_type ?? a.type ?? a.tipo ?? a.category ?? 'trafico_pesado');
    const alertType: AlertType = normalizeFastApiAlertType(rawType);
    const def = ALERT_DEFAULTS[alertType];
    const rawSev = String(a.severity ?? a.severidad ?? def.severity).toLowerCase();
    const severity: AlertSeverity =
      rawSev === 'alta' || rawSev === 'critica' || rawSev === 'high'
        ? 'alta'
        : rawSev === 'baja' || rawSev === 'low'
          ? 'baja'
          : 'media';
    const ratingVal = Number(a.rating_stars ?? a.calificacion ?? a.rating ?? 4.5);
    const delayVal = Number(a.delay_minutes ?? a.retraso_minutos ?? def.delay);
    const confirmationsVal = Number(a.confirmations ?? a.confirmaciones ?? 1);
    const votesVal = Number(a.votes_count ?? a.votos ?? confirmationsVal);

    return {
      id: String(a.id ?? `alrt-${idx + 1}`),
      route_id: String(a.route_id ?? a.ruta_id ?? routeId),
      type: alertType,
      severity,
      severity_label: String(a.severity_label ?? def.severity_label),
      badge_label: String(a.badge_label ?? def.badge_label),
      title: String(a.title ?? a.titulo ?? def.title),
      description: String(a.description ?? a.descripcion ?? ''),
      location_label: String(a.location_label ?? a.ubicacion ?? 'Corredor Calle 13'),
      impact_summary: String(
        a.impact_summary ?? a.description ?? a.descripcion ?? 'Retraso reportado por la comunidad.'
      ),
      delay_minutes: Number.isFinite(delayVal) ? delayVal : def.delay,
      lat: Number(a.lat ?? a.latitud ?? 4.71),
      lng: Number(a.lng ?? a.lon ?? a.longitud ?? -74.23),
      author_username: String(a.author_username ?? a.reported_by ?? a.usuario ?? 'Comunidad ViaCol'),
      created_at: String(a.created_at ?? new Date().toISOString()),
      minutes_ago: Number(a.minutes_ago ?? 5),
      rating_stars: Number.isFinite(ratingVal) ? ratingVal : 4.5,
      votes_count: Number.isFinite(votesVal) ? votesVal : 1,
      confirmations: Number.isFinite(confirmationsVal) ? confirmationsVal : 1,
      user_confirmed: Boolean(a.user_confirmed ?? false),
      resolved: Boolean(a.resolved ?? a.resuelta ?? false),
    };
  });
}

const ALERT_DEFAULTS: Record<
  AlertType,
  { title: string; severity: AlertSeverity; severity_label: string; badge_label: string; delay: number }
> = {
  accidente: {
    title: 'Accidente reportado en corredor',
    severity: 'alta',
    severity_label: 'Severidad Alta',
    badge_label: 'Crítico',
    delay: 15,
  },
  obra: {
    title: 'Obras viales en ejecución',
    severity: 'media',
    severity_label: 'Advertencia Vial',
    badge_label: 'Carril Lento',
    delay: 8,
  },
  bloqueo: {
    title: 'Bloqueo total o manifestación en vía',
    severity: 'alta',
    severity_label: 'Severidad Alta',
    badge_label: 'Bloqueo',
    delay: 25,
  },
  desvio: {
    title: 'Desvío habilitado por autoridades',
    severity: 'media',
    severity_label: 'Desvío Operativo',
    badge_label: 'Ruta Alterna',
    delay: 10,
  },
  mecanica: {
    title: 'Vehículo varado / falla mecánica en carril',
    severity: 'media',
    severity_label: 'Falla Mecánica',
    badge_label: 'Precaución',
    delay: 6,
  },
  trafico_pesado: {
    title: 'Tráfico pesado y alta congestión',
    severity: 'media',
    severity_label: 'Congestión Vial',
    badge_label: 'Tráfico Lento',
    delay: 14,
  },
};

function normalizeCreatedRoadAlert(
  raw: unknown,
  alertBody: ReturnType<typeof buildCreateRoadAlertPayload>,
  authorUsername: string
): RoadAlert {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const alertType = normalizeFastApiAlertType(
    String(a.alert_type ?? a.type ?? a.tipo ?? alertBody.alert_type)
  );
  const meta = ALERT_DEFAULTS[alertType];
  const rawSev = String(a.severity ?? a.severidad ?? meta.severity).toLowerCase();
  const severity: AlertSeverity =
    rawSev === 'alta' || rawSev === 'critica' || rawSev === 'high'
      ? 'alta'
      : rawSev === 'baja' || rawSev === 'low'
        ? 'baja'
        : 'media';
  const desc = String(a.description ?? a.descripcion ?? alertBody.description ?? '').trim() || meta.title;
  const ratingVal = Number(a.rating_stars ?? a.calificacion ?? alertBody.rating_stars ?? 4);
  const delayVal = Number(a.delay_minutes ?? a.retraso_minutos ?? meta.delay);
  const confirmationsVal = Number(a.confirmations ?? a.confirmaciones ?? 1);
  const votesVal = Number(a.votes_count ?? a.votos ?? confirmationsVal);

  return {
    id: String(a.id ?? a.alert_id ?? `alrt-${Date.now()}`),
    route_id: String(a.route_id ?? a.ruta_id ?? alertBody.route_id),
    type: alertType,
    severity,
    severity_label: String(a.severity_label ?? meta.severity_label),
    badge_label: String(a.badge_label ?? meta.badge_label),
    title: String(a.title ?? a.titulo ?? (desc.length > 8 ? desc.slice(0, 68) : meta.title)),
    description: desc,
    location_label:
      String(a.location_label ?? a.ubicacion ?? alertBody.location_label).trim() ||
      'Corredor Calle 13 · GPS Automático',
    impact_summary: String(
      a.impact_summary ?? `Reporte ciudadano verificado · Retraso estimado +${meta.delay}m`
    ),
    delay_minutes: Number.isFinite(delayVal) ? delayVal : meta.delay,
    lat: Number.isFinite(Number(a.lat ?? a.latitud)) ? Number(a.lat ?? a.latitud) : alertBody.lat,
    lng: Number.isFinite(Number(a.lng ?? a.lon ?? a.longitud))
      ? Number(a.lng ?? a.lon ?? a.longitud)
      : alertBody.lng,
    author_username: String(
      a.author_username ?? a.reported_by ?? a.usuario ?? authorUsername ?? 'usuario_viacol'
    ),
    created_at: String(a.created_at ?? new Date().toISOString()),
    minutes_ago: Number.isFinite(Number(a.minutes_ago)) ? Number(a.minutes_ago) : 0,
    rating_stars: Number.isFinite(ratingVal) ? Math.max(1, Math.min(5, ratingVal)) : 4,
    votes_count: Number.isFinite(votesVal) ? votesVal : 1,
    confirmations: Number.isFinite(confirmationsVal) ? confirmationsVal : 1,
    user_confirmed: Boolean(a.user_confirmed ?? true),
    resolved: false,
  };
}

export async function createRoadAlert(
  req: CreateAlertRequest,
  authorUsername: string
): Promise<RoadAlert> {
  const alertBody = buildCreateRoadAlertPayload(req);
  const buildLocalFallback = (): RoadAlert => {
    const newAlert = normalizeCreatedRoadAlert({}, alertBody, authorUsername);
    localState.alerts.unshift(newAlert);
    return newAlert;
  };

  try {
    const raw = await requestWithFallback<unknown>(
      '/alertas',
      {
        method: 'POST',
        body: JSON.stringify(alertBody),
      },
      buildLocalFallback,
      { alwaysAttemptLive: true }
    );
    const normalized = normalizeCreatedRoadAlert(raw, alertBody, authorUsername);
    if (!localState.alerts.some((a) => a.id === normalized.id)) {
      localState.alerts.unshift(normalized);
    }
    return normalized;
  } catch (err) {
    // Some FastAPI deployments expose /incidentes instead of /alertas
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
      try {
        const rawAlt = await requestWithFallback<unknown>(
          '/incidentes',
          {
            method: 'POST',
            body: JSON.stringify(alertBody),
          },
          buildLocalFallback,
          { alwaysAttemptLive: true }
        );
        const normalizedAlt = normalizeCreatedRoadAlert(rawAlt, alertBody, authorUsername);
        if (!localState.alerts.some((a) => a.id === normalizedAlt.id)) {
          localState.alerts.unshift(normalizedAlt);
        }
        return normalizedAlt;
      } catch {
        return buildLocalFallback();
      }
    }
    throw err;
  }
}

export async function confirmRoadAlert(alertId: string): Promise<RoadAlert> {
  return requestWithFallback<RoadAlert>(
    `/alertas/${encodeURIComponent(alertId)}/confirmar`,
    { method: 'PATCH' },
    () => {
      let updatedAlert: RoadAlert | null = null;
      localState.alerts = localState.alerts.map((a) => {
        if (a.id !== alertId) return a;
        const confirmed = !a.user_confirmed;
        updatedAlert = {
          ...a,
          user_confirmed: confirmed,
          confirmations: Math.max(0, a.confirmations + (confirmed ? 1 : -1)),
          votes_count: Math.max(1, a.votes_count + (confirmed ? 1 : -1)),
        };
        return updatedAlert;
      });
      if (!updatedAlert) {
        throw new ApiError('Alerta vial no encontrada.', 404);
      }
      return updatedAlert;
    }
  );
}

export async function resolveRoadAlert(alertId: string): Promise<{ id: string; resolved: boolean }> {
  return requestWithFallback<{ id: string; resolved: boolean }>(
    `/alertas/${encodeURIComponent(alertId)}/resolver`,
    { method: 'PATCH' },
    () => {
      localState.alerts = localState.alerts.filter((a) => a.id !== alertId);
      return { id: alertId, resolved: true };
    }
  );
}

// ---------- 5. CONSOLA DEL CONDUCTOR (GPS + OFFLINE BATCH) ----------

export async function startDriverTrip(payload: {
  route_id: string;
  vehicle_id: string;
  vehicle_plate?: string;
  driver_username?: string;
  lat: number;
  lng: number;
  dispatch_id?: string;
}): Promise<LiveBus> {
  const existingLocal =
    (payload.dispatch_id
      ? localState.liveBuses.find((b) => b.dispatch_id === payload.dispatch_id)
      : undefined) ||
    localState.liveBuses.find((b) => b.vehicle_id === payload.vehicle_id) ||
    resolveSafeDriverBus(localState.liveBuses, localState.routes[0]);

  const startBody = buildStartDriverTripPayload({
    route_id: payload.route_id,
    vehicle_id: payload.vehicle_id,
    vehicle_plate: payload.vehicle_plate || existingLocal.plate,
    driver_username: payload.driver_username || 'conductor_viacol',
    lat: payload.lat,
    lng: payload.lng,
    dispatch_id: payload.dispatch_id,
  });

  const raw = await requestWithFallback<unknown>(
    '/conductor/recorrido/iniciar',
    {
      method: 'POST',
      body: JSON.stringify(startBody),
    },
    () => {
      const existing =
        (payload.dispatch_id
          ? localState.liveBuses.find((b) => b.dispatch_id === payload.dispatch_id)
          : undefined) || localState.liveBuses.find((b) => b.vehicle_id === payload.vehicle_id);
      if (existing) {
        existing.lat = payload.lat;
        existing.lng = payload.lng;
        existing.speed_kmh = existing.speed_kmh > 0 ? existing.speed_kmh : 38;
        existing.status_label = 'En ruta';
        existing.last_report_seconds_ago = 0;
        existing.signal_attenuated = false;
        localState.tripStartTimes[existing.dispatch_id] = Date.now();
        return { ...existing };
      }
      const veh = localState.vehicles.find((v) => v.id === payload.vehicle_id) || localState.vehicles[0];
      if (veh) veh.status = 'en_ruta';
      const dispatchId = payload.dispatch_id || `dsp-${Math.floor(9100 + Math.random() * 800)}`;
      const newBus: LiveBus = {
        dispatch_id: dispatchId,
        route_id: payload.route_id,
        vehicle_id: veh?.id || payload.vehicle_id || 'veh-01',
        plate: veh?.plate || payload.vehicle_plate || 'SIN-PLACA',
        internal_number: veh?.internal_number || '#402',
        company: veh?.company || 'ViaCol Express',
        service_type: 'Servicio Directo',
        line_name: veh?.line_name || 'Corredor Calle 13',
        driver_name: veh?.assigned_driver || 'Carlos Rodríguez',
        lat: payload.lat,
        lng: payload.lng,
        heading: 125,
        speed_kmh: 38,
        total_seats: veh?.capacity || 40,
        available_seats: Math.max(0, (veh?.capacity || 40) - 12),
        fare_cop: veh?.fare_cop || 8500,
        is_full: false,
        is_deviated: false,
        deviation_meters: 14,
        signal_attenuated: false,
        last_report_seconds_ago: 0,
        delay_warning: false,
        stationary_seconds: 0,
        status_label: 'En ruta',
        departure_time: new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }),
        estimated_arrival_time: '+75 min',
        next_stop_id: 'STOP-MADR-01',
        next_stop_name: 'Madrid Parque Central',
        route_progress: 0.12,
      };
      localState.liveBuses.unshift(newBus);
      localState.occupiedSeats[dispatchId] = Array.from({ length: 12 }, (_, i) => i + 1);
      localState.tripStartTimes[dispatchId] = Date.now();
      localState.gpsPointsSyncedCount[dispatchId] = 1;
      return { ...newBus };
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );

  return normalizeDriverStartResponse(raw, {
    ...existingLocal,
    route_id: payload.route_id || existingLocal.route_id,
    vehicle_id: payload.vehicle_id || existingLocal.vehicle_id,
    lat: payload.lat,
    lng: payload.lng,
  });
}

export async function sendDriverTelemetry(point: TelemetryPoint): Promise<{ ok: boolean; is_deviated: boolean; deviation_meters: number }> {
  return requestWithFallback(
    '/conductor/telemetria',
    {
      method: 'POST',
      body: JSON.stringify(point),
    },
    () => {
      const bus = localState.liveBuses.find((b) => b.dispatch_id === point.dispatch_id);
      const route = localState.routes[0];
      const dev = evaluateRouteDeviation({ lat: point.lat, lng: point.lng }, route.polyline);
      if (bus) {
        bus.lat = point.lat;
        bus.lng = point.lng;
        bus.speed_kmh = point.speed_kmh;
        bus.heading = point.heading;
        bus.deviation_meters = dev.distanceMeters;
        bus.is_deviated = dev.isDeviated;
        bus.last_report_seconds_ago = 0;
        bus.signal_attenuated = false;
      }
      localState.gpsPointsSyncedCount[point.dispatch_id] =
        (localState.gpsPointsSyncedCount[point.dispatch_id] || 0) + 1;
      return { ok: true, is_deviated: dev.isDeviated, deviation_meters: dev.distanceMeters };
    }
  );
}

export async function sendDriverTelemetryBatch(
  points: TelemetryPoint[]
): Promise<{ synced_count: number }> {
  const raw = await requestWithFallback<unknown>(
    '/conductor/telemetria/batch',
    {
      method: 'POST',
      body: JSON.stringify({ points }),
    },
    () => {
      if (points.length > 0) {
        const last = points[points.length - 1];
        const bus = localState.liveBuses.find((b) => b.dispatch_id === last.dispatch_id);
        if (bus) {
          bus.lat = last.lat;
          bus.lng = last.lng;
          bus.speed_kmh = last.speed_kmh;
          bus.heading = last.heading;
          bus.last_report_seconds_ago = 0;
        }
        localState.gpsPointsSyncedCount[last.dispatch_id] =
          (localState.gpsPointsSyncedCount[last.dispatch_id] || 0) + points.length;
      }
      return { synced_count: points.length };
    }
  );
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const count = Number(obj.synced_count ?? obj.synced ?? obj.count ?? obj.sincronizados ?? points.length);
  return { synced_count: Number.isFinite(count) ? count : points.length };
}

export async function toggleDriverCapacity(
  dispatchId: string,
  isFull: boolean
): Promise<{ dispatch_id: string; is_full: boolean }> {
  return requestWithFallback(
    `/conductor/recorrido/${dispatchId}/cupo`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_full: isFull }),
    },
    () => {
      const bus = localState.liveBuses.find((b) => b.dispatch_id === dispatchId);
      if (bus) {
        bus.is_full = isFull;
        if (isFull) {
          bus.status_label = 'Cupo lleno';
        } else {
          bus.status_label = 'En tránsito';
        }
      }
      return { dispatch_id: dispatchId, is_full: isFull };
    }
  );
}

export async function finalizeDriverTrip(dispatchId: string): Promise<TripSummary> {
  const safeBus =
    localState.liveBuses.find((b) => b.dispatch_id === dispatchId) ||
    resolveSafeDriverBus(localState.liveBuses, localState.routes[0]);

  const raw = await requestWithFallback<unknown>(
    `/conductor/recorrido/${encodeURIComponent(dispatchId)}/finalizar`,
    { method: 'POST' },
    () => {
      const veh = localState.vehicles.find((v) => v.id === safeBus.vehicle_id);
      if (veh) veh.status = 'disponible';

      const occupiedCount = (localState.occupiedSeats[dispatchId] || []).length || 26;
      const startMs = localState.tripStartTimes[dispatchId] || Date.now() - 68 * 60 * 1000;
      const durationMinutes = Math.max(12, Math.round((Date.now() - startMs) / 60000));

      return {
        dispatch_id: dispatchId,
        plate: safeBus.plate,
        route_name: 'Facatativá – Madrid – Mosquera – Bogotá C13',
        started_at: new Date(startMs).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }),
        finished_at: new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }),
        duration_minutes: durationMinutes,
        distance_km: 34.5,
        passengers_boarded: occupiedCount,
        tickets_sold_web: Math.max(4, Math.round(occupiedCount * 0.65)),
        total_revenue_cop: occupiedCount * safeBus.fare_cop,
        average_speed_kmh: 44,
        gps_points_synced: localState.gpsPointsSyncedCount[dispatchId] || 48,
      };
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );

  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const nowLabel = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  return {
    dispatch_id: String(obj.dispatch_id ?? obj.id ?? dispatchId),
    plate: String(obj.plate ?? obj.placa ?? safeBus.plate),
    route_name: String(obj.route_name ?? obj.ruta ?? 'Facatativá – Madrid – Mosquera – Bogotá C13'),
    started_at: String(obj.started_at ?? obj.inicio ?? nowLabel),
    finished_at: String(obj.finished_at ?? obj.fin ?? nowLabel),
    duration_minutes: Number(obj.duration_minutes ?? obj.duracion_minutos ?? 45) || 45,
    distance_km: Number(obj.distance_km ?? obj.distancia_km ?? 34.5) || 34.5,
    passengers_boarded: Number(obj.passengers_boarded ?? obj.pasajeros ?? 0) || 0,
    tickets_sold_web: Number(obj.tickets_sold_web ?? obj.tiquetes_web ?? 0) || 0,
    total_revenue_cop: Number(obj.total_revenue_cop ?? obj.recaudo_cop ?? 0) || 0,
    average_speed_kmh: Number(obj.average_speed_kmh ?? obj.velocidad_promedio ?? 0) || 0,
    gps_points_synced: Number(obj.gps_points_synced ?? obj.puntos_gps ?? 0) || 0,
  };
}

// ---------- 6. PANEL DEL DESPACHADOR ----------

export async function getDispatchFrequencies(routeId: string): Promise<FrequencyResponse> {
  const raw = await requestWithFallback<unknown>(
    `/despachos/frecuencias/${routeId}`,
    { method: 'GET' },
    () => {
      const elapsedSec = Math.floor((Date.now() - localState.lastDispatchTimestampMs) / 1000);
      const hw = evaluateHeadway(elapsedSec);
      const routeDispatches = localState.dispatches.filter((d) => d.route_id === routeId);
      const activeCount = localState.liveBuses.filter((b) => b.route_id === routeId).length;
      return {
        route_id: routeId,
        last_dispatch_seconds_ago: elapsedSec,
        headway_warning: hw.headwayWarning,
        recommended_wait_seconds: hw.recommendedWaitSeconds,
        active_buses_count: activeCount,
        avg_corridor_speed_kmh: 44,
        dispatches: routeDispatches.map((d) => ({ ...d })),
      };
    }
  );

  const obj = (raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw
    : {}) as Record<string, unknown>;
  const rawList = Array.isArray(raw)
    ? raw
    : Array.isArray(obj.dispatches)
      ? obj.dispatches
      : Array.isArray(obj.despachos)
        ? obj.despachos
        : Array.isArray(obj.departures)
          ? obj.departures
          : Array.isArray(obj.frecuencias)
            ? obj.frecuencias
            : [];

  const dispatches: DispatchRecord[] = rawList.map((item, idx) => {
    const d = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const secSince = Number(
      d.seconds_since_last ??
        (typeof d.interval_minutes === 'number'
          ? d.interval_minutes * 60
          : typeof d.eta_minutes === 'number'
            ? d.eta_minutes * 60
            : (idx + 1) * 480)
    );
    const safeSec = Number.isFinite(secSince) ? secSince : 300;
    const hwEval = evaluateHeadway(safeSec);
    const rawStatus = String(d.status ?? d.estado ?? 'en_transito');
    const status: 'en_transito' | 'programado' | 'finalizado' =
      rawStatus === 'programado' || rawStatus === 'finalizado' ? rawStatus : 'en_transito';
    const rawModality = String(d.modality ?? d.modalidad ?? 'inmediata');
    const modality: 'inmediata' | 'programada' =
      rawModality === 'programada' ? 'programada' : 'inmediata';
    const id = String(d.id ?? d.dispatch_id ?? `DSP-${idx + 1}`);
    const plate = String(d.vehicle_plate ?? d.plate ?? d.placa ?? '').trim().toUpperCase() || `BUS-${idx + 1}`;
    return {
      id,
      dispatch_code: String(d.dispatch_code ?? d.codigo ?? id),
      route_id: String(d.route_id ?? routeId),
      vehicle_id: String(d.vehicle_id ?? plate),
      plate,
      internal_number: String(d.internal_number ?? d.numero_interno ?? `#10${idx + 1}`),
      driver_id: String(d.driver_id ?? `drv-${idx + 1}`),
      driver_name: String(d.driver_name ?? d.conductor ?? 'Conductor asignado'),
      departure_time: String(d.departure_time ?? d.hora_salida ?? 'En curso'),
      modality,
      scheduled_time: typeof d.scheduled_time === 'string' ? d.scheduled_time : undefined,
      status,
      location_status: String(
        d.location_status ?? d.current_location ?? d.status ?? d.estado ?? 'En tránsito'
      ),
      minutes_since_last: Math.max(0, Math.round(safeSec / 60)),
      seconds_since_last: safeSec,
      headway_warning: Boolean(d.headway_warning ?? hwEval.headwayWarning),
      created_at: String(d.created_at ?? new Date().toISOString()),
    };
  });

  const lastSec = Number(
    obj.last_dispatch_seconds_ago ??
      (typeof obj.headway_minutes === 'number' ? obj.headway_minutes * 60 : dispatches[0]?.seconds_since_last ?? 360)
  );
  const hw = evaluateHeadway(Number.isFinite(lastSec) ? lastSec : 360);

  return {
    route_id: String(obj.route_id ?? routeId),
    last_dispatch_seconds_ago: Number.isFinite(lastSec) ? lastSec : 360,
    headway_warning: Boolean(obj.headway_warning ?? hw.headwayWarning),
    recommended_wait_seconds: Number(obj.recommended_wait_seconds ?? hw.recommendedWaitSeconds),
    active_buses_count: Number(obj.active_buses_count ?? dispatches.length),
    avg_corridor_speed_kmh: Number(obj.avg_corridor_speed_kmh ?? obj.velocidad_promedio ?? 44),
    dispatches,
  };
}

export async function createDispatch(payload: {
  route_id: string;
  vehicle_id: string;
  vehicle_plate?: string;
  driver_id: string;
  driver_username?: string;
  modality: 'inmediata' | 'programada';
  scheduled_time?: string;
}): Promise<{ dispatch: DispatchRecord; headway_warning: boolean }> {
  const matchedVehicle =
    (cachedFleetVehicles || localState.vehicles).find(
      (v) =>
        v.id === payload.vehicle_id ||
        (payload.vehicle_plate && v.plate.toUpperCase() === payload.vehicle_plate.toUpperCase())
    );
  const matchedDriver =
    (cachedDriversCatalog || localState.drivers).find(
      (d) =>
        d.id === payload.driver_id ||
        (payload.driver_username && d.username === payload.driver_username)
    );

  const dispatchBody = buildCreateDispatchPayload({
    ...payload,
    vehicle_plate: payload.vehicle_plate || matchedVehicle?.plate || payload.vehicle_id,
    driver_username: payload.driver_username || matchedDriver?.username || payload.driver_id,
  });

  const raw = await requestWithFallback<unknown>(
    '/despachos',
    {
      method: 'POST',
      body: JSON.stringify(dispatchBody),
    },
    () => {
      const vehicle =
        localState.vehicles.find((v) => v.id === payload.vehicle_id) ||
        cachedFleetVehicles?.find((v) => v.id === payload.vehicle_id);
      if (!vehicle) {
        throw new ApiError('Vehículo no encontrado en la flota.', 404);
      }
      if (vehicle.status === 'en_ruta') {
        throw new ApiError(
          `Conflicto 409: El vehículo ${vehicle.plate} (${vehicle.internal_number}) ya tiene un despacho activo en ruta y no ha cerrado turno.`,
          409
        );
      }

      const driver =
        (cachedDriversCatalog || localState.drivers).find((d) => d.id === payload.driver_id) ||
        localState.drivers[0];
      const elapsedSec = Math.floor((Date.now() - localState.lastDispatchTimestampMs) / 1000);
      const hw = evaluateHeadway(elapsedSec);

      vehicle.status = 'en_ruta';
      const nowTime = new Date().toLocaleTimeString('es-CO', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
      const dispatchId = `dsp-${Math.floor(9200 + Math.random() * 700)}`;
      const record: DispatchRecord = {
        id: dispatchId,
        dispatch_code: `#FACA-${Math.floor(100 + Math.random() * 899)}`,
        route_id: payload.route_id,
        vehicle_id: vehicle.id,
        plate: vehicle.plate,
        internal_number: vehicle.internal_number,
        driver_id: driver.id,
        driver_name: driver.full_name,
        departure_time:
          payload.modality === 'programada' && payload.scheduled_time
            ? payload.scheduled_time
            : nowTime,
        modality: payload.modality,
        scheduled_time: payload.scheduled_time,
        status: payload.modality === 'programada' ? 'programado' : 'en_transito',
        location_status: payload.modality === 'programada' ? 'En Bahía 03' : 'Saliendo Terminal',
        minutes_since_last: Math.floor(elapsedSec / 60),
        seconds_since_last: elapsedSec,
        headway_warning: hw.headwayWarning,
        created_at: new Date().toISOString(),
      };

      localState.dispatches.unshift(record);
      localState.lastDispatchTimestampMs = Date.now();

      // Add newly dispatched bus to live corridor map
      const route = localState.routes.find((r) => r.id === payload.route_id) || localState.routes[0];
      const startPos = route.polyline[0] || { lat: 4.8136, lng: -74.3545 };
      localState.liveBuses.unshift({
        dispatch_id: dispatchId,
        route_id: route.id,
        vehicle_id: vehicle.id,
        plate: vehicle.plate,
        internal_number: vehicle.internal_number,
        company: vehicle.company,
        service_type: payload.modality === 'programada' ? 'Salida Programada' : 'Salida Autorizada',
        line_name: vehicle.line_name,
        driver_name: driver.full_name,
        lat: startPos.lat,
        lng: startPos.lng,
        heading: 128,
        speed_kmh: payload.modality === 'programada' ? 0 : 32,
        total_seats: vehicle.capacity,
        available_seats: vehicle.capacity - 4,
        fare_cop: vehicle.fare_cop,
        is_full: false,
        is_deviated: false,
        deviation_meters: 8,
        signal_attenuated: false,
        last_report_seconds_ago: 2,
        delay_warning: false,
        stationary_seconds: 0,
        status_label: payload.modality === 'programada' ? 'Programado' : 'Saliendo Terminal',
        departure_time: record.departure_time,
        estimated_arrival_time: '+75 min',
        next_stop_id: route.stops[1]?.id || 'STOP-MADR-01',
        next_stop_name: route.stops[1]?.name || 'Madrid Parque Central',
        route_progress: 0.04,
      });
      localState.occupiedSeats[dispatchId] = [1, 2, 3, 4];

      return { dispatch: record, headway_warning: hw.headwayWarning };
    },
    { alwaysAttemptLive: true, timeoutMs: 12000 }
  );

  // Normalize FastAPI response regardless of whether it wraps in { dispatch } or returns DispatchRecord directly
  const root = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawDispatch = (
    root.dispatch && typeof root.dispatch === 'object'
      ? root.dispatch
      : root.despacho && typeof root.despacho === 'object'
        ? root.despacho
        : root
  ) as Record<string, unknown>;

  const matchedVeh =
    (cachedFleetVehicles || localState.vehicles).find((v) => v.id === payload.vehicle_id);
  const matchedDrv =
    (cachedDriversCatalog || localState.drivers).find((d) => d.id === payload.driver_id);

  const normalizedRecord: DispatchRecord = {
    id: String(rawDispatch.id ?? rawDispatch.dispatch_id ?? `dsp-${Date.now()}`),
    dispatch_code: String(
      rawDispatch.dispatch_code ?? rawDispatch.codigo ?? `#FACA-${Math.floor(100 + Math.random() * 899)}`
    ),
    route_id: String(rawDispatch.route_id ?? payload.route_id),
    vehicle_id: String(rawDispatch.vehicle_id ?? payload.vehicle_id),
    plate: String(
      rawDispatch.vehicle_plate ??
        rawDispatch.plate ??
        rawDispatch.placa ??
        payload.vehicle_plate ??
        matchedVeh?.plate ??
        'BUS-VIACOL'
    ),
    internal_number: String(
      rawDispatch.internal_number ?? rawDispatch.numero_interno ?? matchedVeh?.internal_number ?? '#000'
    ),
    driver_id: String(rawDispatch.driver_id ?? payload.driver_id),
    driver_name: String(
      rawDispatch.driver_name ?? rawDispatch.conductor ?? matchedDrv?.full_name ?? 'Conductor asignado'
    ),
    departure_time: String(
      rawDispatch.departure_time ??
        (payload.modality === 'programada' && payload.scheduled_time
          ? payload.scheduled_time
          : new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }))
    ),
    modality: payload.modality,
    scheduled_time: payload.scheduled_time,
    status: (String(
      rawDispatch.status ?? rawDispatch.estado ?? dispatchBody.status
    ) as DispatchRecord['status']),
    location_status: String(
      rawDispatch.location_status ?? (payload.modality === 'programada' ? 'Programado en bahía' : 'En ruta')
    ),
    minutes_since_last: Number(rawDispatch.minutes_since_last ?? 0) || 0,
    seconds_since_last: Number(rawDispatch.seconds_since_last ?? 0) || 0,
    headway_warning: Boolean(root.headway_warning ?? rawDispatch.headway_warning ?? false),
    created_at: String(rawDispatch.created_at ?? new Date().toISOString()),
  };

  return {
    dispatch: normalizedRecord,
    headway_warning: Boolean(root.headway_warning ?? normalizedRecord.headway_warning),
  };
}

/**
 * Unified active dispatches fetcher shared across Despacho Rutas, Mapa en Vivo,
 * Compra Guiada de Tiquete QR (Paso 2), and Venta Taquilla.
 *
 * Cascade:
 * 1. GET /despachos/activos (no restrictive query params)
 * 2. If empty [] or error -> GET /despachos
 * 3. If still empty [] or error -> GET /despachos/frecuencias/{routeId}
 * Filters strictly to status !== "finalizado" and !== "cancelado".
 */
export async function fetchDespachosActivos(routeId?: string): Promise<DispatchRecord[]> {
  let liveServerResponded = false;
  const targetRouteId =
    (routeId && routeId.trim()) || localState.routes[0]?.id || 'route-c13-troncal';

  const fetchLiveEndpoint = async (path: string): Promise<unknown> => {
    const response = await executeAuthorizedFetch(path, {
      method: 'GET',
      timeoutMs: 10000,
    });
    liveServerResponded = true;
    backendProbeState = 'live';
    updateConnectionMode('live');
    if (lastBackendHealth.status !== 'connected') {
      updateBackendHealth(buildBackendHealthStatus(true, getApiBaseUrl(), undefined, 'es'));
    }
    if (!response.ok) {
      const detail = await parseErrorDetail(response);
      throw new ApiError(detail, response.status);
    }
    return response.json();
  };

  const { dispatches, anyLiveSucceeded } = await resolveUnifiedActiveDispatches({
    fetchActivos: () => fetchLiveEndpoint('/despachos/activos'),
    fetchAll: () => fetchLiveEndpoint('/despachos'),
    fetchFrequencies: () => fetchLiveEndpoint(`/despachos/frecuencias/${targetRouteId}`),
    liveBuses: localState.liveBuses,
  });

  if (dispatches.length > 0 || anyLiveSucceeded || liveServerResponded) {
    return dispatches;
  }

  // Offline / unreachable backend fallback only (never triggered when live server responded)
  updateConnectionMode('local');
  const localRaw = localState.dispatches.map((d) => {
    const matchingBus = localState.liveBuses.find(
      (b) => b.dispatch_id === d.id || b.plate.toUpperCase() === d.plate.toUpperCase()
    );
    return {
      ...d,
      company: d.company || matchingBus?.company || 'ViaCol Express',
      departure_time: matchingBus?.departure_time || d.departure_time,
      available_seats: matchingBus ? (matchingBus.is_full ? 0 : matchingBus.available_seats) : 12,
      total_seats: matchingBus?.total_seats ?? 40,
      is_full: matchingBus ? matchingBus.is_full || matchingBus.available_seats <= 0 : false,
    };
  });
  return filterActiveNonFinishedDispatches(
    normalizeActiveDispatches(localRaw, localState.liveBuses)
  );
}

export async function getActiveDispatches(routeId?: string): Promise<DispatchRecord[]> {
  return fetchDespachosActivos(routeId);
}

// ---------- 7. PANEL ADMINISTRATIVO (FLOTA Y RUTAS MAESTRAS) ----------

let cachedFleetVehicles: Vehicle[] | null = null;
let cachedDriversCatalog: DriverOption[] | null = null;
let cachedAdminUsers: AdminUserRecord[] | null = null;
let cachedAdminTickets: DigitalTicket[] | null = null;

export function getCachedFleetVehicles(): Vehicle[] {
  return cachedFleetVehicles ? cachedFleetVehicles.map((v) => ({ ...v })) : [];
}

export function getCachedDriversCatalog(): DriverOption[] {
  return cachedDriversCatalog
    ? cachedDriversCatalog.map((d) => ({ ...d }))
    : localState.drivers.map((d) => ({ ...d }));
}

export function getCachedAdminUsers(): AdminUserRecord[] {
  return cachedAdminUsers ? cachedAdminUsers.map((u) => ({ ...u })) : [];
}

export function getCachedAdminTickets(): DigitalTicket[] {
  return cachedAdminTickets ? cachedAdminTickets.map((t) => ({ ...t })) : [];
}

export async function getFleetVehicles(): Promise<Vehicle[]> {
  try {
    const raw = await requestWithFallback<unknown>(
      '/admin/vehiculos',
      { method: 'GET' },
      () =>
        cachedFleetVehicles && cachedFleetVehicles.length > 0
          ? cachedFleetVehicles.map((v) => ({ ...v }))
          : localState.vehicles.map((v) => ({ ...v })),
      { alwaysAttemptLive: true, timeoutMs: 10000 }
    );
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as Record<string, unknown>)?.vehiculos)
        ? ((raw as Record<string, unknown>).vehiculos as unknown[])
        : Array.isArray((raw as Record<string, unknown>)?.vehicles)
          ? ((raw as Record<string, unknown>).vehicles as unknown[])
          : [];
    const normalized = list.map((item) => normalizeVehicle((item ?? {}) as Record<string, unknown>));
    if (normalized.length > 0 || cachedFleetVehicles === null) {
      cachedFleetVehicles = normalized;
    }
    return cachedFleetVehicles.map((v) => ({ ...v }));
  } catch (err) {
    if (cachedFleetVehicles && cachedFleetVehicles.length > 0) {
      return cachedFleetVehicles.map((v) => ({ ...v }));
    }
    throw err;
  }
}

export async function getDriversCatalog(): Promise<DriverOption[]> {
  try {
    const raw = await requestWithFallback<unknown>(
      '/admin/usuarios',
      { method: 'GET' },
      () => localState.drivers,
      { alwaysAttemptLive: false, timeoutMs: 5000 }
    );
    if (Array.isArray(raw)) {
      const normalized = normalizeAdminUsers(raw).filter((u) => u.role === 'conductor');
      if (normalized.length > 0) {
        cachedDriversCatalog = normalized.map((u) => ({
          id: u.id,
          username: u.username,
          full_name: u.full_name || u.username,
          license_label: 'Lic. C2/C3',
          available: u.is_active !== false,
        }));
        return cachedDriversCatalog.map((d) => ({ ...d }));
      }
    }
  } catch {
    // Fall back gracefully to local driver catalog when not authorized for /admin/usuarios
  }
  if (cachedDriversCatalog && cachedDriversCatalog.length > 0) {
    return cachedDriversCatalog.map((d) => ({ ...d }));
  }
  const fallbackDrivers = localState.drivers.map((d) => ({ ...d }));
  cachedDriversCatalog = fallbackDrivers;
  return fallbackDrivers;
}

export async function createAdminVehicle(req: CreateVehicleRequest): Promise<Vehicle> {
  const raw = await requestWithFallback<Record<string, unknown>>(
    '/admin/vehiculos',
    {
      method: 'POST',
      body: JSON.stringify(req),
    },
    () => {
      const normalizedPlate = req.plate.trim().toUpperCase();
      if (localState.vehicles.some((v) => v.plate.toUpperCase() === normalizedPlate)) {
        throw new ApiError(`Ya existe un vehículo registrado con la placa ${normalizedPlate}.`, 409);
      }
      const newVehicle: Vehicle = {
        id: `veh-${Date.now()}`,
        plate: normalizedPlate,
        internal_number: req.internal_number.startsWith('#')
          ? req.internal_number.trim()
          : `#${req.internal_number.trim()}`,
        capacity: Number(req.capacity) || 40,
        company: req.company.trim(),
        line_name: req.line_name.trim() || 'Servicio Estándar',
        fare_cop: Number(req.fare_cop) || 8500,
        status: 'disponible',
      };
      localState.vehicles.unshift(newVehicle);
      return newVehicle as unknown as Record<string, unknown>;
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );
  const created = normalizeVehicle(raw);
  cachedFleetVehicles = [
    created,
    ...(cachedFleetVehicles || []).filter((v) => v.plate.toUpperCase() !== created.plate.toUpperCase()),
  ];
  return created;
}

export async function updateAdminVehicle(
  plate: string,
  req: UpdateVehicleRequest
): Promise<Vehicle> {
  const normalizedPlate = plate.trim().toUpperCase();
  const raw = await requestWithFallback<Record<string, unknown>>(
    `/admin/vehiculos/${encodeURIComponent(normalizedPlate)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        ...req,
        tarifa_cop: req.fare_cop,
        estado: req.status,
        capacidad: req.capacity,
        linea: req.line_name,
        empresa: req.company,
      }),
    },
    () => {
      const target = localState.vehicles.find((v) => v.plate.toUpperCase() === normalizedPlate);
      if (!target) {
        throw new ApiError(`Vehículo con placa ${normalizedPlate} no encontrado.`, 404);
      }
      if (req.fare_cop !== undefined) target.fare_cop = Number(req.fare_cop);
      if (req.status !== undefined) target.status = req.status;
      if (req.capacity !== undefined) target.capacity = Number(req.capacity);
      if (req.line_name !== undefined) target.line_name = req.line_name;
      if (req.company !== undefined) target.company = req.company;
      return { ...target } as unknown as Record<string, unknown>;
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );
  const updated = normalizeVehicle(raw);
  if (cachedFleetVehicles) {
    cachedFleetVehicles = cachedFleetVehicles.map((v) =>
      v.plate.toUpperCase() === normalizedPlate ? updated : v
    );
  }
  return updated;
}

export async function deleteAdminVehicle(plate: string): Promise<{ plate: string; deleted: boolean }> {
  const normalizedPlate = plate.trim().toUpperCase();
  const res = await requestWithFallback<{ plate: string; deleted: boolean }>(
    `/admin/vehiculos/${encodeURIComponent(normalizedPlate)}`,
    { method: 'DELETE' },
    () => {
      const idx = localState.vehicles.findIndex((v) => v.plate.toUpperCase() === normalizedPlate);
      if (idx === -1) {
        throw new ApiError(`Vehículo con placa ${normalizedPlate} no encontrado.`, 404);
      }
      localState.vehicles.splice(idx, 1);
      return { plate: normalizedPlate, deleted: true };
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );
  if (cachedFleetVehicles) {
    cachedFleetVehicles = cachedFleetVehicles.filter(
      (v) => v.plate.toUpperCase() !== normalizedPlate
    );
  }
  return res;
}

export async function createAdminRoute(req: CreateRouteRequest): Promise<MasterRoute> {
  return requestWithFallback<MasterRoute>(
    '/admin/rutas',
    {
      method: 'POST',
      body: JSON.stringify(req),
    },
    () => {
      if (req.stops.length < 2) {
        throw new ApiError('Una ruta maestra debe tener al menos 2 paraderos georreferenciados.', 422);
      }
      const routeId = `route-${Date.now()}`;
      const stops = req.stops.map((s, idx) => ({
        id: `STOP-${req.code.replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase()}-${idx + 1}`,
        code: `STOP-${idx + 1}`,
        name: s.name.trim(),
        municipality: s.municipality.trim() || req.origin,
        direction_label: `Sentido ${req.destination}`,
        flow_status: 'Flujo Normal' as const,
        lat: s.lat,
        lng: s.lng,
        order: idx + 1,
        km_from_start: idx * 8.5,
      }));

      const newRoute: MasterRoute = {
        id: routeId,
        code: req.code.trim().toUpperCase(),
        name: req.name.trim(),
        origin: req.origin.trim(),
        destination: req.destination.trim(),
        base_fare_cop: Number(req.base_fare_cop) || 8500,
        distance_km: Math.max(10, (stops.length - 1) * 9.2),
        estimated_duration_min: Math.max(25, (stops.length - 1) * 18),
        corridor_avg_speed_kmh: 45,
        status_summary: 'Operación normal en corredor',
        delay_summary_min: 0,
        polyline: stops.map((s) => ({ lat: s.lat, lng: s.lng })),
        stops,
      };
      localState.routes.push(newRoute);
      return newRoute;
    }
  );
}

// ---------- 8. ANALÍTICA GERENCIAL (KPIs) Y GESTIÓN DE USUARIOS RBAC ----------

export async function getAdminMetrics(): Promise<AdminMetricsResponse> {
  const raw = await requestWithFallback<unknown>(
    '/admin/metricas',
    { method: 'GET' },
    () => {
      const paymentTotals: Record<string, number> = {
        Nequi: 0,
        DaviPlata: 0,
        PSE: 0,
        'Tarjeta Crédito / Débito': 0,
      };
      let totalRevenue = 0;
      let sold = 0;
      let boarded = 0;
      let cancelled = 0;

      for (const t of localState.tickets) {
        sold += 1;
        if (t.status === 'usado') boarded += 1;
        if (t.status === 'cancelado') {
          cancelled += 1;
        } else {
          totalRevenue += t.fare_cop;
          const key = t.payment_method_label || t.payment_method || 'Nequi';
          paymentTotals[key] = (paymentTotals[key] || 0) + t.fare_cop;
        }
      }

      const activeFleet = localState.vehicles.filter((v) => v.status !== 'mantenimiento').length;
      const inRoute = localState.dispatches.filter((d) => d.status === 'en_transito').length;
      const finished = localState.dispatches.filter((d) => d.status === 'finalizado').length;
      const avgOcc =
        localState.liveBuses.length > 0
          ? Math.round(
              localState.liveBuses.reduce(
                (acc, b) => acc + ((b.total_seats - b.available_seats) / Math.max(1, b.total_seats)) * 100,
                0
              ) / localState.liveBuses.length
            )
          : 0;
      const activeAlerts = localState.alerts.filter((a) => !a.resolved).length;
      const totalRatings = localState.alerts.reduce((acc, a) => acc + a.votes_count, 0) || 48;
      const avgStars =
        localState.alerts.length > 0
          ? Number(
              (
                localState.alerts.reduce((acc, a) => acc + a.rating_stars, 0) /
                localState.alerts.length
              ).toFixed(2)
            )
          : 4.6;

      return {
        ingresos_totales_cop: totalRevenue,
        ingresos_por_metodo_pago: paymentTotals,
        tiquetes_vendidos: sold,
        tiquetes_abordados: boarded,
        tiquetes_cancelados: cancelled,
        flota_total: localState.vehicles.length,
        flota_activa: activeFleet,
        despachos_en_ruta: inRoute,
        despachos_finalizados: finished,
        ocupacion_promedio_pct: avgOcc,
        alertas_viales_activas: activeAlerts,
        calificacion_promedio_estrellas: avgStars,
        total_calificaciones: totalRatings,
        updated_at: new Date().toISOString(),
      };
    }
  );
  return normalizeAdminMetrics(raw);
}

export async function getAdminUsers(): Promise<AdminUserRecord[]> {
  const raw = await requestWithFallback<unknown>(
    '/admin/usuarios',
    { method: 'GET' },
    () =>
      cachedAdminUsers && cachedAdminUsers.length > 0
        ? cachedAdminUsers.map((u) => ({ ...u }))
        : localState.adminUsers.map((u) => ({ ...u })),
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );
  const users = normalizeAdminUsers(raw);
  cachedAdminUsers = users;

  // Also enrich cachedDriversCatalog with any conductor accounts found in Supabase
  const driverUsers: DriverOption[] = users
    .filter((u) => u.role === 'conductor')
    .map((u) => ({
      id: u.id || u.username,
      username: u.username,
      full_name: u.full_name || u.username,
      license_label: u.document_id && u.document_id !== '—' ? `Lic. C2 (${u.document_id})` : 'Lic. C2 (Vigente)',
      available: Boolean(u.is_active),
    }));
  if (driverUsers.length > 0) {
    const existingIds = new Set(driverUsers.map((d) => d.id));
    cachedDriversCatalog = [
      ...driverUsers,
      ...localState.drivers.filter((d) => !existingIds.has(d.id)),
    ];
  }

  return users;
}

export async function getAdminTickets(): Promise<DigitalTicket[]> {
  try {
    const raw = await requestWithFallback<unknown>(
      '/admin/tiquetes',
      { method: 'GET' },
      () => localState.tickets.map((t) => ({ ...t })),
      { alwaysAttemptLive: true, timeoutMs: 10000 }
    );
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as Record<string, unknown>)?.tiquetes)
        ? ((raw as Record<string, unknown>).tiquetes as unknown[])
        : Array.isArray((raw as Record<string, unknown>)?.tickets)
          ? ((raw as Record<string, unknown>).tickets as unknown[])
          : Array.isArray((raw as Record<string, unknown>)?.data)
            ? ((raw as Record<string, unknown>).data as unknown[])
            : [];
    const normalized = list.map((item) => normalizeDigitalTicket((item ?? {}) as Record<string, unknown>));
    cachedAdminTickets = normalized;
    return normalized;
  } catch (err) {
    // If backend does not yet expose /admin/tiquetes (404/405), fall back gracefully to local/user tickets
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
      const fallback = cachedAdminTickets && cachedAdminTickets.length > 0
        ? cachedAdminTickets
        : localState.tickets.map((t) => ({ ...t }));
      return fallback;
    }
    throw err;
  }
}

export async function updateAdminUserRole(
  username: string,
  role: UserRole
): Promise<AdminUserRecord> {
  const cleanedUsername = username.trim();
  const raw = await requestWithFallback<unknown>(
    `/admin/usuarios/${encodeURIComponent(cleanedUsername)}/rol`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        role,
        rol: role,
      }),
    },
    () => {
      const target = localState.adminUsers.find(
        (u) => u.username.toLowerCase() === cleanedUsername.toLowerCase()
      );
      if (!target) {
        throw new ApiError(`Usuario "${cleanedUsername}" no encontrado.`, 404);
      }
      target.role = role;
      return { ...target };
    },
    { alwaysAttemptLive: true, timeoutMs: 10000 }
  );

  const normalized = normalizeAdminUsers(Array.isArray(raw) ? raw : [raw])[0];
  const updatedRecord: AdminUserRecord = normalized
    ? {
        ...normalized,
        username: normalized.username || cleanedUsername,
        role,
      }
    : {
        id: cleanedUsername,
        username: cleanedUsername,
        full_name: cleanedUsername,
        email: cleanedUsername.includes('@') ? cleanedUsername : '—',
        document_id: '—',
        role,
        is_active: true,
      };

  if (cachedAdminUsers) {
    cachedAdminUsers = cachedAdminUsers.map((u) =>
      u.username.toLowerCase() === cleanedUsername.toLowerCase() ? updatedRecord : u
    );
  }
  return updatedRecord;
}

// ---------- 9. ASISTENTE VIACOL IA (POST /asistente/chat) ----------

export async function sendAssistantChat(
  payload: AssistantChatRequest
): Promise<AssistantChatResponse> {
  const hasToken = Boolean(getStoredToken());
  const response = await executeAuthorizedFetch('/asistente/chat', {
    method: 'POST',
    skipAuth: !hasToken,
    timeoutMs: 15000,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const detail = await parseErrorDetail(response);
    throw new ApiError(detail, response.status);
  }

  const raw = await response.json().catch(() => null);
  const respuesta = extractAssistantReplyText(raw);
  if (!respuesta) {
    throw new ApiError('El asistente devolvió una respuesta vacía.', 502);
  }

  return { respuesta };
}



