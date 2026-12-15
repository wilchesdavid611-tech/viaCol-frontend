import type { BackendHealthStatus, UserProfile, UserRole } from '../types/viacol';

export const DEFAULT_FASTAPI_URL = 'http://127.0.0.1:8000';

const VALID_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'pasajero_registrado',
  'conductor',
  'despachador',
  'admin',
  'invitado',
]);

/**
 * Sanitizes any API base URL by trimming whitespace, stripping Swagger/OpenAPI suffixes
 * (/docs, /redoc, /openapi.json, optional query/hash) and removing trailing slashes.
 */
export function sanitizeApiBaseUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .replace(/\/(?:docs|redoc|openapi\.json)$/i, '')
    .replace(/\/+$/, '');
}

/**
 * Resolves the FastAPI base URL cleanly without ever appending /docs:
 * - When VITE_API_URL is configured, uses its exact sanitized value by default
 *   (ignoring stale localStorage URLs from previous environments/tunnels).
 * - Respects an explicit Settings override when saved against the same VITE_API_URL snapshot,
 *   or when VITE_API_URL is not set.
 * - Falls back to 'http://127.0.0.1:8000'.
 */
export function resolveApiBaseUrl(
  storedUrl?: string | null,
  envUrl?: string | null,
  storedEnvSnapshot?: string | null
): string {
  const cleanStored = sanitizeApiBaseUrl(storedUrl);
  const cleanEnv = sanitizeApiBaseUrl(envUrl);
  const cleanSnapshot = sanitizeApiBaseUrl(storedEnvSnapshot);

  if (cleanEnv) {
    if (cleanStored && cleanSnapshot === cleanEnv) {
      return cleanStored;
    }
    return cleanEnv;
  }

  return cleanStored || DEFAULT_FASTAPI_URL;
}

/**
 * Normalizes role values coming from FastAPI / Supabase into ViaCol's canonical RBAC union.
 */
export function normalizeUserRole(rawRole: unknown): UserRole {
  if (typeof rawRole !== 'string') return 'pasajero_registrado';
  const lowered = rawRole.trim().toLowerCase();
  if (VALID_ROLES.has(lowered as UserRole)) {
    return lowered as UserRole;
  }
  if (lowered === 'pasajero' || lowered === 'passenger') return 'pasajero_registrado';
  if (lowered === 'driver') return 'conductor';
  if (lowered === 'dispatcher' || lowered === 'despacho') return 'despachador';
  if (lowered === 'administrador' || lowered === 'administrator' || lowered === 'superadmin') {
    return 'admin';
  }
  return 'pasajero_registrado';
}

/**
 * Normalizes any FastAPI GET /usuarios/perfil response (supporting both Spanish and English field names)
 * into a strongly typed UserProfile.
 */
export function normalizeUserProfile(raw: unknown): UserProfile {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const nestedUser =
    obj.user && typeof obj.user === 'object' ? (obj.user as Record<string, unknown>) : null;
  const src = nestedUser ?? obj;

  const favoriteRaw =
    src.favorite_stops ??
    src.paraderos_favoritos ??
    src.favoritos ??
    src.stops_favoritos ??
    [];

  const favoriteStops = Array.isArray(favoriteRaw)
    ? favoriteRaw
        .map((item) => {
          if (typeof item === 'string') return item;
          if (item && typeof item === 'object' && 'id' in item) {
            return String((item as { id: unknown }).id);
          }
          return '';
        })
        .filter(Boolean)
    : [];

  const username = String(
    src.username ?? src.usuario ?? src.email ?? src.correo ?? ''
  ).trim();

  const fullName = String(
    src.full_name ?? src.nombre_completo ?? src.nombre ?? src.name ?? username
  ).trim();

  const documentIdRaw = src.document_id ?? src.cedula ?? src.documento ?? src.numero_documento;
  const emailRaw = src.email ?? src.correo;
  const phoneRaw = src.phone ?? src.telefono ?? src.celular;
  const licenseRaw = src.license_info ?? src.licencia ?? src.numero_licencia;
  const vehicleRaw = src.assigned_vehicle ?? src.vehiculo_asignado ?? src.placa_asignada;
  const stationRaw = src.station_name ?? src.estacion ?? src.terminal ?? src.bahia;

  return {
    id: String(src.id ?? src.user_id ?? src.usuario_id ?? username ?? 'user'),
    username,
    full_name: fullName || username,
    email: emailRaw ? String(emailRaw) : undefined,
    role: normalizeUserRole(src.role ?? src.rol ?? src.tipo_usuario),
    document_id: documentIdRaw ? String(documentIdRaw) : undefined,
    phone: phoneRaw ? String(phoneRaw) : undefined,
    license_info: licenseRaw ? String(licenseRaw) : undefined,
    assigned_vehicle: vehicleRaw ? String(vehicleRaw) : undefined,
    station_name: stationRaw ? String(stationRaw) : undefined,
    favorite_stops: favoriteStops,
    push_alerts_enabled: Boolean(
      src.push_alerts_enabled ?? src.alertas_push ?? src.notificaciones_activas ?? true
    ),
  };
}

/**
 * Extracts access & optional refresh JWT tokens from FastAPI /usuarios/login-json or /usuarios/refresh.
 */
export function extractAuthTokens(raw: unknown): {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  embeddedUser?: UserProfile;
} {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const accessToken = String(obj.access_token ?? obj.token ?? '').trim();
  const refreshRaw = obj.refresh_token;
  const refreshToken = typeof refreshRaw === 'string' && refreshRaw.trim() ? refreshRaw.trim() : undefined;
  const tokenType = String(obj.token_type ?? 'bearer');
  const embeddedUser =
    obj.user && typeof obj.user === 'object' ? normalizeUserProfile(obj.user) : undefined;

  return { accessToken, refreshToken, tokenType, embeddedUser };
}

/**
 * Builds the Settings -> FastAPI Backend Connection status badge from GET / response.
 */
export function buildBackendHealthStatus(
  ok: boolean,
  baseUrl: string,
  payload?: unknown,
  language: 'es' | 'en' = 'es',
  errorDetail?: string
): BackendHealthStatus {
  const checkedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (ok) {
    const obj = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const serverDetail =
      typeof obj.database === 'string'
        ? obj.database
        : typeof obj.message === 'string'
          ? obj.message
          : typeof obj.status === 'string'
            ? obj.status
            : undefined;

    return {
      status: 'connected',
      label:
        language === 'en'
          ? 'Connected: Supabase Cloud (PostgreSQL)'
          : 'Conectado: Supabase Cloud (PostgreSQL)',
      detail: serverDetail,
      baseUrl,
      checkedAt,
    };
  }

  return {
    status: 'disconnected',
    label:
      language === 'en'
        ? 'Disconnected from FastAPI'
        : 'Sin conexión a FastAPI',
    detail:
      errorDetail ||
      (language === 'en'
        ? `Could not reach ${baseUrl}`
        : `No se pudo contactar ${baseUrl}`),
    baseUrl,
    checkedAt,
  };
}

export interface JwtInterceptorDeps {
  fetchImpl: typeof fetch;
  getBaseUrl: () => string;
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  setTokens: (accessToken: string | null, refreshToken?: string | null) => void;
  onSessionExpired: (reason?: string) => void;
}

/**
 * Creates a centralized HTTP request executor with automatic JWT Bearer attachment
 * and single-flight 401 -> POST /usuarios/refresh -> retry interception.
 */
export function createJwtHttpExecutor(deps: JwtInterceptorDeps) {
  let refreshPromise: Promise<string | null> | null = null;

  const attemptRefresh = async (): Promise<string | null> => {
    if (refreshPromise) return refreshPromise;

    const currentAccess = deps.getAccessToken();
    const currentRefresh = deps.getRefreshToken();
    if (!currentAccess && !currentRefresh) {
      return null;
    }

    refreshPromise = (async () => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (currentAccess) {
          headers.Authorization = `Bearer ${currentAccess}`;
        }

        const res = await deps.fetchImpl(`${deps.getBaseUrl()}/usuarios/refresh`, {
          method: 'POST',
          headers,
          body: JSON.stringify(
            currentRefresh ? { refresh_token: currentRefresh } : {}
          ),
        });

        if (!res.ok) {
          return null;
        }

        const data = await res.json().catch(() => null);
        const { accessToken, refreshToken } = extractAuthTokens(data);
        if (!accessToken) {
          return null;
        }

        deps.setTokens(accessToken, refreshToken ?? currentRefresh);
        return accessToken;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();

    return refreshPromise;
  };

  return async function executeAuthorizedFetch(
    path: string,
    options: RequestInit & { skipAuth?: boolean; timeoutMs?: number } = {}
  ): Promise<Response> {
    const { skipAuth = false, timeoutMs = 8000, ...fetchOptions } = options;

    const runRequest = async (tokenOverride?: string | null): Promise<Response> => {
      const headers: Record<string, string> = {
        ...(fetchOptions.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(fetchOptions.headers as Record<string, string> | undefined),
      };

      const token = tokenOverride !== undefined ? tokenOverride : deps.getAccessToken();
      if (!skipAuth && token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await deps.fetchImpl(`${deps.getBaseUrl()}${path}`, {
          ...fetchOptions,
          headers,
          signal: fetchOptions.signal ?? controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    const initialResponse = await runRequest();

    const isAuthEndpoint =
      path.startsWith('/usuarios/login') ||
      path.startsWith('/usuarios/registro') ||
      path.startsWith('/usuarios/refresh');

    if (initialResponse.status !== 401 || skipAuth || isAuthEndpoint) {
      return initialResponse;
    }

    // Protected endpoint returned 401 -> attempt POST /usuarios/refresh once
    const refreshedToken = await attemptRefresh();
    if (refreshedToken) {
      const retried = await runRequest(refreshedToken);
      if (retried.status !== 401) {
        return retried;
      }
    }

    // Refresh failed or retried request still returned 401 -> clear expired session
    deps.setTokens(null, null);
    deps.onSessionExpired('Tu sesión expiró. Inicia sesión nuevamente.');
    return initialResponse;
  };
}
