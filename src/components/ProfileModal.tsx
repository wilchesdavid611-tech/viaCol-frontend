import React, { useState } from 'react';
import {
  AlertCircle,
  Bell,
  Building2,
  Bus,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  IdCard,
  LogIn,
  LogOut,
  Mail,
  Route,
  ShieldCheck,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import type { CorridorStop, LiveBus } from '../types/viacol';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  stops: CorridorStop[];
  buses?: LiveBus[];
  onGoToLogin: () => void;
  onOpenSettings: () => void;
}

export function ProfileModal({
  isOpen,
  onClose,
  buses = [],
  onGoToLogin,
  onOpenSettings,
}: ProfileModalProps) {
  const { user, isGuest, isAuthenticated, setPushAlerts, logout } = useAuth();
  const { settings, t } = useSettings();
  const isEs = settings.language === 'es';

  const [savingAlerts, setSavingAlerts] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const role = user?.role ?? 'invitado';
  const isPassenger = role === 'pasajero_registrado' || role === 'invitado';
  const isDriver = role === 'conductor';
  const isOpsOrAdmin = role === 'despachador' || role === 'admin';

  // Resolve assigned vehicle for driver profile
  const assignedBus =
    buses.find(
      (b) =>
        user?.full_name &&
        b.driver_name?.toLowerCase().includes(user.full_name.split(' ')[0].toLowerCase())
    ) || buses[0];

  const handleTogglePush = async () => {
    setAlertError(null);
    setSavingAlerts(true);
    try {
      await setPushAlerts(!(user?.push_alerts_enabled ?? false));
    } catch (err) {
      setAlertError(
        err instanceof Error
          ? err.message
          : isEs
            ? 'No se pudo actualizar tu preferencia de alertas.'
            : 'Could not update alert preferences.'
      );
    } finally {
      setSavingAlerts(false);
    }
  };

  const handleSignOutAndSwitch = () => {
    logout();
    onClose();
    onGoToLogin();
  };

  const roleLabel = user ? t.roles[user.role] : t.roles.invitado;

  const opsPermissions =
    role === 'admin'
      ? isEs
        ? [
            'Gestión RBAC de Usuarios y Roles',
            'CRUD Maestro de Flota y Corredores',
            'Auditoría Global de Tiquetes y Recaudo',
            'Control de Despachos y Resolución de Alertas',
          ]
        : [
            'RBAC User & Role Management',
            'Master Fleet & Corridor CRUD',
            'Global Ticket & Revenue Audit',
            'Dispatch Control & Alert Resolution',
          ]
      : isEs
        ? [
            'Autorización de Salidas (Inmediata / Programada)',
            'Despacho en Cola 1-Clic y Control de Frecuencia',
            'Venta Rápida en Taquilla y Emisión QR',
            'Gestión y Cierre de Alertas Viales',
          ]
        : [
            'Departure Authorization (Immediate / Scheduled)',
            '1-Click Queue Dispatch & Headway Control',
            'Quick Booth Ticket Sale & QR Issuance',
            'Road Alert Management & Resolution',
          ];

  const opsQuickLog =
    role === 'admin'
      ? isEs
        ? [
            { time: 'Hace 4 min', action: 'KPIs de corredor Calle 13 sincronizados' },
            { time: 'Hace 19 min', action: 'Verificación de flota activa (Flota Sabana S.A.)' },
            { time: 'Hace 42 min', action: 'Auditoría RBAC de operadores en turno' },
          ]
        : [
            { time: '4 min ago', action: 'Calle 13 corridor KPIs synchronized' },
            { time: '19 min ago', action: 'Active fleet verification (Flota Sabana S.A.)' },
            { time: '42 min ago', action: 'RBAC operator shift audit' },
          ]
      : isEs
        ? [
            { time: 'Hace 3 min', action: 'Control de despacho activo en Bahía 03' },
            { time: 'Hace 11 min', action: 'Intervalo regulado < 8 min verificado en corredor C13' },
            { time: 'Hace 24 min', action: 'Sincronización de taquilla QR en Terminal Facatativá' },
          ]
        : [
            { time: '3 min ago', action: 'Active dispatch control at Bay 03' },
            { time: '11 min ago', action: 'Regulated headway < 8 min verified on C13 corridor' },
            { time: '24 min ago', action: 'QR box office sync at Facatativá Terminal' },
          ];

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      data-testid="profile-modal"
    >
      <div className="w-full sm:max-w-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2
              id="profile-modal-title"
              className="font-display text-lg font-bold text-slate-900 dark:text-white"
            >
              {isEs ? 'Perfil de Usuario' : 'User Profile'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAuthenticated
                ? isEs
                  ? `Sesión verificada · Rol ${roleLabel}`
                  : `Verified Session · ${roleLabel}`
                : isEs
                  ? 'Modo invitado · Inicia sesión para sincronizar'
                  : 'Guest mode · Sign in to sync'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
            aria-label={isEs ? 'Cerrar panel de perfil' : 'Close profile dialog'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Authenticated User Header Card */}
          <section
            aria-label={isEs ? 'Cuenta autenticada' : 'Authenticated account'}
            data-testid="authenticated-user-card"
            className="p-4 rounded-2xl border border-[var(--role-border)] bg-[var(--role-soft-bg)] dark:bg-slate-800/80 dark:border-slate-600 space-y-3"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-[var(--role-primary)] text-white border border-white/15 flex items-center justify-center font-display font-extrabold text-lg shrink-0">
                {user?.full_name?.charAt(0).toUpperCase() || <User className="w-5 h-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white truncate">
                    {user?.full_name || t.roles.invitado}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/80 border border-[var(--role-border)] dark:border-slate-600 text-[var(--role-soft-text)] dark:text-slate-100 text-[11px] font-bold">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                  {isGuest ? t.nav.guestNoSession : `@${user?.username}`}
                </p>
              </div>
            </div>

            {isAuthenticated && user && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 text-xs">
                {user.document_id && (
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <CreditCard className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="font-mono-tabular">
                      {isEs ? 'C.C.' : 'ID'} {user.document_id}
                    </span>
                  </div>
                )}
                {user.email && (
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300 truncate">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">{user.email}</span>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* ROLE 1: PASSENGER VIEW — Arrival Alerts only */}
          {isPassenger && (
            <div className="space-y-4" data-testid="profile-passenger-section">
              {alertError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{alertError}</span>
                </div>
              )}

              {/* Arrival Alerts Switch */}
              <div className="flex items-center justify-between px-3.5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                <div className="flex items-center gap-2.5">
                  <Bell className="w-4 h-4 text-[var(--role-soft-text)] dark:text-slate-200" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t.settings.pushAlertsLabel}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t.settings.pushAlertsDesc}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={savingAlerts}
                  aria-checked={user?.push_alerts_enabled ?? false}
                  onClick={handleTogglePush}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                    user?.push_alerts_enabled ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                  aria-label={t.settings.pushAlertsLabel}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      user?.push_alerts_enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* ROLE 2: DRIVER VIEW — License, Assigned Vehicle, Shift Status, Daily Trips (NO Favorite Stops) */}
          {isDriver && (
            <section
              aria-label="Información operativa del conductor"
              data-testid="profile-driver-section"
              className="space-y-3"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Ficha Operativa de Cabina
              </h3>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30">
                  <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <IdCard className="w-3.5 h-3.5" aria-hidden="true" />
                    Licencia RUNT
                  </p>
                  <p className="font-mono-tabular text-sm font-extrabold text-slate-900 dark:text-white mt-1">
                    C2-{user?.document_id || '80452190'}
                  </p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                    Vigente 2028
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Bus className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                    Vehículo Asignado
                  </p>
                  <p className="font-mono-tabular text-sm font-extrabold text-slate-900 dark:text-white mt-1">
                    {assignedBus?.plate
                      ? `${assignedBus.plate} · ${assignedBus.internal_number || '#000'}`
                      : isEs
                        ? 'Sin asignar'
                        : 'Unassigned'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {assignedBus?.company || 'Flota Sabana S.A.'}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    Estado del Turno
                  </p>
                  <p className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
                    Turno Activo · Mañana
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    05:30 – 15:30 · Bahía 03
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Route className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                    Recorridos Hoy
                  </p>
                  <p className="font-mono-tabular text-sm font-extrabold text-slate-900 dark:text-white mt-1">
                    4 despachos
                  </p>
                  <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 mt-0.5">
                    138.0 km · C13 Troncal
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* ROLE 3: DISPATCHER / ADMIN VIEW — Terminal, Permissions, Quick Operational Log */}
          {isOpsOrAdmin && (
            <div className="space-y-4" data-testid="profile-ops-section">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Building2 className="w-4 h-4 text-[var(--role-primary)] shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Terminal Asignado
                    </p>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {role === 'admin'
                        ? 'Centro de Control Sabana Occidente (C13)'
                        : 'Terminal Facatativá · Bahía 03'}
                    </p>
                  </div>
                </div>
                <span className="font-mono-tabular text-[11px] font-bold px-2 py-1 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 shrink-0">
                  ACTIVO
                </span>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                  Permisos Activos RBAC
                </h3>
                <ul className="space-y-1.5">
                  {opsPermissions.map((perm) => (
                    <li
                      key={perm}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />
                      <span>{perm}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <ClipboardList className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                  Bitácora Rápida de Operación
                </h3>
                <ul className="space-y-1.5">
                  {opsQuickLog.map((entry) => (
                    <li
                      key={entry.action}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-xs"
                    >
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                        {entry.action}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        {entry.time}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Direct Shortcut to Full Settings Screen */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
            className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/80 transition-colors min-h-[48px]"
          >
            <span className="flex items-center gap-2.5 text-sm font-bold text-slate-800 dark:text-white">
              <SlidersHorizontal
                className="w-4 h-4 text-[var(--role-soft-text)] dark:text-slate-200"
                aria-hidden="true"
              />
              <span>
                {t.settings.title} ({isEs ? 'Idioma, Tema, Preferencias' : 'Language, Theme, Preferences'})
              </span>
            </span>
            <span className="text-xs font-semibold text-[var(--role-soft-text)] dark:text-slate-200">
              {isEs ? 'Abrir →' : 'Open →'}
            </span>
          </button>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex items-center justify-between gap-3">
          {isGuest || !isAuthenticated ? (
            <button
              type="button"
              data-testid="profile-signin-btn"
              onClick={() => {
                onClose();
                onGoToLogin();
              }}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--role-primary)] text-white text-sm font-bold hover:bg-[var(--role-primary-hover)] transition-colors min-h-[44px]"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>{t.profile.signInOrRegister}</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="profile-logout-btn"
              onClick={handleSignOutAndSwitch}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-red-200 dark:border-red-900/80 bg-red-50 dark:bg-red-950/50 text-[#B91C1C] dark:text-red-300 text-sm font-bold hover:bg-red-100 dark:hover:bg-red-950 transition-colors min-h-[44px]"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>{t.profile.signOut}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
