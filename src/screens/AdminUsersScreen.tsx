import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import {
  getAdminUsers,
  getCachedAdminUsers,
  updateAdminUserRole,
} from '../services/api';
import type { AdminUserRecord, UserRole } from '../types/viacol';
import { filterAdminUsers } from '../utils/adminAndAssistantLogic';

const ASSIGNABLE_ROLES: { value: UserRole; labelEs: string; labelEn: string }[] = [
  { value: 'pasajero_registrado', labelEs: 'Pasajero Registrado', labelEn: 'Registered Passenger' },
  { value: 'conductor', labelEs: 'Conductor', labelEn: 'Driver' },
  { value: 'despachador', labelEs: 'Despachador', labelEn: 'Dispatcher' },
  { value: 'admin', labelEs: 'Administrador', labelEn: 'Administrator' },
];

function roleBadgeStyle(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'bg-[#F1F5F9] text-[#0F172A] border-[#CBD5E1] dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600';
    case 'despachador':
      return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0] dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800';
    case 'conductor':
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800';
    default:
      return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE] dark:bg-slate-800 dark:text-blue-300 dark:border-blue-800';
  }
}

export function AdminUsersScreen() {
  const { settings } = useSettings();
  const isEs = settings.language === 'es';

  const initialCached = getCachedAdminUsers();
  const [users, setUsers] = useState<AdminUserRecord[]>(initialCached);
  const [loading, setLoading] = useState<boolean>(initialCached.length === 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [savingUsername, setSavingUsername] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const list = await getAdminUsers();
      if (!mountedRef.current) return;
      setUsers(Array.isArray(list) ? list : []);
    } catch (err) {
      if (!mountedRef.current) return;
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : isEs
              ? 'No se pudo cargar el directorio de usuarios.'
              : 'Unable to load users directory.',
      });
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [isEs]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(
    () => filterAdminUsers(users, searchQuery, roleFilter),
    [users, searchQuery, roleFilter]
  );

  const handleRoleChange = async (userRecord: AdminUserRecord, nextRole: UserRole) => {
    if (nextRole === userRecord.role) return;
    setSavingUsername(userRecord.username);
    setFeedback(null);
    try {
      const updated = await updateAdminUserRole(userRecord.username, nextRole);
      setUsers((prev) =>
        prev.map((u) =>
          u.username === userRecord.username ? { ...u, role: updated.role } : u
        )
      );
      setFeedback({
        type: 'ok',
        text: isEs
          ? `Rol actualizado: @${userRecord.username} ahora tiene perfil "${nextRole}".`
          : `Role updated: @${userRecord.username} is now "${nextRole}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : isEs
              ? `No se pudo actualizar el rol de @${userRecord.username}.`
              : `Could not update role for @${userRecord.username}.`,
      });
    } finally {
      setSavingUsername(null);
    }
  };

  return (
    <div className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] px-4 py-5 pb-28 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[var(--role-primary)] text-white border border-white/15 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white">
                {isEs ? 'Usuarios y Permisos RBAC' : 'Users & RBAC Permissions'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {isEs
                  ? 'Administra las cuentas registradas en ViaCol y asigna roles operativos en tiempo real.'
                  : 'Manage registered ViaCol user accounts and update operational roles in real time.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadUsers}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:opacity-60 text-white border border-white/15 text-sm font-semibold min-h-[44px] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isEs ? 'Actualizar Lista' : 'Refresh List'}</span>
          </button>
        </section>

        {/* Search & Role Filters */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="admin-users-search" className="sr-only">
                {isEs ? 'Buscar usuarios' : 'Search users'}
              </label>
              <input
                id="admin-users-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isEs
                    ? 'Buscar por nombre, usuario, correo o documento...'
                    : 'Search by name, username, email, or document...'
                }
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={isEs ? 'Filtrar por rol' : 'Filter by role'}>
              {(
                [
                  { id: 'all', label: isEs ? 'Todos' : 'All' },
                  { id: 'pasajero_registrado', label: isEs ? 'Pasajero' : 'Passenger' },
                  { id: 'conductor', label: isEs ? 'Conductor' : 'Driver' },
                  { id: 'despachador', label: isEs ? 'Despachador' : 'Dispatcher' },
                  { id: 'admin', label: 'Admin' },
                ] as { id: 'all' | UserRole; label: string }[]
              ).map((tab) => {
                const active = roleFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRoleFilter(tab.id)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors min-h-[38px] ${
                      active
                        ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              {isEs
                ? `Mostrando ${filteredUsers.length} de ${users.length} usuarios registrados`
                : `Showing ${filteredUsers.length} of ${users.length} registered users`}
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-[var(--role-soft-text)] dark:text-slate-200">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isEs ? 'Control de Acceso por Rol' : 'Role-Based Access Control'}</span>
            </span>
          </div>
        </section>

        {feedback && (
          <div
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`p-3.5 rounded-xl border text-sm font-medium flex items-center gap-2.5 ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Users Table */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          {loading && users.length === 0 ? (
            <div className="p-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--role-primary)] dark:text-slate-200" />
              <p className="text-sm font-semibold">
                {isEs ? 'Cargando usuarios...' : 'Loading users...'}
              </p>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              {isEs
                ? 'No se encontraron usuarios que coincidan con los filtros actuales.'
                : 'No users matched the current search filters.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 px-4">{isEs ? 'Nombre' : 'Name'}</th>
                    <th className="py-3.5 px-4">{isEs ? 'Usuario' : 'Username'}</th>
                    <th className="py-3.5 px-4">{isEs ? 'Correo / Documento' : 'Email / Document'}</th>
                    <th className="py-3.5 px-4">{isEs ? 'Rol Actual' : 'Current Role'}</th>
                    <th className="py-3.5 px-4">{isEs ? 'Cambiar Rol RBAC' : 'Assign RBAC Role'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {filteredUsers.map((u) => {
                    const isSaving = savingUsername === u.username;
                    return (
                      <tr
                        key={u.id}
                        data-testid={`admin-user-row-${u.username}`}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-[var(--role-soft-bg)] border border-[var(--role-border)] dark:bg-slate-800 dark:border-slate-600 text-[var(--role-soft-text)] dark:text-slate-100 font-display font-bold text-xs flex items-center justify-center shrink-0">
                              {u.full_name.charAt(0).toUpperCase()}
                            </div>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {u.full_name}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs font-semibold text-slate-700 dark:text-slate-300">
                          @{u.username}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="text-slate-800 dark:text-slate-200 text-xs font-medium">
                            {u.email}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400 text-xs font-mono-tabular">
                            {u.document_id}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-semibold ${roleBadgeStyle(u.role)}`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <select
                              aria-label={`${isEs ? 'Cambiar rol de' : 'Change role for'} ${u.username}`}
                              value={u.role}
                              disabled={isSaving}
                              onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)] min-h-[38px] disabled:opacity-60"
                            >
                              {ASSIGNABLE_ROLES.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {isEs ? opt.labelEs : opt.labelEn} ({opt.value})
                                </option>
                              ))}
                            </select>
                            {isSaving && (
                              <Loader2
                                className="w-4 h-4 animate-spin text-[var(--role-primary)] dark:text-slate-200 shrink-0"
                                aria-label={isEs ? 'Guardando...' : 'Saving...'}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
