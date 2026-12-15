import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bus,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  RefreshCw,
  Star,
  Ticket,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OperationalTelemetryAlertsBanner } from '../components/OperationalTelemetryAlertsBanner';
import { useSettings } from '../context/SettingsContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import { getAdminMetrics, getFleetVehicles, getLiveBuses } from '../services/api';
import type { AdminMetricsResponse, LiveBus, Vehicle } from '../types/viacol';
import {
  buildFleetOpsChartData,
  buildPaymentMethodChartData,
  buildTicketFunnelChartData,
} from '../utils/adminAndAssistantLogic';
import {
  computeCompanyOccupancyComparison,
  computeHeadwayCompliancePct,
} from '../utils/operationalFixes';
import {
  detectOperationalTelemetryAlerts,
  type OperationalTelemetryAlert,
} from '../utils/telematicsLogic';
import { formatCOP } from '../utils/transitLogic';
import { computeEnhancedAdminMetrics } from '../utils/viacolStoreLogic';

const PAYMENT_BAR_COLORS = ['#0F172A', '#1D4ED8', '#059669', '#D97706', '#475569'];

interface AdminAnalyticsScreenProps {
  operationalAlerts?: OperationalTelemetryAlert[];
}

export function AdminAnalyticsScreen({ operationalAlerts }: AdminAnalyticsScreenProps) {
  const { resolvedTheme, settings } = useSettings();
  const {
    despachosActivos,
    tiquetesEmitidos,
    dispatchRecords,
    getLiveBusesForStops,
    syncWithBackend,
  } = useViaColStore();
  const isDark = resolvedTheme === 'dark';
  const isEs = settings.language === 'es';

  const [baseMetrics, setBaseMetrics] = useState<AdminMetricsResponse | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [remoteLiveBuses, setRemoteLiveBuses] = useState<LiveBus[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [metricsRes, vehiclesRes, liveRes] = await Promise.allSettled([
        getAdminMetrics(),
        getFleetVehicles(),
        getLiveBuses('route-c13-troncal'),
        syncWithBackend('route-c13-troncal', true),
      ]);

      if (metricsRes.status === 'fulfilled') {
        setBaseMetrics(metricsRes.value);
      }
      if (vehiclesRes.status === 'fulfilled') setVehicles(vehiclesRes.value);
      if (liveRes.status === 'fulfilled') setRemoteLiveBuses(liveRes.value);
    } catch {
      // Fall back seamlessly to shared store KPIs
    } finally {
      setLoading(false);
    }
  }, [syncWithBackend]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const metrics = useMemo(
    () => computeEnhancedAdminMetrics(baseMetrics, despachosActivos, tiquetesEmitidos),
    [baseMetrics, despachosActivos, tiquetesEmitidos]
  );

  const liveBuses = useMemo(
    () => (remoteLiveBuses.length > 0 ? remoteLiveBuses : getLiveBusesForStops()),
    [remoteLiveBuses, getLiveBusesForStops]
  );

  const dispatches = dispatchRecords;

  const paymentData = useMemo(
    () => (metrics ? buildPaymentMethodChartData(metrics.ingresos_por_metodo_pago) : []),
    [metrics]
  );

  const ticketFunnelData = useMemo(
    () => (metrics ? buildTicketFunnelChartData(metrics) : []),
    [metrics]
  );

  const fleetOpsData = useMemo(
    () => (metrics ? buildFleetOpsChartData(metrics) : []),
    [metrics]
  );

  const companyOccupancyData = useMemo(
    () => computeCompanyOccupancyComparison(vehicles, liveBuses),
    [vehicles, liveBuses]
  );

  const headwayCompliance = useMemo(
    () =>
      computeHeadwayCompliancePct(
        dispatches,
        (settings.targetHeadwayMinutes || 8) * 60
      ),
    [dispatches, settings.targetHeadwayMinutes]
  );

  const axisTickColor = isDark ? '#94A3B8' : '#475569';
  const gridStroke = isDark ? '#1E293B' : '#E2E8F0';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
    borderColor: isDark ? '#334155' : '#E2E8F0',
    borderRadius: '12px',
    color: isDark ? '#F8FAFC' : '#0F172A',
    fontSize: '12px',
  };

  return (
    <div className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] px-4 py-5 pb-28 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[var(--role-primary)] text-white border border-white/15 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white">
                {isEs ? 'Analítica y KPIs Gerenciales' : 'Executive Analytics & KPIs'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {isEs
                  ? 'Indicadores consolidados de finanzas, operación de flota y calidad del corredor Sabana Occidente.'
                  : 'Consolidated financial, fleet operations, and corridor service quality KPIs.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadMetrics}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:opacity-60 text-white border border-white/15 text-sm font-semibold min-h-[44px] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isEs ? 'Actualizar KPIs' : 'Refresh KPIs'}</span>
          </button>
        </section>

        {/* Automatic Operational Telemetry Alerts (Overspeed & Tortugueo) */}
        {settings.autoTelemetryAlertsEnabled && (
          <OperationalTelemetryAlertsBanner
            alerts={
              operationalAlerts ??
              detectOperationalTelemetryAlerts(liveBuses, [], {}).alerts
            }
          />
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 flex items-center gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading && !metrics ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-[var(--role-primary)] dark:text-slate-200" />
            <p className="text-sm font-semibold">
              {isEs ? 'Cargando indicadores gerenciales...' : 'Loading executive KPIs...'}
            </p>
          </div>
        ) : metrics ? (
          <>
            {/* BLOQUE 1: FINANZAS */}
            <section
              aria-labelledby="kpi-finanzas-heading"
              className="space-y-4"
            >
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-[var(--role-primary)] dark:text-slate-200" aria-hidden="true" />
                <h2
                  id="kpi-finanzas-heading"
                  className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white"
                >
                  {isEs ? '1. Finanzas y Recaudo' : '1. Finance & Revenue'}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isEs ? 'Ingresos Totales (COP)' : 'Total Revenue (COP)'}
                  </p>
                  <p
                    data-testid="kpi-ingresos-totales"
                    className="text-2xl font-display font-bold font-mono-tabular text-[var(--role-soft-text)] dark:text-slate-100 mt-1.5"
                  >
                    {formatCOP(metrics.ingresos_totales_cop)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {paymentData.length} {isEs ? 'métodos de pago registrados' : 'payment methods tracked'}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isEs ? 'Tiquetes Vendidos' : 'Tickets Sold'}
                  </p>
                  <p
                    data-testid="kpi-tiquetes-vendidos"
                    className="text-2xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white mt-1.5"
                  >
                    {metrics.tiquetes_vendidos.toLocaleString('es-CO')}
                  </p>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-1">
                    <Ticket className="w-3.5 h-3.5 text-[var(--role-primary)] dark:text-slate-300" />
                    <span>{isEs ? 'Emisión total QR' : 'Total QR issued'}</span>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isEs ? 'Tiquetes Abordados' : 'Tickets Boarded'}
                  </p>
                  <p
                    data-testid="kpi-tiquetes-abordados"
                    className="text-2xl font-display font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400 mt-1.5"
                  >
                    {metrics.tiquetes_abordados.toLocaleString('es-CO')}
                  </p>
                  <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {metrics.tiquetes_vendidos > 0
                        ? `${Math.round((metrics.tiquetes_abordados / metrics.tiquetes_vendidos) * 100)}% ${isEs ? 'efectividad' : 'boarding rate'}`
                        : '0%'}
                    </span>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isEs ? 'Tiquetes Cancelados' : 'Tickets Cancelled'}
                  </p>
                  <p
                    data-testid="kpi-tiquetes-cancelados"
                    className="text-2xl font-display font-bold font-mono-tabular text-red-600 dark:text-red-400 mt-1.5"
                  >
                    {metrics.tiquetes_cancelados.toLocaleString('es-CO')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {metrics.tiquetes_vendidos > 0
                      ? `${Math.round((metrics.tiquetes_cancelados / metrics.tiquetes_vendidos) * 100)}% ${isEs ? 'sobre emisión' : 'of total sold'}`
                      : '0%'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Bar Chart: Ingresos por método de pago */}
                <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                        {isEs ? 'Ingresos por Método de Pago' : 'Revenue by Payment Method'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isEs ? 'Desglose en pesos colombianos (COP)' : 'Breakdown in Colombian Pesos (COP)'}
                      </p>
                    </div>
                  </div>
                  <div className="h-64 w-full" data-testid="chart-payment-methods">
                    {paymentData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={paymentData} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                          <XAxis
                            dataKey="method"
                            tick={{ fill: axisTickColor, fontSize: 12 }}
                            axisLine={{ stroke: gridStroke }}
                            tickLine={false}
                          />
                          <YAxis
                            tick={{ fill: axisTickColor, fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(val: number) =>
                              val >= 1_000_000
                                ? `$${(val / 1_000_000).toFixed(1)}M`
                                : val >= 1_000
                                  ? `$${Math.round(val / 1_000)}k`
                                  : `$${val}`
                            }
                          />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(value: unknown) => [formatCOP(Number(value) || 0), isEs ? 'Recaudo' : 'Revenue']}
                          />
                          <Bar dataKey="amount" radius={[8, 8, 0, 0]}>
                            {paymentData.map((entry, idx) => (
                              <Cell
                                key={entry.method}
                                fill={PAYMENT_BAR_COLORS[idx % PAYMENT_BAR_COLORS.length]}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                        {isEs ? 'Sin recaudo registrado aún.' : 'No payment records yet.'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Pie Chart: Estado de Tiquetes */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col">
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    {isEs ? 'Distribución de Tiquetes' : 'Ticket Distribution'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                    {isEs ? 'Vendidos vs Abordados vs Cancelados' : 'Sold vs Boarded vs Cancelled'}
                  </p>
                  <div className="h-48 w-full" data-testid="chart-tickets-pie">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={ticketFunnelData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={44}
                          outerRadius={72}
                          paddingAngle={3}
                          isAnimationActive={false}
                        >
                          {ticketFunnelData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {ticketFunnelData.map((item) => (
                      <div key={item.name} className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          {item.name}
                        </span>
                        <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                          {item.value.toLocaleString('es-CO')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* BLOQUE 2: OPERACIÓN */}
            <section
              aria-labelledby="kpi-operacion-heading"
              className="space-y-4"
            >
              <div className="flex items-center gap-2">
                <Bus className="w-5 h-5 text-[var(--role-primary)] dark:text-slate-200" aria-hidden="true" />
                <h2
                  id="kpi-operacion-heading"
                  className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white"
                >
                  {isEs ? '2. Operación y Despacho de Flota' : '2. Fleet Operations & Dispatch'}
                </h2>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isEs ? 'Flota Total' : 'Total Fleet'}
                  </p>
                  <p
                    data-testid="kpi-flota-total"
                    className="text-2xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white mt-1"
                  >
                    {metrics.flota_total}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isEs ? 'Flota Activa' : 'Active Fleet'}
                  </p>
                  <p
                    data-testid="kpi-flota-activa"
                    className="text-2xl font-display font-bold font-mono-tabular text-[var(--role-soft-text)] dark:text-slate-100 mt-1"
                  >
                    {metrics.flota_activa}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isEs ? 'Despachos en Ruta' : 'Dispatches En Route'}
                  </p>
                  <p
                    data-testid="kpi-despachos-ruta"
                    className="text-2xl font-display font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400 mt-1"
                  >
                    {metrics.despachos_en_ruta}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isEs ? 'Despachos Finalizados' : 'Completed Dispatches'}
                  </p>
                  <p
                    data-testid="kpi-despachos-finalizados"
                    className="text-2xl font-display font-bold font-mono-tabular text-slate-700 dark:text-slate-200 mt-1"
                  >
                    {metrics.despachos_finalizados}
                  </p>
                </div>

                <div className="col-span-2 lg:col-span-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isEs ? 'Ocupación Promedio' : 'Avg Occupancy'}
                  </p>
                  <p
                    data-testid="kpi-ocupacion-promedio"
                    className="text-2xl font-display font-bold font-mono-tabular text-[var(--role-soft-text)] dark:text-slate-100 mt-1"
                  >
                    {metrics.ocupacion_promedio_pct}%
                  </p>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 mt-2 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--role-primary)] dark:bg-slate-300 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, metrics.ocupacion_promedio_pct))}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Comparative Bar Chart: Ocupación Promedio por Empresa Operadora */}
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                        {isEs
                          ? 'Ocupación Promedio por Empresa Operadora'
                          : 'Average Occupancy by Operator Company'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isEs
                          ? 'Comparativo en vivo: Flota Sabana S.A. vs Expreso Cundinamarca (% sillas ocupadas)'
                          : 'Live comparison: Flota Sabana S.A. vs Expreso Cundinamarca (% seats occupied)'}
                      </p>
                    </div>
                    <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  </div>
                  <div className="h-56 w-full" data-testid="chart-company-occupancy">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={companyOccupancyData}
                        margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                        <XAxis
                          dataKey="company"
                          tick={{ fill: axisTickColor, fontSize: 12 }}
                          axisLine={{ stroke: gridStroke }}
                          tickLine={false}
                        />
                        <YAxis
                          domain={[0, 100]}
                          tick={{ fill: axisTickColor, fontSize: 12 }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={(v: number) => `${v}%`}
                        />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          formatter={(value: unknown) => [
                            `${Number(value) || 0}%`,
                            isEs ? 'Ocupación' : 'Occupancy',
                          ]}
                        />
                        <Bar dataKey="avgOccupancyPct" radius={[8, 8, 0, 0]} maxBarSize={64}>
                          {companyOccupancyData.map((entry, idx) => (
                            <Cell
                              key={entry.company}
                              fill={idx === 0 ? '#1D4ED8' : idx === 1 ? '#059669' : '#D97706'}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-3 grid sm:grid-cols-2 gap-2 text-xs">
                    {companyOccupancyData.slice(0, 2).map((item, idx) => (
                      <div
                        key={item.company}
                        className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2"
                      >
                        <span className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 truncate">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: idx === 0 ? '#1D4ED8' : '#059669' }}
                          />
                          {item.company}
                        </span>
                        <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white shrink-0">
                          {item.avgOccupancyPct}% ({item.occupiedSeats}/{item.totalSeats})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Headway Compliance (< 8 min) KPI Card & Progress Gauge + Fleet Summary */}
                <div className="lg:col-span-5 flex flex-col gap-4">
                  <div
                    data-testid="kpi-headway-compliance"
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-[#059669]" aria-hidden="true" />
                        {isEs ? 'Cumplimiento de Frecuencia' : 'Headway Compliance'} (&lt;{' '}
                        {headwayCompliance.targetMinutes} min)
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          headwayCompliance.compliancePct >= 75
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {headwayCompliance.compliancePct >= 75
                          ? isEs
                            ? 'EN META'
                            : 'ON TARGET'
                          : isEs
                            ? 'ATENCIÓN'
                            : 'ATTENTION'}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-3xl font-display font-extrabold font-mono-tabular text-slate-900 dark:text-white">
                        {headwayCompliance.compliancePct}%
                      </p>
                      <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {isEs ? 'Prom.' : 'Avg.'} {headwayCompliance.avgIntervalMinutes} min /{' '}
                        {isEs ? 'despacho' : 'dispatch'}
                      </p>
                    </div>

                    <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          headwayCompliance.compliancePct >= 75 ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                        }`}
                        style={{ width: `${headwayCompliance.compliancePct}%` }}
                      />
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <strong className="font-mono-tabular text-slate-800 dark:text-slate-200">
                        {headwayCompliance.compliantCount}{' '}
                        {isEs ? 'de' : 'of'} {headwayCompliance.totalEvaluated}
                      </strong>{' '}
                      {isEs
                        ? `despachos recientes salieron dentro del intervalo regulado (< ${headwayCompliance.targetMinutes} min).`
                        : `recent dispatches departed within target headway (< ${headwayCompliance.targetMinutes} min).`}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex-1">
                    <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white mb-3">
                      {isEs ? 'Resumen Operativo de Flota' : 'Fleet Operations Summary'}
                    </h3>
                    <div className="h-36 w-full" data-testid="chart-fleet-ops">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={fleetOpsData} margin={{ top: 4, right: 8, left: -12, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                          <XAxis
                            dataKey="name"
                            tick={{ fill: axisTickColor, fontSize: 10 }}
                            axisLine={{ stroke: gridStroke }}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fill: axisTickColor, fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip contentStyle={tooltipStyle} />
                          <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                            {fleetOpsData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* BLOQUE 3: CALIDAD Y VÍAS */}
            <section
              aria-labelledby="kpi-calidad-heading"
              className="space-y-4"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-500" aria-hidden="true" />
                <h2
                  id="kpi-calidad-heading"
                  className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white"
                >
                  {isEs ? '3. Calidad del Servicio y Estado de Vías' : '3. Service Quality & Road Status'}
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isEs ? 'Alertas Viales Activas' : 'Active Road Alerts'}
                  </p>
                  <p
                    data-testid="kpi-alertas-activas"
                    className="text-3xl font-display font-bold font-mono-tabular text-amber-600 dark:text-amber-400 mt-2"
                  >
                    {metrics.alertas_viales_activas}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isEs ? 'Reportes comunitarios vigentes en el corredor' : 'Active community reports on corridor'}
                  </p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isEs ? 'Calificación Promedio' : 'Average Rating'}
                  </p>
                  <div className="flex items-baseline gap-2 mt-2">
                    <p
                      data-testid="kpi-calificacion-promedio"
                      className="text-3xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white"
                    >
                      {metrics.calificacion_promedio_estrellas.toFixed(1)}
                    </p>
                    <span className="text-sm font-semibold text-slate-400">/ 5.0</span>
                  </div>
                  <div className="flex items-center gap-1 mt-2" aria-label={`${metrics.calificacion_promedio_estrellas.toFixed(1)} de 5 estrellas`}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`w-4 h-4 ${
                          star <= Math.round(metrics.calificacion_promedio_estrellas)
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-300 dark:text-slate-700'
                        }`}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isEs ? 'Total de Calificaciones' : 'Total Ratings'}
                  </p>
                  <p
                    data-testid="kpi-total-calificaciones"
                    className="text-3xl font-display font-bold font-mono-tabular text-slate-900 dark:text-white mt-2"
                  >
                    {metrics.total_calificaciones.toLocaleString('es-CO')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isEs ? 'Evaluaciones acumuladas por pasajeros' : 'Cumulative passenger evaluations'}
                  </p>
                </div>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
