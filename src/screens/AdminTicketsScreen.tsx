import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Loader2,
  RefreshCw,
  Search,
  Ticket as TicketIcon,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import { getAdminTickets, getCachedAdminTickets } from '../services/api';
import type { DigitalTicket } from '../types/viacol';
import { computeAdminTicketsSummary } from '../utils/operationalFixes';
import { formatCOP } from '../utils/transitLogic';
import {
  formatTicketSeatsSummary,
  getTicketSeatsList,
  mergeRemoteTicketsIntoStore,
} from '../utils/viacolStoreLogic';

export function AdminTicketsScreen() {
  const { tr } = useLanguage();
  const { tiquetesEmitidos, syncWithBackend } = useViaColStore();
  const cached = getCachedAdminTickets();
  const [remoteTickets, setRemoteTickets] = useState<DigitalTicket[]>(cached);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'activo' | 'usado' | 'cancelado'>('all');

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list] = await Promise.all([
        getAdminTickets().catch(() => [] as DigitalTicket[]),
        syncWithBackend(undefined, true),
      ]);
      if (!mountedRef.current) return;
      if (Array.isArray(list) && list.length > 0) {
        setRemoteTickets(list);
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [syncWithBackend]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const tickets = useMemo(
    () => mergeRemoteTicketsIntoStore(tiquetesEmitidos, remoteTickets),
    [tiquetesEmitidos, remoteTickets]
  );

  const summary = useMemo(() => computeAdminTicketsSummary(tickets), [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all') {
        const normalizedStatus = t.status === 'usado' ? 'usado' : t.status;
        if (normalizedStatus !== statusFilter) return false;
      }
      if (!q) return true;
      return (
        t.ticket_code.toLowerCase().includes(q) ||
        t.passenger_name.toLowerCase().includes(q) ||
        t.passenger_document.toLowerCase().includes(q) ||
        t.plate.toLowerCase().includes(q) ||
        t.origin.toLowerCase().includes(q) ||
        t.destination.toLowerCase().includes(q)
      );
    });
  }, [tickets, searchQuery, statusFilter]);

  return (
    <div
      data-testid="admin-tickets-screen"
      className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col"
    >
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[var(--role-soft-bg)] text-[var(--role-soft-text)] border border-[var(--role-border)] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600 text-[11px] font-bold tracking-wider uppercase">
              <TicketIcon className="w-3.5 h-3.5" aria-hidden="true" />
              {tr('Auditoría de Recaudo · Administración', 'Revenue Audit · Administration')}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {tr('Tiquetes Emitidos del Sistema', 'System Issued Tickets')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tr(
                'Consolidado administrativo de ventas web, taquilla, abordajes QR y recaudo en el corredor',
                'Administrative ledger of web sales, box office, QR boardings, and corridor revenue'
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadTickets()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 min-h-[42px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{tr('Actualizar', 'Refresh')}</span>
          </button>
        </div>
      </div>

      <div className="max-w-6xl w-full mx-auto px-4 lg:px-8 py-6 pb-28 space-y-5">
        {/* KPI Strip */}
        <section
          aria-label={tr('Métricas de tiquetes emitidos', 'Issued tickets metrics')}
          className="grid grid-cols-2 lg:grid-cols-5 gap-3"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {tr('Total Emitidos', 'Total Issued')}
            </p>
            <p
              data-testid="admin-tickets-total"
              className="font-mono-tabular text-2xl font-extrabold text-slate-900 dark:text-white mt-1"
            >
              {summary.total_tickets}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 col-span-2 lg:col-span-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              {tr('Recaudo Neto', 'Net Revenue')}
            </p>
            <p className="font-mono-tabular text-xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
              {formatCOP(summary.total_revenue_cop)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {tr('Vigentes', 'Active')}
            </p>
            <p className="font-mono-tabular text-2xl font-extrabold text-blue-700 dark:text-blue-400 mt-1">
              {summary.active_tickets}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              {tr('Abordados', 'Boarded')}
            </p>
            <p className="font-mono-tabular text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
              {summary.boarded_tickets}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <XCircle className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
              {tr('Cancelados', 'Cancelled')}
            </p>
            <p className="font-mono-tabular text-2xl font-extrabold text-red-700 dark:text-red-400 mt-1">
              {summary.cancelled_tickets}
            </p>
          </div>
        </section>

        {/* Search & Status Filters */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tr(
                'Buscar por código QR, pasajero, cédula o placa...',
                'Search by QR code, passenger, ID, or plate...'
              )}
              className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all', label: tr('Todos', 'All') },
                { id: 'activo', label: tr('Activos', 'Active') },
                { id: 'usado', label: tr('Abordados', 'Boarded') },
                { id: 'cancelado', label: tr('Cancelados', 'Cancelled') },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors min-h-[38px] ${
                  statusFilter === f.id
                    ? 'bg-[var(--role-primary)] text-white border-[var(--role-primary)]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Administrative Tickets Table */}
        <section
          aria-label={tr('Tabla administrativa de tiquetes emitidos', 'Issued tickets ledger table')}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
        >
          {loading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>{tr('Cargando registro de tiquetes emitidos...', 'Loading issued tickets ledger...')}</span>
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              {tr(
                'No se encontraron tiquetes emitidos con los filtros seleccionados.',
                'No issued tickets found for the selected filters.'
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3">{tr('Código', 'Code')}</th>
                    <th className="px-4 py-3">{tr('Pasajero', 'Passenger')}</th>
                    <th className="px-4 py-3">{tr('Trayecto', 'Segment')}</th>
                    <th className="px-4 py-3">{tr('Bus / Silla', 'Bus / Seat')}</th>
                    <th className="px-4 py-3">{tr('Pago', 'Payment')}</th>
                    <th className="px-4 py-3 text-right">{tr('Tarifa', 'Fare')}</th>
                    <th className="px-4 py-3 text-center">{tr('Estado', 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {filteredTickets.map((ticket) => (
                    <tr
                      key={ticket.id || ticket.ticket_code}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3.5 font-mono-tabular font-extrabold text-slate-900 dark:text-white whitespace-nowrap">
                        {ticket.ticket_code}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {ticket.passenger_name}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                          {ticket.passenger_document}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          {ticket.origin} → {ticket.destination}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ticket.travel_date_label || ticket.departure_time}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 font-mono-tabular whitespace-nowrap">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {ticket.plate}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {' '}
                          · {formatTicketSeatsSummary(ticket)}
                        </span>
                        {getTicketSeatsList(ticket).length > 1 && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/70 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                            1 QR
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                          <CreditCard className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                          {ticket.payment_method_label || ticket.payment_method}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono-tabular font-extrabold text-right text-slate-900 dark:text-white whitespace-nowrap">
                        {formatCOP(ticket.fare_cop)}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                            ticket.status === 'activo'
                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300'
                              : ticket.status === 'usado'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300'
                          }`}
                        >
                          {ticket.status === 'activo'
                            ? tr('Activo', 'Active')
                            : ticket.status === 'usado'
                              ? tr('Abordado', 'Boarded')
                              : tr('Cancelado', 'Cancelled')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
