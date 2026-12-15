import React from 'react';
import { AlertTriangle, Clock, Gauge, Route as RouteIcon, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import type { OperationalTelemetryAlert } from '../utils/telematicsLogic';

interface OperationalTelemetryAlertsBannerProps {
  alerts: OperationalTelemetryAlert[];
  compact?: boolean;
}

export function OperationalTelemetryAlertsBanner({
  alerts,
  compact = false,
}: OperationalTelemetryAlertsBannerProps) {
  const { tr } = useLanguage();

  if (!alerts || alerts.length === 0) {
    return (
      <section
        data-testid="ops-telemetry-alerts-ok"
        aria-label={tr('Control telemático operacional', 'Operational telemetry control')}
        className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 px-4 py-3 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-emerald-950 dark:text-emerald-200">
              {tr('Control Telemático y Geocercas en Norma', 'Telemetry & Corridor Geofences Normal')}
            </p>
            <p className="text-[11px] text-emerald-800 dark:text-emerald-300/90 truncate">
              {tr(
                'Sin tiempos muertos (> 5 min fuera de paradero), desvíos sin alternancia ni excesos de velocidad (> 80 km/h).',
                'No dead dwell (> 5 min outside stops), unauthorized corridor deviations, or overspeed (> 80 km/h).'
              )}
            </p>
          </div>
        </div>
        <span className="text-[10px] font-mono-tabular font-bold px-2 py-0.5 rounded-md bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 shrink-0">
          {tr('0 ALERTAS', '0 ALERTS')}
        </span>
      </section>
    );
  }

  return (
    <section
      data-testid="ops-telemetry-alerts-banner"
      aria-label={tr('Alertas automáticas de control operacional', 'Automatic operational control alerts')}
      className="rounded-2xl border-2 border-red-300 dark:border-red-800/80 bg-red-50/90 dark:bg-red-950/35 p-4 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0" aria-hidden="true" />
          <h3 className="font-display text-sm font-extrabold text-red-950 dark:text-red-100">
            {tr('Alertas Operativas en Mapa', 'Live Map Operational Alerts')} ({alerts.length}{' '}
            {alerts.length === 1
              ? tr('alerta activa', 'active alert')
              : tr('alertas activas', 'active alerts')}
            )
          </h3>
        </div>
        <span className="text-[10px] font-mono-tabular font-extrabold uppercase px-2 py-0.5 rounded-md bg-[#DC2626] text-white">
          {tr('MONITOREO EN VIVO', 'LIVE MONITORING')}
        </span>
      </div>

      <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2'}`}>
        {alerts.map((alert) => {
          const isHigh = alert.severity === 'alta';
          const isDeviation = alert.kind === 'unauthorized_deviation';
          const isOverspeed = alert.kind === 'overspeed';
          const isDwellOver5 = alert.kind === 'dwell_over_5min';

          const metricLabel = isDeviation
            ? `${alert.deviationMeters ?? 250} m`
            : isDwellOver5
              ? `${Math.max(5, Math.round((alert.dwellSeconds ?? 300) / 60))} min`
              : `${alert.speedKmh} km/h`;

          return (
            <div
              key={alert.id}
              data-testid={`ops-alert-item-${alert.kind}`}
              className={`rounded-xl border px-3.5 py-2.5 flex items-start gap-3 ${
                isHigh
                  ? 'bg-white dark:bg-slate-900 border-red-300 dark:border-red-800/80'
                  : 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800/80'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                  isHigh
                    ? 'bg-red-100 dark:bg-red-950 text-[#DC2626]'
                    : 'bg-amber-100 dark:bg-amber-950 text-[#D97706]'
                }`}
              >
                {isOverspeed ? (
                  <Gauge className="w-4 h-4" aria-hidden="true" />
                ) : isDeviation ? (
                  <RouteIcon className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Clock className="w-4 h-4" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {alert.title}
                  </p>
                  <span
                    className={`font-mono-tabular text-[10px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                      isHigh
                        ? 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200'
                        : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                    }`}
                  >
                    {metricLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                  {alert.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
