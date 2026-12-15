import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackendHealthStatus,
  createJwtHttpExecutor,
  normalizeUserProfile,
  resolveApiBaseUrl,
  sanitizeApiBaseUrl,
} from './apiAuthHelpers';

test('resolveApiBaseUrl uses exact VITE_API_URL without /docs and ignores stale stored URLs', () => {
  assert.equal(sanitizeApiBaseUrl('https://api.viacol.co/docs'), 'https://api.viacol.co');
  assert.equal(sanitizeApiBaseUrl('https://api.viacol.co/docs/'), 'https://api.viacol.co');
  assert.equal(sanitizeApiBaseUrl('https://api.viacol.co/docs#/default/login'), 'https://api.viacol.co');
  assert.equal(resolveApiBaseUrl('', 'https://api.viacol.co/docs'), 'https://api.viacol.co');
  // Stale localhost or stale previous tunnel in localStorage must NOT override new VITE_API_URL
  assert.equal(
    resolveApiBaseUrl('http://127.0.0.1:8000', 'https://viacol-backend.onrender.com/docs/'),
    'https://viacol-backend.onrender.com'
  );
  assert.equal(
    resolveApiBaseUrl('https://old-tunnel.lhr.life', 'https://new-tunnel.lhr.life'),
    'https://new-tunnel.lhr.life'
  );
  // Explicit Settings override saved with matching env snapshot is honored (and sanitized)
  assert.equal(
    resolveApiBaseUrl(
      'https://custom.viacol.co/docs/',
      'https://new-tunnel.lhr.life',
      'https://new-tunnel.lhr.life'
    ),
    'https://custom.viacol.co'
  );
  assert.equal(resolveApiBaseUrl('', 'http://env.local:9000/'), 'http://env.local:9000');
  assert.equal(resolveApiBaseUrl(null, undefined), 'http://127.0.0.1:8000');
});

test('normalizeUserProfile parses Spanish and English FastAPI /usuarios/perfil payloads', () => {
  const spanishProfile = normalizeUserProfile({
    id: 42,
    username: 'laura.gomez',
    nombre_completo: 'Laura Gómez',
    cedula: '1019283746',
    rol: 'conductor',
    paraderos_favoritos: ['STOP-MOSQ-01', 'STOP-FACA-01'],
    alertas_push: true,
  });

  assert.equal(spanishProfile.id, '42');
  assert.equal(spanishProfile.full_name, 'Laura Gómez');
  assert.equal(spanishProfile.document_id, '1019283746');
  assert.equal(spanishProfile.role, 'conductor');
  assert.deepEqual(spanishProfile.favorite_stops, ['STOP-MOSQ-01', 'STOP-FACA-01']);
  assert.equal(spanishProfile.push_alerts_enabled, true);

  const englishProfile = normalizeUserProfile({
    id: 'u-9',
    username: 'ana_admin',
    full_name: 'Ana Rojas',
    role: 'admin',
    favorite_stops: [{ id: 'STOP-C13-01' }],
    push_alerts_enabled: false,
  });
  assert.equal(englishProfile.role, 'admin');
  assert.deepEqual(englishProfile.favorite_stops, ['STOP-C13-01']);
  assert.equal(englishProfile.push_alerts_enabled, false);
});

test('buildBackendHealthStatus returns green Supabase Cloud label on HTTP 200', () => {
  const ok = buildBackendHealthStatus(true, 'http://127.0.0.1:8000', { status: 'ok' }, 'es');
  assert.equal(ok.status, 'connected');
  assert.equal(ok.label, 'Conectado: Supabase Cloud (PostgreSQL)');

  const fail = buildBackendHealthStatus(false, 'http://127.0.0.1:8000', undefined, 'es', 'ECONNREFUSED');
  assert.equal(fail.status, 'disconnected');
  assert.match(fail.detail || '', /ECONNREFUSED/);
});

test('JWT interceptor attaches Bearer token, refreshes via POST /usuarios/refresh on 401, and retries once', async () => {
  let accessToken: string | null = 'expired-token';
  let refreshToken: string | null = 'refresh-abc';
  let expiredCalled = false;
  const calls: Array<{ url: string; auth?: string; method?: string }> = [];

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = String(url);
    const headers = (init?.headers || {}) as Record<string, string>;
    calls.push({ url: urlStr, auth: headers.Authorization, method: init?.method });

    if (urlStr.endsWith('/usuarios/perfil') && headers.Authorization === 'Bearer expired-token') {
      return new Response(JSON.stringify({ detail: 'Token expirado' }), { status: 401 });
    }
    if (urlStr.endsWith('/usuarios/refresh')) {
      return new Response(
        JSON.stringify({ access_token: 'fresh-token-999', token_type: 'bearer' }),
        { status: 200 }
      );
    }
    if (urlStr.endsWith('/usuarios/perfil') && headers.Authorization === 'Bearer fresh-token-999') {
      return new Response(
        JSON.stringify({ id: '1', username: 'real_user', full_name: 'Usuario Real', role: 'pasajero_registrado' }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  const exec = createJwtHttpExecutor({
    fetchImpl: mockFetch,
    getBaseUrl: () => 'http://127.0.0.1:8000',
    getAccessToken: () => accessToken,
    getRefreshToken: () => refreshToken,
    setTokens: (a, r) => {
      accessToken = a;
      if (r !== undefined) refreshToken = r;
    },
    onSessionExpired: () => {
      expiredCalled = true;
    },
  });

  const res = await exec('/usuarios/perfil', { method: 'GET' });
  assert.equal(res.status, 200);
  assert.equal(accessToken, 'fresh-token-999');
  assert.equal(expiredCalled, false);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, 'http://127.0.0.1:8000/usuarios/refresh');
});

test('JWT interceptor clears session and notifies onSessionExpired when refresh fails on 401', async () => {
  let accessToken: string | null = 'bad-token';
  let refreshToken: string | null = 'bad-refresh';
  let expiredReason: string | undefined;

  const mockFetch = (async (url: string | URL | Request) => {
    const urlStr = String(url);
    if (urlStr.endsWith('/usuarios/refresh')) {
      return new Response(JSON.stringify({ detail: 'Refresh expired' }), { status: 401 });
    }
    return new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 });
  }) as typeof fetch;

  const exec = createJwtHttpExecutor({
    fetchImpl: mockFetch,
    getBaseUrl: () => 'http://127.0.0.1:8000',
    getAccessToken: () => accessToken,
    getRefreshToken: () => refreshToken,
    setTokens: (a, r) => {
      accessToken = a;
      if (r !== undefined) refreshToken = r;
    },
    onSessionExpired: (reason) => {
      expiredReason = reason;
    },
  });

  const res = await exec('/usuarios/favoritos', { method: 'PUT', body: '{}' });
  assert.equal(res.status, 401);
  assert.equal(accessToken, null);
  assert.equal(refreshToken, null);
  assert.ok(expiredReason && expiredReason.length > 0);
});

test('POST /usuarios/login-json uses exact sanitized VITE_API_URL without /docs', async () => {
  const captured: Array<{ url: string; method?: string; body?: BodyInit | null; auth?: string }> = [];
  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers || {}) as Record<string, string>;
    captured.push({
      url: String(url),
      method: init?.method,
      body: init?.body,
      auth: headers.Authorization,
    });
    return new Response(
      JSON.stringify({ access_token: 'jwt-123', token_type: 'bearer' }),
      { status: 200 }
    );
  }) as typeof fetch;

  const baseUrl = resolveApiBaseUrl(null, 'https://viacol-api.onrender.com/docs');
  const exec = createJwtHttpExecutor({
    fetchImpl: mockFetch,
    getBaseUrl: () => baseUrl,
    getAccessToken: () => null,
    getRefreshToken: () => null,
    setTokens: () => {},
    onSessionExpired: () => {},
  });

  const res = await exec('/usuarios/login-json', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify({ username: 'david@viacol.co', password: 'secret' }),
  });

  assert.equal(res.status, 200);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, 'https://viacol-api.onrender.com/usuarios/login-json');
  assert.equal(captured[0].method, 'POST');
  assert.equal(captured[0].auth, undefined);
  assert.deepEqual(JSON.parse(String(captured[0].body)), {
    username: 'david@viacol.co',
    password: 'secret',
  });
});

