import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MapPin,
  Radio,
  ShieldCheck,
  Ticket,
  User,
  X,
} from 'lucide-react';
import { ViaColLogo } from '../components/ViaColLogo';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import type { UserProfile, UserRole } from '../types/viacol';

type RegisterRole = Exclude<UserRole, 'invitado'>;

const REGISTER_ROLES: Array<{
  role: RegisterRole;
  labelEs: string;
  labelEn: string;
}> = [
  { role: 'pasajero_registrado', labelEs: 'Pasajero', labelEn: 'Passenger' },
  { role: 'conductor', labelEs: 'Conductor', labelEn: 'Driver' },
  { role: 'despachador', labelEs: 'Despachador', labelEn: 'Dispatcher' },
  { role: 'admin', labelEs: 'Admin', labelEn: 'Admin' },
];

interface LoginScreenProps {
  onLoginSuccess: (user: UserProfile) => void;
  onEnterGuest: () => void;
}

export function LoginScreen({ onLoginSuccess, onEnterGuest }: LoginScreenProps) {
  const {
    login,
    register,
    enterAsGuest,
    backendHealth,
    refreshBackendHealth,
    authNotice,
    clearAuthNotice,
  } = useAuth();
  const { settings, resolvedTheme, updateSettings } = useSettings();
  const isEs = settings.language === 'es';

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [registerRole, setRegisterRole] = useState<RegisterRole>('pasajero_registrado');

  // Strictly empty initial fields — no hardcoded simulated credentials
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNote, setInfoNote] = useState<string | null>(null);
  const [noticeFading, setNoticeFading] = useState(false);
  const manualDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    refreshBackendHealth(settings.language);
  }, [refreshBackendHealth, settings.language]);

  // Smooth 4-second auto-fade and complete unmount for logout / 401 expiration notice
  useEffect(() => {
    if (!authNotice) {
      setNoticeFading(false);
      return;
    }
    setNoticeFading(false);
    let unmountTimer: ReturnType<typeof setTimeout> | null = null;
    const fadeTimer = setTimeout(() => {
      setNoticeFading(true);
      unmountTimer = setTimeout(() => {
        clearAuthNotice();
      }, 500);
    }, 4000);

    return () => {
      clearTimeout(fadeTimer);
      if (unmountTimer) clearTimeout(unmountTimer);
    };
  }, [authNotice, clearAuthNotice]);

  useEffect(() => {
    return () => {
      if (manualDismissTimerRef.current) clearTimeout(manualDismissTimerRef.current);
    };
  }, []);

  const dismissNoticeSmoothly = () => {
    if (!authNotice) return;
    setNoticeFading(true);
    if (manualDismissTimerRef.current) clearTimeout(manualDismissTimerRef.current);
    manualDismissTimerRef.current = setTimeout(() => {
      clearAuthNotice();
    }, 220);
  };

  const dismissNoticeImmediately = () => {
    if (!authNotice) return;
    if (manualDismissTimerRef.current) clearTimeout(manualDismissTimerRef.current);
    setNoticeFading(false);
    clearAuthNotice();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNote(null);
    dismissNoticeImmediately();

    if (!username.trim()) {
      setError(
        isEs
          ? 'Ingresa tu usuario o correo electrónico.'
          : 'Enter your username or email.'
      );
      return;
    }
    if (!password) {
      setError(
        isEs
          ? 'Ingresa tu contraseña para iniciar sesión.'
          : 'Enter your password to sign in.'
      );
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError(
        isEs
          ? 'La contraseña debe tener al menos 6 caracteres.'
          : 'Password must be at least 6 characters.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        // Unified login: POST /usuarios/login-json -> GET /usuarios/perfil detects authoritative role
        const loggedUser = await login(username.trim(), password);
        onLoginSuccess(loggedUser);
      } else {
        if (!fullName.trim()) {
          setError(
            isEs
              ? 'Ingresa tu nombre completo para completar el registro.'
              : 'Enter your full name to complete registration.'
          );
          setSubmitting(false);
          return;
        }
        if (documentId.trim() && documentId.replace(/\D/g, '').length < 6) {
          setError(
            isEs
              ? 'Ingresa un número de cédula válido (mínimo 6 dígitos).'
              : 'Enter a valid document ID (at least 6 digits).'
          );
          setSubmitting(false);
          return;
        }
        const registeredUser = await register({
          full_name: fullName.trim(),
          username: username.trim(),
          password,
          role: registerRole,
          document_id: documentId.trim() || undefined,
          email: email.trim() || undefined,
        });
        onLoginSuccess(registeredUser);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEs
            ? 'No se pudo iniciar sesión. Verifica tus credenciales.'
            : 'Authentication failed. Check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGuestClick = () => {
    dismissNoticeImmediately();
    enterAsGuest();
    onEnterGuest();
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Compact mobile top bar */}
      <header className="lg:hidden h-14 px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <button
          type="button"
          onClick={handleGuestClick}
          className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label={isEs ? 'Explorar mapa como invitado' : 'Explore map as guest'}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="font-display font-bold text-base text-slate-900 dark:text-white">
          {mode === 'login' ? (isEs ? 'Iniciar Sesión' : 'Sign In') : isEs ? 'Registro' : 'Register'}
        </span>
        <div className="w-9 h-9 rounded-full bg-[#1D4ED8] text-white flex items-center justify-center">
          <User className="w-4 h-4" aria-hidden="true" />
        </div>
      </header>

      <div className="flex-1 grid lg:grid-cols-12 items-stretch">
        {/* Desktop Left Operational Showcase Column */}
        <section className="hidden lg:flex lg:col-span-6 xl:col-span-7 bg-[#1D4ED8] text-white p-12 xl:p-16 flex-col justify-between relative overflow-hidden">
          <div
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 20% 25%, #38BDF8 0%, transparent 45%), radial-gradient(circle at 80% 75%, #16A34A 0%, transparent 45%)',
            }}
            aria-hidden="true"
          />

          <div className="relative z-10">
            <ViaColLogo dark size="lg" />
            <h1 className="font-display text-4xl xl:text-[42px] font-extrabold tracking-tight leading-[1.12] mt-10 max-w-xl text-balance">
              {isEs
                ? 'Movilidad intermunicipal en vivo para el Corredor Sabana Occidente'
                : 'Live inter-municipal mobility for the Sabana Occidente Corridor'}
            </h1>
            <p className="text-blue-100 text-base leading-relaxed mt-4 max-w-lg">
              {isEs
                ? 'Facatativá, Madrid, Mosquera, Funza y Bogotá Calle 13 conectados con telemetría GPS, reportes comunitarios de vía y tiquetes digitales con código QR.'
                : 'Facatativá, Madrid, Mosquera, Funza, and Bogotá Calle 13 connected with GPS telemetry, live road reports, and digital QR boarding passes.'}
            </p>
          </div>

          <div className="relative z-10 grid grid-cols-3 gap-6 my-10 max-w-2xl">
            <div className="bg-white/10 backdrop-blur-xs border border-white/15 rounded-2xl p-5">
              <MapPin className="w-5 h-5 text-sky-300 mb-3" aria-hidden="true" />
              <h2 className="font-display font-bold text-sm text-white">
                {isEs ? 'Mapa y ETA Real' : 'Live Map & ETA'}
              </h2>
              <p className="text-xs text-blue-100/90 mt-1 leading-relaxed">
                {isEs
                  ? 'Seguimiento de buses vía WebSocket con alertas de retraso y desvío.'
                  : 'Real-time bus tracking with delay and detour alerts.'}
              </p>
            </div>
            <div className="bg-white/10 backdrop-blur-xs border border-white/15 rounded-2xl p-5">
              <Radio className="w-5 h-5 text-amber-300 mb-3" aria-hidden="true" />
              <h2 className="font-display font-bold text-sm text-white">
                {isEs ? 'Alertas Viales' : 'Road Alerts'}
              </h2>
              <p className="text-xs text-blue-100/90 mt-1 leading-relaxed">
                {isEs
                  ? 'Incidentes, obras, bloqueos y estado de vía en tiempo real en Calle 13.'
                  : 'Incidents, roadworks, closures, and live Calle 13 road status.'}
              </p>
            </div>
            <div className="bg-white/10 backdrop-blur-xs border border-white/15 rounded-2xl p-5">
              <Ticket className="w-5 h-5 text-emerald-300 mb-3" aria-hidden="true" />
              <h2 className="font-display font-bold text-sm text-white">
                {isEs ? 'Sillas y QR' : 'Seats & QR'}
              </h2>
              <p className="text-xs text-blue-100/90 mt-1 leading-relaxed">
                {isEs
                  ? 'Reserva tu silla con Nequi, DaviPlata, PSE o tarjeta y aborda con QR.'
                  : 'Reserve your seat with Nequi, DaviPlata, PSE, or card and board with QR.'}
              </p>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-between pt-6 border-t border-white/15 text-xs text-blue-200 max-w-2xl">
            <span>
              {isEs
                ? 'Corredor Piloto · 34.5 km · 5 Paraderos Troncales'
                : 'Pilot Corridor · 34.5 km · 5 Trunk Stops'}
            </span>
            <button
              type="button"
              onClick={handleGuestClick}
              className="text-white font-semibold underline underline-offset-4 hover:text-sky-200 transition-colors"
            >
              {isEs ? 'Ver mapa público sin cuenta →' : 'Explore public map without account →'}
            </button>
          </div>
        </section>

        {/* Right / Mobile Unified Clean Auth Card (NO manual 4-role tabs on Login) */}
        <section className="lg:col-span-6 xl:col-span-5 flex flex-col items-center justify-center px-4 py-6 pb-28 sm:p-10 sm:pb-28">
          <div className="w-full max-w-[440px] bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8">
            {/* Quick Language & Theme Switcher */}
            <div className="flex items-center justify-between gap-2 mb-3">
              <span
                data-testid="login-backend-status"
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                  backendHealth.status === 'connected'
                    ? 'text-[#16A34A] dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {backendHealth.status === 'connected' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate max-w-[200px]">
                  {isEs ? 'Acceso Seguro ViaCol' : 'ViaCol Secure Sign-In'}
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({ language: settings.language === 'es' ? 'en' : 'es' })
                  }
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  {isEs ? 'ES → EN' : 'EN → ES'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })
                  }
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  {resolvedTheme === 'dark' ? '☀ Light' : '☾ Dark'}
                </button>
              </div>
            </div>

            {/* Logo & Heading */}
            <div className="flex flex-col items-center text-center">
              <ViaColLogo dark={resolvedTheme === 'dark'} size="lg" />
              <h2 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white mt-5">
                {mode === 'login'
                  ? isEs
                    ? 'Iniciar Sesión'
                    : 'Sign In'
                  : isEs
                    ? 'Crear Cuenta ViaCol'
                    : 'Create ViaCol Account'}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {mode === 'login'
                  ? isEs
                    ? 'Acceso unificado · Detectamos tu rol automáticamente'
                    : 'Unified access · Your role is detected automatically'
                  : isEs
                    ? 'Regístrate para reservar sillas y gestionar tu operación'
                    : 'Register to reserve seats and manage operations'}
              </p>
            </div>

            {authNotice && (
              <div
                role={authNotice.kind === 'session_expired' ? 'alert' : 'status'}
                aria-live="polite"
                data-testid="auth-notice-banner"
                data-notice-kind={authNotice.kind}
                className={`mt-4 flex items-center justify-between gap-2.5 px-3.5 py-3 rounded-2xl border text-xs font-semibold shadow-xs transition-all duration-500 ${
                  noticeFading
                    ? 'opacity-0 -translate-y-1 pointer-events-none'
                    : 'opacity-100 translate-y-0'
                } ${
                  authNotice.kind === 'manual_logout'
                    ? 'bg-emerald-50/95 dark:bg-emerald-950/60 border-emerald-200/90 dark:border-emerald-800/80 text-emerald-900 dark:text-emerald-100'
                    : 'bg-amber-50/95 dark:bg-amber-950/50 border-amber-200/90 dark:border-amber-800/80 text-amber-900 dark:text-amber-100'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                      authNotice.kind === 'manual_logout'
                        ? 'bg-emerald-100 dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-900/70 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {authNotice.kind === 'manual_logout' ? (
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Clock className="w-4 h-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="leading-snug">
                    {authNotice.kind === 'manual_logout'
                      ? isEs
                        ? 'Cerraste sesión de forma segura. ¡Vuelve pronto!'
                        : 'You have signed out securely. See you soon!'
                      : isEs
                        ? 'Tu sesión ha expirado por seguridad. Inicia sesión nuevamente.'
                        : 'Your session has expired for security. Please sign in again.'}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="auth-notice-dismiss-btn"
                  onClick={dismissNoticeSmoothly}
                  aria-label={isEs ? 'Cerrar notificación' : 'Dismiss notification'}
                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    authNotice.kind === 'manual_logout'
                      ? 'text-emerald-700/70 hover:text-emerald-900 hover:bg-emerald-100 dark:text-emerald-300/80 dark:hover:bg-emerald-900/70'
                      : 'text-amber-700/70 hover:text-amber-900 hover:bg-amber-100 dark:text-amber-300/80 dark:hover:bg-amber-900/70'
                  }`}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              className="mt-6 space-y-4"
              data-testid="unified-login-form"
              noValidate
            >
              {mode === 'register' && (
                <>
                  <div>
                    <label
                      htmlFor="viacol-register-role"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {isEs ? 'Tipo de Cuenta' : 'Account Role'}
                    </label>
                    <select
                      id="viacol-register-role"
                      value={registerRole}
                      onChange={(e) => setRegisterRole(e.target.value as RegisterRole)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    >
                      {REGISTER_ROLES.map((item) => (
                        <option key={item.role} value={item.role}>
                          {isEs ? item.labelEs : item.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="viacol-fullname"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {isEs ? 'Nombre Completo *' : 'Full Name *'}
                    </label>
                    <input
                      id="viacol-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={isEs ? 'Ej. Laura Gómez' : 'e.g. Laura Gomez'}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="viacol-document"
                        className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {isEs ? 'Cédula / Documento' : 'Document ID'}
                      </label>
                      <div className="relative">
                        <CreditCard
                          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          id="viacol-document"
                          type="text"
                          value={documentId}
                          onChange={(e) => setDocumentId(e.target.value)}
                          placeholder="1020485912"
                          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-tabular text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="viacol-email"
                        className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {isEs ? 'Correo electrónico' : 'Email'}
                      </label>
                      <div className="relative">
                        <Mail
                          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          id="viacol-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="correo@dominio.com"
                          className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="viacol-username"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {isEs ? 'Usuario o Correo' : 'Username or Email'}
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="viacol-username"
                    type="text"
                    value={username}
                    onChange={(e) => {
                      if (authNotice) dismissNoticeImmediately();
                      setUsername(e.target.value);
                    }}
                    placeholder={isEs ? 'ej. usuario@correo.com o conductor_01' : 'e.g. user@email.com'}
                    autoComplete="username"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="viacol-password"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    {isEs ? 'Contraseña' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() =>
                        setInfoNote(
                          isEs
                            ? 'Ingresa tus credenciales de ViaCol. El sistema detectará automáticamente si eres Pasajero, Conductor, Despachador o Administrador.'
                            : 'Enter your ViaCol credentials. Your role (Passenger, Driver, Dispatcher, or Admin) is detected automatically.'
                        )
                      }
                      className="text-xs font-semibold hover:underline text-[#1D4ED8] dark:text-sky-400"
                    >
                      {isEs ? '¿Olvidaste clave?' : 'Forgot password?'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="viacol-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      if (authNotice) dismissNoticeImmediately();
                      setPassword(e.target.value);
                    }}
                    placeholder="••••••••••"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  data-testid="login-error-alert"
                  className="flex items-start gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-medium text-[#B91C1C] dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {infoNote && (
                <div className="p-3 rounded-xl text-xs bg-[#EFF6FF] dark:bg-slate-800 text-[#1D4ED8] dark:text-slate-100 border border-[#BFDBFE] dark:border-slate-600">
                  {infoNote}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                data-testid="login-submit-btn"
                className="w-full py-3.5 px-5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm min-h-[48px] disabled:opacity-60 border border-white/15"
              >
                <span>
                  {submitting
                    ? isEs
                      ? 'Autenticando...'
                      : 'Authenticating...'
                    : mode === 'login'
                      ? isEs
                        ? 'Iniciar Sesión'
                        : 'Sign In'
                      : isEs
                        ? 'Crear Cuenta ViaCol'
                        : 'Create ViaCol Account'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>

            {/* Mode Switch & Guest Access */}
            <div className="mt-5 text-center space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {mode === 'login'
                  ? isEs
                    ? '¿No tienes cuenta?'
                    : "Don't have an account?"
                  : isEs
                    ? '¿Ya tienes una cuenta?'
                    : 'Already have an account?'}{' '}
                <button
                  type="button"
                  data-testid="toggle-auth-mode-btn"
                  onClick={() => {
                    setMode(mode === 'login' ? 'register' : 'login');
                    setError(null);
                    setInfoNote(null);
                  }}
                  className="font-bold hover:underline text-[#1D4ED8] dark:text-sky-400"
                >
                  {mode === 'login'
                    ? isEs
                      ? 'Regístrate aquí'
                      : 'Register here'
                    : isEs
                      ? 'Inicia sesión'
                      : 'Sign in'}
                </button>
              </p>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleGuestClick}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[42px]"
                >
                  {isEs
                    ? 'Explorar Mapa y ETA como Invitado'
                    : 'Explore Live Map & ETA as Guest'}
                </button>
              </div>
            </div>
          </div>

          <footer className="mt-6 text-center text-xs text-slate-400">
            {isEs
              ? '© 2026 ViaCol · Corredor Facatativá - Bogotá'
              : '© 2026 ViaCol · Facatativá - Bogotá Corridor'}
          </footer>
        </section>
      </div>
    </div>
  );
}
