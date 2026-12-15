import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Car,
  Check,
  CheckCircle2,
  CloudRain,
  Construction,
  Crosshair,
  MapPin,
  OctagonAlert,
  Radio,
  Send,
  Star,
  ThumbsUp,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import {
  confirmRoadAlert,
  createRoadAlert,
  getRouteAlerts,
  resolveRoadAlert,
} from '../services/api';
import type { AlertType, MasterRoute, RoadAlert } from '../types/viacol';
import { normalizeFastApiAlertType } from '../utils/apiPayloadBuilders';
import { canResolveRoadAlert } from '../utils/fastapiAdapters';
import { speakRoadAlertSpanish } from '../utils/settingsHelpers';

interface RoadAlertsScreenProps {
  activeRoute: MasterRoute;
  onRequireLogin: () => void;
}

export function RoadAlertsScreen({
  activeRoute,
  onRequireLogin,
}: RoadAlertsScreenProps) {
  const { user, isGuest } = useAuth();
  const { formatSpeed, settings } = useSettings();
  const { tr } = useLanguage();

  const ALERT_CATEGORIES: Array<{
    type: AlertType;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { type: 'accidente', label: tr('Accidente', 'Accident'), shortLabel: tr('Accidente', 'Accident'), icon: AlertTriangle },
    { type: 'obra', label: tr('Obra Vial', 'Roadwork'), shortLabel: tr('Obra', 'Work'), icon: Construction },
    { type: 'bloqueo', label: tr('Bloqueo', 'Roadblock'), shortLabel: tr('Bloqueo', 'Block'), icon: OctagonAlert },
    { type: 'desvio', label: tr('Desvío', 'Detour'), shortLabel: tr('Desvío', 'Detour'), icon: MapPin },
    { type: 'mecanica', label: tr('Falla Mecánica', 'Mechanical Issue'), shortLabel: tr('Falla Mec.', 'Mech.'), icon: Wrench },
    { type: 'trafico_pesado', label: tr('Tráfico Pesado', 'Heavy Traffic'), shortLabel: tr('Tráfico', 'Traffic'), icon: CloudRain },
  ];

  const [alerts, setAlerts] = useState<RoadAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<'all' | AlertType>('all');
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);

  // Community Report Form state — empty initial values, examples in placeholders
  const [reportType, setReportType] = useState<AlertType>('accidente');
  const [locationLabel, setLocationLabel] = useState('');
  const [description, setDescription] = useState('');
  const [ratingStars, setRatingStars] = useState<number>(4);
  const [coords, setCoords] = useState({ lat: 4.7062, lng: -74.2291 });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const allowResolve = canResolveRoadAlert(user?.role);
  const isDriverRole = user?.role === 'conductor';
  const [driverQuickBusy, setDriverQuickBusy] = useState<AlertType | null>(null);

  const DRIVER_ONE_TAP_ALERTS: Array<{
    type: AlertType;
    label: string;
    subtitle: string;
    defaultDesc: string;
    defaultLocation: string;
    icon: React.ComponentType<{ className?: string }>;
    colorClasses: string;
  }> = [
    {
      type: 'trafico_pesado',
      label: tr('Trancón', 'Traffic Jam'),
      subtitle: tr('Congestión severa en calzada', 'Severe corridor congestion'),
      defaultDesc: tr(
        'Trancón reportado en corredor Calle 13',
        'Heavy traffic jam reported on Calle 13 corridor'
      ),
      defaultLocation: tr('Corredor Calle 13 · GPS Cabina', 'Calle 13 Corridor · Cabin GPS'),
      icon: CloudRain,
      colorClasses:
        'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-100',
    },
    {
      type: 'accidente',
      label: tr('Accidente', 'Accident'),
      subtitle: tr('Choque o cierre de carril', 'Collision or lane closure'),
      defaultDesc: tr(
        'Accidente reportado en corredor Calle 13',
        'Road accident reported on Calle 13 corridor'
      ),
      defaultLocation: tr('Tramo Troncal Occidente · GPS Cabina', 'Western Trunk · Cabin GPS'),
      icon: AlertTriangle,
      colorClasses:
        'bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/70 border-red-400 dark:border-red-700 text-red-950 dark:text-red-100',
    },
    {
      type: 'obra',
      label: tr('Obra en vía', 'Roadwork'),
      subtitle: tr('Paso restringido o maquinaria', 'Restricted lane or machinery'),
      defaultDesc: tr(
        'Obra en vía reportada en corredor Calle 13',
        'Roadwork reported on Calle 13 corridor'
      ),
      defaultLocation: tr('Calzada Calle 13 · GPS Cabina', 'Calle 13 Roadway · Cabin GPS'),
      icon: Construction,
      colorClasses:
        'bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-950/70 border-orange-400 dark:border-orange-700 text-orange-950 dark:text-orange-100',
    },
    {
      type: 'mecanica',
      label: tr('Falla mecánica', 'Mechanical'),
      subtitle: tr('Unidad detenida o asistencia', 'Stopped bus or roadside aid'),
      defaultDesc: tr(
        'Falla mecánica reportada en corredor Calle 13',
        'Mechanical issue reported on Calle 13 corridor'
      ),
      defaultLocation: tr('Berma Corredor C13 · GPS Cabina', 'C13 Corridor Shoulder · Cabin GPS'),
      icon: Wrench,
      colorClasses:
        'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-400 dark:border-slate-600 text-slate-900 dark:text-slate-100',
    },
  ];

  const handleDriverOneTapAlert = async (
    preset: (typeof DRIVER_ONE_TAP_ALERTS)[number]
  ) => {
    setFormError(null);
    setSuccessMsg(null);
    const normalizedType = normalizeFastApiAlertType(preset.type);
    setDriverQuickBusy(normalizedType);
    try {
      let lat = coords.lat;
      let lng = coords.lng;
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              lat = Number(pos.coords.latitude.toFixed(4));
              lng = Number(pos.coords.longitude.toFixed(4));
              setCoords({ lat, lng });
              resolve();
            },
            () => resolve(),
            { timeout: 1500 }
          );
        });
      }

      const created = await createRoadAlert(
        {
          route_id: activeRoute.id,
          type: normalizedType,
          alert_type: normalizedType,
          description: preset.defaultDesc,
          location_label: `${preset.defaultLocation} (${lat}, ${lng})`,
          lat,
          lng,
          rating_stars: 5,
        },
        user?.username || 'conductor_viacol'
      );
      setAlerts((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
      setFilterType('all');
      if (settings.voiceAlertsEnabled) {
        speakRoadAlertSpanish(
          tr(
            `Alerta en vía: ${preset.label} reportado en ${preset.defaultLocation}.`,
            `Road alert: ${preset.label} reported at ${preset.defaultLocation}.`
          ),
          true
        );
      }
      setSuccessMsg(
        tr(
          `✓ Alerta de ${preset.label} publicada en el corredor`,
          `✓ ${preset.label} alert published on the corridor`
        )
      );
      setTimeout(() => setSuccessMsg(null), 5000);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tr('No se pudo enviar la alerta rápida.', 'Could not send quick alert.')
      );
    } finally {
      setDriverQuickBusy(null);
    }
  };

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    getRouteAlerts(activeRoute.id)
      .then((data) => {
        if (mounted) setAlerts(data.filter((a) => !a.resolved));
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [activeRoute.id]);

  const filteredAlerts =
    filterType === 'all' ? alerts : alerts.filter((a) => a.type === filterType);

  const [gpsStatus, setGpsStatus] = useState<'idle' | 'updating' | 'updated'>('idle');

  const handleCaptureGps = () => {
    setGpsStatus('updating');
    const markUpdated = (lat: number, lng: number) => {
      setCoords({ lat, lng });
      setGpsStatus('updated');
      window.setTimeout(() => {
        setGpsStatus('idle');
      }, 2500);
    };

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          markUpdated(
            Number(pos.coords.latitude.toFixed(4)),
            Number(pos.coords.longitude.toFixed(4))
          );
        },
        () => {
          markUpdated(4.7059, -74.2302);
        },
        { timeout: 3000 }
      );
    } else {
      markUpdated(4.7059, -74.2302);
    }
  };

  const handleConfirmAlert = async (alertId: string) => {
    setBusyAlertId(alertId);
    try {
      const updated = await confirmRoadAlert(alertId);
      setAlerts((prev) =>
        prev.map((item) => (item.id === alertId ? updated : item))
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tr('No se pudo confirmar la alerta.', 'Could not confirm alert.')
      );
    } finally {
      setBusyAlertId(null);
    }
  };

  const handleResolveAlert = async (alertId: string) => {
    setBusyAlertId(alertId);
    setFormError(null);
    try {
      await resolveRoadAlert(alertId);
      setAlerts((prev) => prev.filter((item) => item.id !== alertId));
      setSuccessMsg(
        tr(
          'Alerta marcada como resuelta y retirada del corredor activo.',
          'Alert marked as resolved and removed from the active corridor.'
        )
      );
      setTimeout(() => setSuccessMsg(null), 3500);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tr('No se pudo resolver la alerta.', 'Could not resolve alert.')
      );
    } finally {
      setBusyAlertId(null);
    }
  };

  const handlePublishAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessMsg(null);

    if (isGuest) {
      onRequireLogin();
      return;
    }
    if (!locationLabel.trim()) {
      setFormError(
        tr(
          'Indica el sector o punto de referencia donde ocurre el incidente.',
          'Enter the location or landmark where the incident occurred.'
        )
      );
      return;
    }
    if (!description.trim() || description.trim().length < 6) {
      setFormError(
        tr(
          'Describe brevemente lo que ocurre en la vía (mínimo 6 caracteres).',
          'Briefly describe what is happening on the road (min 6 characters).'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const normalizedType = normalizeFastApiAlertType(reportType);
      const selectedCat = ALERT_CATEGORIES.find((c) => c.type === normalizedType);
      const created = await createRoadAlert(
        {
          route_id: activeRoute.id,
          type: normalizedType,
          alert_type: normalizedType,
          description: description.trim(),
          location_label: locationLabel.trim(),
          lat: coords.lat,
          lng: coords.lng,
          rating_stars: ratingStars,
        },
        user?.username || 'usuario_viacol'
      );
      setAlerts((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
      setLocationLabel('');
      setDescription('');
      setFilterType('all');
      const tipoLabel = selectedCat?.label || normalizedType;
      setSuccessMsg(
        tr(
          `✓ Alerta de ${tipoLabel} publicada en el corredor`,
          `✓ ${tipoLabel} alert published on the corridor`
        )
      );
      setTimeout(() => setSuccessMsg(null), 5000);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tr('No se pudo publicar el reporte.', 'Could not publish the report.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Corridor Status Header Banner */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-5">
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#DC2626] dark:text-red-400 uppercase tracking-wider">
              <span>{tr('Corredor C13 Troncal', 'C13 Trunk Corridor')}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[var(--role-soft-text)] dark:text-slate-200">
                {formatSpeed(activeRoute.corridor_avg_speed_kmh)} {tr('prom.', 'avg.')}
              </span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {tr('Estado General Corredor FACA – BOG C13', 'FACA – BOG C13 Corridor Status')}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              {activeRoute.status_summary}{' '}
              <strong className="font-mono-tabular text-[#DC2626] dark:text-red-400">
                +{activeRoute.delay_summary_min} min
              </strong>{' '}
              · {alerts.length} {tr('reportes activos en', 'active reports across')}{' '}
              {activeRoute.distance_km} km
            </p>
          </div>

          <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-[var(--role-primary)] text-white shrink-0 border border-white/15">
            <Radio className="w-5 h-5 text-emerald-300 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-bold text-white/80 uppercase tracking-wide">
                {tr('Monitoreo Vial en Vivo', 'Live Road Monitoring')}
              </p>
              <p className="text-sm font-display font-bold">
                <span className="font-mono-tabular">{alerts.length}</span>{' '}
                {tr('incidencias activas', 'active incidents')}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content: 2-Column Split on Desktop (Feed Left + Quick Report Composer Right) */}
      <div className="max-w-6xl w-full mx-auto px-4 lg:px-8 py-6 pb-28 grid lg:grid-cols-12 gap-6 items-start">
        {/* Left: Filter Bar & Alerts Feed */}
        <section
          className="lg:col-span-7 space-y-4"
          aria-label={tr('Alertas viales activas', 'Active road alerts')}
        >
          {/* Category Filters */}
          <div className="flex items-center lg:flex-wrap gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              data-testid="alert-filter-all"
              onClick={() => setFilterType('all')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors min-h-[38px] ${
                filterType === 'all'
                  ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {tr('Todas', 'All')} ({alerts.length})
            </button>
            {ALERT_CATEGORIES.map((cat) => {
              const count = alerts.filter((a) => a.type === cat.type).length;
              const isSelected = filterType === cat.type;
              return (
                <button
                  key={cat.type}
                  type="button"
                  data-testid={`alert-filter-${cat.type}`}
                  onClick={() => setFilterType(cat.type)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors min-h-[38px] ${
                    isSelected
                      ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          {/* Alerts List */}
          {loading ? (
            <div className="space-y-3">
              <div className="h-36 rounded-2xl bg-slate-200/60 dark:bg-slate-800 animate-pulse" />
              <div className="h-36 rounded-2xl bg-slate-200/60 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : filteredAlerts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center">
              <p className="text-sm font-bold text-slate-800 dark:text-white">
                {tr(
                  'No hay alertas activas en esta categoría.',
                  'No active alerts in this category.'
                )}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {tr(
                  'Si observas algún incidente en la Calle 13, repórtalo desde el panel lateral.',
                  'If you spot an incident along Calle 13, report it from the side panel.'
                )}
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredAlerts.map((alert) => {
                const isHigh = alert.severity === 'alta';
                const isBusy = busyAlertId === alert.id;
                return (
                  <article
                    key={alert.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isHigh
                              ? 'bg-red-50 dark:bg-red-950/60 text-[#DC2626] dark:text-red-400'
                              : 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {alert.type === 'accidente' ? (
                            <Car className="w-5 h-5" aria-hidden="true" />
                          ) : alert.type === 'obra' ? (
                            <Construction className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                          )}
                        </div>
                        <div>
                          <p
                            className={`text-[11px] font-bold uppercase tracking-wide ${
                              isHigh
                                ? 'text-[#DC2626] dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {alert.severity_label} · {tr(`Hace ${alert.minutes_ago} min`, `${alert.minutes_ago} min ago`)} ·{' '}
                            <span className="lowercase font-mono-tabular">
                              @{alert.author_username}
                            </span>
                          </p>
                          <h2 className="font-display font-extrabold text-base text-slate-900 dark:text-white mt-0.5">
                            {alert.title}
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            {alert.location_label}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg shrink-0 ${
                          isHigh
                            ? 'bg-red-50 dark:bg-red-950/60 text-[#B91C1C] dark:text-red-300'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {alert.badge_label}
                      </span>
                    </div>

                    <div
                      className={`px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold ${
                        isHigh
                          ? 'bg-red-50/70 dark:bg-red-950/40 text-red-950 dark:text-red-200'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>{alert.impact_summary}</span>
                      <span className="font-mono-tabular font-extrabold text-[#DC2626] dark:text-red-400 shrink-0">
                        +{alert.delay_minutes}m
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                        <div className="flex items-center text-amber-400" aria-hidden="true">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={`w-3.5 h-3.5 ${
                                n <= Math.round(Number(alert.rating_stars ?? 4.5))
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="font-mono-tabular font-bold text-slate-800 dark:text-white">
                          {Number(alert.rating_stars ?? 4.5).toFixed(1)}
                        </span>
                        <span className="text-slate-400">
                          ({alert.votes_count ?? alert.confirmations ?? 1} {tr('votos', 'votes')})
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmAlert(alert.id)}
                          aria-pressed={alert.user_confirmed}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors min-h-[38px] disabled:opacity-60 ${
                            alert.user_confirmed
                              ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800 text-[var(--role-soft-text)] dark:text-slate-100 border border-[var(--role-border)] dark:border-slate-600'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {alert.user_confirmed
                              ? tr('Confirmado', 'Confirmed')
                              : tr('¿Sigue ahí?', 'Still there?')}{' '}
                            ({alert.confirmations})
                          </span>
                        </button>

                        {allowResolve && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResolveAlert(alert.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors min-h-[38px] disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{tr('Marcar como Resuelta', 'Mark Resolved')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: 4 Large 1-Tap Buttons for Conductor OR Community Report Composer */}
        <section
          className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 lg:sticky lg:top-6"
          aria-label={
            isDriverRole
              ? tr('Alerta vial 1 toque para conductor', '1-tap road alert for driver')
              : tr('Reporte rápido comunitario', 'Quick community report')
          }
        >
          {isDriverRole ? (
            <div className="space-y-4" data-testid="driver-one-tap-alerts">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#B45309] dark:text-amber-400">
                  {tr('Modo Cabina Segura · Sin Distracciones', 'Safe Cabin Mode · Distraction-Free')}
                </p>
                <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {tr('Reporte Inmediato (1 Toque)', 'Instant Report (1 Tap)')}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Toca una tarjeta para enviar el incidente al corredor automáticamente con tu GPS actual.',
                    'Tap a card to broadcast the incident to the corridor automatically with your current GPS.'
                  )}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {DRIVER_ONE_TAP_ALERTS.map((preset) => {
                  const Icon = preset.icon;
                  const isSending = driverQuickBusy === preset.type;
                  return (
                    <button
                      key={preset.type}
                      type="button"
                      data-testid={`driver-alert-btn-${preset.type}`}
                      disabled={driverQuickBusy !== null}
                      onClick={() => void handleDriverOneTapAlert(preset)}
                      className={`p-4 rounded-2xl border-2 text-left flex flex-col justify-between gap-3 min-h-[124px] transition-all active:scale-[0.98] disabled:opacity-60 ${preset.colorClasses}`}
                    >
                      <div className="w-11 h-11 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-black/10 dark:border-white/10 flex items-center justify-center shrink-0">
                        <Icon className="w-6 h-6" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="font-display font-extrabold text-base leading-tight">
                          {isSending ? tr('Enviando...', 'Sending...') : preset.label}
                        </p>
                        <p className="text-[11px] opacity-80 mt-0.5 leading-snug">
                          {preset.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-amber-950 dark:text-amber-100">
                    {tr('GPS Automático de Cabina', 'Automatic Cabin GPS')}
                  </p>
                  <p className="font-mono-tabular text-[11px] text-amber-800 dark:text-amber-300">
                    Lat: {coords.lat}, Lng: {coords.lng}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="alerts-gps-update-btn"
                  onClick={handleCaptureGps}
                  disabled={gpsStatus === 'updating'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-950 dark:text-amber-100 text-xs font-bold min-h-[36px] shrink-0"
                >
                  {gpsStatus === 'updated' ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                  )}
                  <span>
                    {gpsStatus === 'updated'
                      ? tr('Actualizado', 'Updated')
                      : tr('Actualizar', 'Refresh')}
                  </span>
                </button>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              {successMsg && (
                <div
                  role="status"
                  data-testid="driver-alert-success"
                  className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-start gap-2"
                >
                  {!successMsg.startsWith('✓') && (
                    <Check className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" aria-hidden="true" />
                  )}
                  <span>{successMsg}</span>
                </div>
              )}
            </div>
          ) : (
            <>
              <div>
                <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  {tr('Reporte Rápido Comunitario', 'Quick Community Report')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Avisa a conductores y pasajeros de la flota C13 sobre novedades en el corredor.',
                    'Alert C13 fleet drivers and passengers about corridor road conditions.'
                  )}
                </p>
              </div>

              <form onSubmit={handlePublishAlert} className="space-y-4" noValidate>
                <div>
                  <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                    {tr('Tipo de evento vial', 'Road incident type')}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {ALERT_CATEGORIES.map((cat) => {
                      const Icon = cat.icon;
                      const isSelected = reportType === cat.type;
                      return (
                        <button
                          key={cat.type}
                          type="button"
                          data-testid={`report-type-${cat.type}`}
                          onClick={() => setReportType(cat.type)}
                          aria-pressed={isSelected}
                          className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1.5 transition-colors min-h-[58px] ${
                            isSelected
                              ? 'bg-[var(--role-primary)] border-[var(--role-primary)] text-white dark:border-slate-500'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Icon className="w-4 h-4" aria-hidden="true" />
                          <span className="truncate max-w-full">{cat.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="alert-location"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Sector / Punto de Referencia', 'Sector / Landmark')}
                  </label>
                  <input
                    id="alert-location"
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    placeholder={tr('Glorieta Mosquera - Calle 13', 'Mosquera Roundabout - Calle 13')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="alert-desc"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Describe lo que ocurre en la vía', 'Describe what is happening on the road')}
                  </label>
                  <textarea
                    id="alert-desc"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={tr(
                      'Ej: Reducción a un carril por maquinaria en sentido Bogotá...',
                      'e.g. Lane closure due to roadwork heading toward Bogotá...'
                    )}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)] resize-none"
                    required
                  />
                </div>

                {/* GPS Coordinates + Star Rating */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-800 dark:text-white">
                        {tr('GPS Automático', 'Automatic GPS')}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                        Lat: {coords.lat}, Lng: {coords.lng}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="alerts-gps-update-btn"
                      onClick={handleCaptureGps}
                      disabled={gpsStatus === 'updating'}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors min-h-[34px] shrink-0 ${
                        gpsStatus === 'updated'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-slate-900 border-[var(--role-border)] dark:border-slate-700 text-[var(--role-soft-text)] dark:text-slate-200 hover:bg-[var(--role-soft-bg)] dark:hover:bg-slate-800'
                      }`}
                    >
                      {gpsStatus === 'updated' ? (
                        <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {gpsStatus === 'updated'
                          ? tr('Actualizado', 'Updated')
                          : gpsStatus === 'updating'
                            ? tr('Ubicando...', 'Locating...')
                            : tr('Actualizar', 'Refresh')}
                      </span>
                    </button>
                  </div>

                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {tr('Calificación del viaje (1–5 ★)', 'Trip rating (1–5 ★)')}
                    </span>
                    <div
                      className="flex items-center gap-1"
                      role="group"
                      aria-label={tr('Calificación de 1 a 5 estrellas', '1 to 5 star rating')}
                    >
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRatingStars(star)}
                          aria-label={`${star} ${tr('estrellas', 'stars')}`}
                          aria-pressed={ratingStars >= star}
                          className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-amber-50 dark:hover:bg-slate-700"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              star <= ratingStars
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                )}

                {successMsg && (
                  <div
                    role="status"
                    data-testid="alert-publish-success"
                    className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-2"
                  >
                    {!successMsg.startsWith('✓') && (
                      <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <span>{successMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  data-testid="publish-alert-submit-btn"
                  disabled={submitting}
                  className="w-full py-3.5 px-5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-[48px] border border-white/15"
                >
                  <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {submitting
                      ? tr('Publicando...', 'Publishing...')
                      : isGuest
                        ? tr('Iniciar Sesión para Reportar', 'Sign In to Report')
                        : tr('Publicar Reporte', 'Publish Report')}
                  </span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
