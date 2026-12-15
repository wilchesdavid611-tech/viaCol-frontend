import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  Bus,
  CalendarClock,
  Check,
  Copy,
  Download,
  ExternalLink,
  Luggage,
  Navigation,
  Plus,
  Printer,
  RefreshCw,
  Share2,
  Ticket as TicketIcon,
  Wrench,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { TicketPurchaseWizardModal } from '../components/TicketPurchaseWizardModal';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import type { DigitalTicket, LiveBus, MasterRoute } from '../types/viacol';
import { findEligibleNextTurnDispatches } from '../utils/operationsAdvancedLogic';
import {
  formatProximityDistanceLabel,
  playOperationalChime,
} from '../utils/settingsHelpers';
import { buildWhatsAppTripShareText, evaluateDropoffAlarm } from '../utils/telematicsLogic';
import { formatCOP } from '../utils/transitLogic';
import { formatTicketSeatsSummary, getTicketSeatsList } from '../utils/viacolStoreLogic';

interface DigitalTicketScreenProps {
  highlightedTicketId?: string | null;
  purchaseBannerMessage?: string | null;
  onDismissPurchaseBanner?: () => void;
  activeRoute?: MasterRoute;
  liveBuses?: LiveBus[];
  onTrackBusLive: (dispatchId: string) => void;
  onGoToMap: () => void;
  onTicketCancelled?: () => void;
  onTicketPurchased?: (ticket: DigitalTicket) => void;
}

export function DigitalTicketScreen({
  highlightedTicketId,
  purchaseBannerMessage,
  onDismissPurchaseBanner,
  activeRoute,
  liveBuses = [],
  onTrackBusLive,
  onGoToMap,
  onTicketCancelled,
  onTicketPurchased,
}: DigitalTicketScreenProps) {
  const {
    despachosActivos,
    tiquetesEmitidos,
    cancelIssuedTicket,
    rescheduleIssuedTicket,
    syncWithBackend,
    syncing,
  } = useViaColStore();
  const [activeTab, setActiveTab] = useState<'activo' | 'historial'>('activo');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(
    highlightedTicketId || null
  );
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [activeSuccessBanner, setActiveSuccessBanner] = useState<string | null>(
    purchaseBannerMessage || null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmCancelCode, setConfirmCancelCode] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [sharePanelOpen, setSharePanelOpen] = useState(false);
  const [reschedulePanelOpen, setReschedulePanelOpen] = useState(false);
  const [selectedRescheduleDispatchId, setSelectedRescheduleDispatchId] = useState<string>('');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  const tickets = tiquetesEmitidos;
  const loading = false;

  const { settings } = useSettings();
  const { tr } = useLanguage();
  const proximityMeters = settings.proximityAlarmMeters || 500;
  const proximityLabel = formatProximityDistanceLabel(proximityMeters);

  // Smart Drop-Off Alarm (configurable GPS proximity alert from Settings)
  const [dropoffAlarmEnabled, setDropoffAlarmEnabled] = useState(
    () => settings.proximityAlarmEnabled
  );
  const [dropoffDistanceLabel, setDropoffDistanceLabel] = useState<string | null>(null);
  const [dropoffAlarmTriggered, setDropoffAlarmTriggered] = useState(false);
  const dropoffWatchRef = useRef<number | null>(null);

  const openPurchaseFlow = () => {
    if (activeRoute) {
      setWizardOpen(true);
    } else {
      onGoToMap();
    }
  };

  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  const loadTickets = useCallback(async () => {
    setErrorMsg(null);
    await syncWithBackend(activeRoute?.id);
  }, [syncWithBackend, activeRoute?.id]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (highlightedTicketId && tickets.some((t) => t.id === highlightedTicketId)) {
      setSelectedTicketId(highlightedTicketId);
      setActiveTab('activo');
      return;
    }
    if (!selectedTicketId && tickets.length > 0) {
      const firstActive = tickets.find((t) => t.status === 'activo') || tickets[0];
      setSelectedTicketId(firstActive?.id ?? null);
    }
  }, [highlightedTicketId, tickets, selectedTicketId]);

  useEffect(() => {
    if (!purchaseBannerMessage) return;
    setActiveSuccessBanner(purchaseBannerMessage);
    const timer = setTimeout(() => {
      setActiveSuccessBanner(null);
      onDismissPurchaseBanner?.();
    }, 6000);
    return () => clearTimeout(timer);
  }, [purchaseBannerMessage, onDismissPurchaseBanner]);

  const activeTickets = tickets.filter((t) => t.status === 'activo');
  const historyTickets = tickets.filter((t) => t.status !== 'activo');
  const displayedList = activeTab === 'activo' ? activeTickets : historyTickets;
  const currentTicket =
    displayedList.find((t) => t.id === selectedTicketId) || displayedList[0] || null;

  const playDropoffChime = useCallback(() => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([250, 120, 250, 120, 300]);
      }
      if (settings.soundAlerts) {
        playOperationalChime();
      }
    } catch {
      // Ignore audio/vibration restrictions
    }
  }, [settings.soundAlerts]);

  // Resolve destination stop coordinates for 500m GPS drop-off alarm
  const resolveDestinationCoords = useCallback(
    (ticket: DigitalTicket | null) => {
      const stops = activeRoute?.stops || [];
      if (!ticket || stops.length === 0) {
        return { lat: 4.6662, lng: -74.1462 }; // Portal Calle 13 fallback
      }
      const normalized = ticket.destination.toLowerCase();
      const matched = stops.find(
        (s) =>
          normalized.includes(s.name.toLowerCase()) ||
          s.name.toLowerCase().includes(normalized) ||
          normalized.includes(s.municipality.toLowerCase())
      );
      return matched
        ? { lat: matched.lat, lng: matched.lng }
        : { lat: stops[stops.length - 1].lat, lng: stops[stops.length - 1].lng };
    },
    [activeRoute]
  );

  const liveBusesRef = useRef(liveBuses);
  liveBusesRef.current = liveBuses;

  useEffect(() => {
    if (!dropoffAlarmEnabled || !currentTicket || currentTicket.status !== 'activo') {
      if (dropoffWatchRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(dropoffWatchRef.current);
        dropoffWatchRef.current = null;
      }
      setDropoffDistanceLabel(null);
      setDropoffAlarmTriggered(false);
      return;
    }

    const destCoords = resolveDestinationCoords(currentTicket);
    let alreadyFired = false;

    const evaluatePoint = (lat: number, lng: number) => {
      const status = evaluateDropoffAlarm({ lat, lng }, destCoords, proximityMeters);
      setDropoffDistanceLabel(status.formattedDistance);
      if (status.shouldTrigger && !alreadyFired) {
        alreadyFired = true;
        setDropoffAlarmTriggered(true);
        playDropoffChime();
      }
    };

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      dropoffWatchRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          evaluatePoint(pos.coords.latitude, pos.coords.longitude);
        },
        () => {
          // Graceful corridor check using assigned live bus position if passenger GPS is blocked
          const bus = liveBusesRef.current.find((b) => b.dispatch_id === currentTicket.dispatch_id);
          if (bus) {
            evaluatePoint(bus.lat, bus.lng);
          } else {
            setDropoffDistanceLabel('Monitoreando GPS...');
          }
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 5000 }
      );
    }

    return () => {
      if (dropoffWatchRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(dropoffWatchRef.current);
        dropoffWatchRef.current = null;
      }
    };
  }, [dropoffAlarmEnabled, currentTicket, proximityMeters, resolveDestinationCoords, playDropoffChime]);

  const buildLiveTrackingUrl = (ticket: DigitalTicket) => {
    const baseOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://viacol.co';
    return `${baseOrigin}/?track=${encodeURIComponent(ticket.dispatch_id)}&ticket=${encodeURIComponent(ticket.ticket_code)}`;
  };

  const handleToggleSharePanel = () => {
    setSharePanelOpen((prev) => !prev);
  };

  const handleCopyShareSummary = async (ticket: DigitalTicket) => {
    const shareText = buildWhatsAppTripShareText(ticket, buildLiveTrackingUrl(ticket));
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
      }
      setFeedbackMsg(
        tr(
          'Resumen de viaje en vivo y enlace copiados al portapapeles.',
          'Live trip summary and tracking link copied to clipboard.'
        )
      );
      setTimeout(() => setFeedbackMsg(null), 3400);
    } catch {
      setFeedbackMsg(
        tr(
          'Resumen listo para compartir con tus contactos o por WhatsApp.',
          'Summary ready to share with your contacts or on WhatsApp.'
        )
      );
      setTimeout(() => setFeedbackMsg(null), 3200);
    }
  };

  const handleOpenReschedulePanel = (ticket: DigitalTicket) => {
    setRescheduleError(null);
    const { sameFleet, fallbackCorridor } = findEligibleNextTurnDispatches(
      ticket,
      despachosActivos
    );
    const options = sameFleet.length > 0 ? sameFleet : fallbackCorridor;
    setSelectedRescheduleDispatchId(options[0]?.dispatch_id || '');
    setReschedulePanelOpen((prev) => !prev);
  };

  const handleConfirmReschedule = (ticket: DigitalTicket) => {
    setRescheduleError(null);
    if (!selectedRescheduleDispatchId) {
      setRescheduleError(
        tr(
          'Selecciona un turno disponible para reprogramar tu tiquete.',
          'Select an available turn to reschedule your ticket.'
        )
      );
      return;
    }
    const result = rescheduleIssuedTicket(ticket.ticket_code, selectedRescheduleDispatchId);
    if (!result.ok || !result.updatedTicket) {
      setRescheduleError(result.error || tr('No fue posible reprogramar el tiquete.', 'Unable to reschedule ticket.'));
      return;
    }
    setReschedulePanelOpen(false);
    setFeedbackMsg(
      tr(
        `Tiquete ${result.updatedTicket.ticket_code} reprogramado a $0 COP al bus ${result.updatedTicket.plate} (${result.updatedTicket.departure_time}) · ${formatTicketSeatsSummary(result.updatedTicket)}.`,
        `Ticket ${result.updatedTicket.ticket_code} rescheduled at $0 COP to bus ${result.updatedTicket.plate} (${result.updatedTicket.departure_time}) · ${formatTicketSeatsSummary(result.updatedTicket)}.`
      )
    );
    setTimeout(() => setFeedbackMsg(null), 5000);
  };

  /**
   * Renders a clean boarding pass PNG combining ticket metadata + real QR SVG and triggers download.
   */
  const handleDownloadTicketPng = async (ticket: DigitalTicket) => {
    try {
      window.localStorage.setItem(
        `viacol_offline_ticket_${ticket.ticket_code}`,
        JSON.stringify(ticket)
      );

      const svgEl = qrContainerRef.current?.querySelector('svg');
      const canvas = document.createElement('canvas');
      canvas.width = 760;
      canvas.height = 980;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas no disponible');

      // White card background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header band using active --role-primary CSS variable
      const rolePrimaryColor =
        getComputedStyle(document.documentElement)
          .getPropertyValue('--role-primary')
          .trim() || '#1D4ED8';
      ctx.fillStyle = rolePrimaryColor;
      ctx.fillRect(0, 0, canvas.width, 148);

      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = '700 18px sans-serif';
      ctx.fillText('PASE DE ABORDAJE DIGITAL · VIACOL', 44, 56);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 32px sans-serif';
      ctx.fillText(ticket.company, 44, 102);

      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(520, 48, 196, 52);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 24px monospace';
      ctx.fillText(ticket.ticket_code, 542, 82);

      // Route summary
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(44, 180, 672, 130);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.strokeRect(44, 180, 672, 130);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 16px sans-serif';
      ctx.fillText('ORIGEN', 70, 218);
      ctx.fillText('DESTINO', 430, 218);

      ctx.fillStyle = '#0F172A';
      ctx.font = '800 26px sans-serif';
      ctx.fillText(ticket.origin.slice(0, 20), 70, 256);
      ctx.fillText(ticket.destination.slice(0, 20), 430, 256);

      ctx.fillStyle = '#475569';
      ctx.font = '600 16px monospace';
      ctx.fillText(`${formatTicketSeatsSummary(ticket)} · Bus ${ticket.plate}`, 70, 292);

      // Draw SVG QR code centered
      if (svgEl) {
        const serialized = new XMLSerializer().serializeToString(svgEl);
        const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            ctx.drawImage(img, 230, 355, 300, 300);
            URL.revokeObjectURL(url);
            resolve();
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          img.src = url;
        });
      }

      // QR Caption
      ctx.fillStyle = rolePrimaryColor;
      ctx.font = '700 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PRESENTAR AL CONDUCTOR O TORNIQUETE AL ABORDAR', 380, 700);
      ctx.textAlign = 'left';

      // Passenger & Payment Footer
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(44, 742, 672, 165);
      ctx.strokeStyle = '#E2E8F0';
      ctx.strokeRect(44, 742, 672, 165);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 16px sans-serif';
      ctx.fillText('PASAJERO TITULAR', 70, 780);
      ctx.fillText('TARIFA ABONADA', 470, 780);

      ctx.fillStyle = '#0F172A';
      ctx.font = '800 24px sans-serif';
      ctx.fillText(ticket.passenger_name, 70, 818);
      ctx.fillText(formatCOP(ticket.fare_cop), 470, 818);

      ctx.fillStyle = '#475569';
      ctx.font = '600 17px monospace';
      ctx.fillText(ticket.passenger_document, 70, 854);
      ctx.fillText(`${ticket.payment_method_label} · ${ticket.payment_reference}`, 470, 854);
      ctx.fillText(`Fecha: ${ticket.travel_date_label}`, 70, 886);

      const link = document.createElement('a');
      link.download = `ViaCol-Tiquete-${ticket.ticket_code}.png`;
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setFeedbackMsg(`Tiquete ${ticket.ticket_code} descargado en PNG y guardado offline.`);
      setTimeout(() => setFeedbackMsg(null), 3200);
    } catch {
      window.print();
    }
  };

  const handleConfirmCancelTicket = (ticket: DigitalTicket) => {
    setCancelling(true);
    setErrorMsg(null);
    try {
      cancelIssuedTicket(ticket.ticket_code);
      setConfirmCancelCode(null);
      setActiveTab('historial');
      setSelectedTicketId(ticket.id);
      setFeedbackMsg(
        `Tiquete ${ticket.ticket_code} cancelado. ${formatTicketSeatsSummary(ticket)} liberadas en el bus ${ticket.plate}.`
      );
      setTimeout(() => setFeedbackMsg(null), 4000);
      onTicketCancelled?.();
    } finally {
      setCancelling(false);
    }
  };

  const ticketStatusLabel = (status: DigitalTicket['status']) => {
    if (status === 'activo') return tr('VÁLIDO PARA ABORDAJE', 'VALID FOR BOARDING');
    if (status === 'cancelado') return tr('TIQUETE CANCELADO', 'TICKET CANCELLED');
    return tr('TIQUETE UTILIZADO', 'TICKET USED');
  };

  return (
    <div className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Page Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
            {tr('Mis Tiquetes QR', 'My QR Tickets')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {tr(
              'Corredor Calle 13 Occidente · Billetera de pases digitales QR',
              'West Calle 13 Corridor · Digital QR Boarding Pass Wallet'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="buy-new-ticket-btn"
            onClick={openPurchaseFlow}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-bold shadow-xs transition-colors min-h-[40px] border border-white/15"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{tr('Comprar Nuevo Tiquete', 'Buy New Ticket')}</span>
          </button>

          {/* Activos / Historial Tabs */}
          <div
            className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 gap-1"
            role="tablist"
            aria-label={tr('Filtrar tiquetes', 'Filter tickets')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'activo'}
              onClick={() => {
                setActiveTab('activo');
                setSelectedTicketId(activeTickets[0]?.id ?? null);
                setConfirmCancelCode(null);
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[38px] ${
                activeTab === 'activo'
                  ? 'bg-[var(--role-primary)] text-white shadow-xs dark:border dark:border-slate-600/80'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tr('Activos', 'Active')} ({activeTickets.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'historial'}
              onClick={() => {
                setActiveTab('historial');
                setSelectedTicketId(historyTickets[0]?.id ?? null);
                setConfirmCancelCode(null);
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[38px] ${
                activeTab === 'historial'
                  ? 'bg-[var(--role-primary)] text-white shadow-xs dark:border dark:border-slate-600/80'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tr('Historial', 'History')} ({historyTickets.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadTickets()}
            aria-label={tr('Actualizar lista de tiquetes', 'Refresh tickets list')}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-center"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="max-w-5xl w-full mx-auto px-4 lg:px-8 py-6 pb-28">
        {activeSuccessBanner && (
          <div
            role="status"
            data-testid="tickets-active-success-banner"
            className="mb-4 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-700 text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3 shadow-xs viacol-banner-slide-in"
          >
            <span className="flex items-center gap-2">
              {!activeSuccessBanner.startsWith('✓') && (
                <Check className="w-4 h-4 shrink-0 text-[#16A34A] dark:text-emerald-400" aria-hidden="true" />
              )}
              <span>{activeSuccessBanner}</span>
            </span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading ? (
          <div
            data-testid="tickets-loading-skeleton"
            className="h-[320px] max-w-md mx-auto rounded-3xl bg-slate-200/70 dark:bg-slate-800 animate-pulse"
          />
        ) : displayedList.length === 0 ? (
          <div
            data-testid="tickets-empty-state"
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-10 text-center max-w-md mx-auto"
          >
            <TicketIcon
              className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3"
              aria-hidden="true"
            />
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              {tr('No tienes tiquetes en esta sección', 'No tickets in this section')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {tr(
                'Explora los buses activos del corredor, selecciona tu silla libre y recibe tu pase digital QR al instante.',
                'Browse active corridor buses, pick an available seat, and receive your digital QR pass immediately.'
              )}
            </p>
            <button
              type="button"
              data-testid="tickets-empty-buy-btn"
              onClick={openPurchaseFlow}
              className="mt-5 inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[var(--role-primary)] text-white text-xs font-bold hover:bg-[var(--role-primary-hover)] min-h-[44px] border border-white/15"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{tr('Comprar Nuevo Tiquete', 'Buy New Ticket')}</span>
            </button>
          </div>
        ) : (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {/* Left Sidebar Ticket Selector */}
            <aside className="lg:col-span-5 space-y-3" aria-label={tr('Lista de tiquetes', 'Tickets list')}>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                {activeTab === 'activo'
                  ? tr('Pases vigentes para abordar', 'Valid passes for boarding')
                  : tr('Historial de viajes', 'Trip history')}
              </h2>
              {displayedList.map((ticket) => {
                const isSelected = currentTicket?.id === ticket.id;
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => {
                      setSelectedTicketId(ticket.id);
                      setConfirmCancelCode(null);
                    }}
                    className={`w-full text-left p-4 rounded-2xl border transition-all ${
                      isSelected
                        ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800 border-[var(--role-primary)] dark:border-slate-500 ring-1 ring-[var(--role-primary)]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular font-extrabold text-sm text-[var(--role-soft-text)] dark:text-slate-100">
                        {ticket.ticket_code}
                      </span>
                      <span
                        className={`text-[11px] font-bold ${
                          ticket.status === 'activo'
                            ? 'text-[#16A34A] dark:text-emerald-400'
                            : ticket.status === 'cancelado'
                              ? 'text-[#DC2626] dark:text-red-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {ticket.status === 'activo'
                          ? tr('Válido para abordaje', 'Valid for boarding')
                          : ticket.status === 'cancelado'
                            ? tr('Cancelado', 'Cancelled')
                            : tr('Utilizado', 'Used')}
                      </span>
                    </div>
                    <p className="font-display font-bold text-sm text-slate-900 dark:text-white mt-1.5">
                      {ticket.origin} → {ticket.destination}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono-tabular">
                      {formatTicketSeatsSummary(ticket)} · {ticket.plate} · {formatCOP(ticket.fare_cop)}
                    </p>
                  </button>
                );
              })}

              {/* Luggage Tip Card */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[var(--role-soft-bg)] dark:bg-slate-800 text-[var(--role-soft-text)] dark:text-slate-200 border border-[var(--role-border)] dark:border-slate-700 flex items-center justify-center shrink-0">
                  <Luggage className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    {tr('¿Llegas con equipaje pesado?', 'Traveling with heavy luggage?')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    {tr(
                      'Muestra tu tiquete al auxiliar del maletero en bodega lateral sin costo adicional en el corredor Calle 13.',
                      'Show your ticket to the luggage attendant for complimentary side-bay storage on the Calle 13 corridor.'
                    )}
                  </p>
                </div>
              </div>
            </aside>

            {/* Right Main Boarding Pass Card with Real QRCodeSVG */}
            {currentTicket && (
              <section
                className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden"
                aria-label={`${tr('Pase de abordaje', 'Boarding pass')} ${currentTicket.ticket_code}`}
              >
                {/* Role Header Band */}
                <div className="bg-[var(--role-primary)] text-white px-6 py-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
                      <Bus className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-[10px] font-bold tracking-widest uppercase text-white/80">
                        {tr('Pase de Abordaje Digital', 'Digital Boarding Pass')}
                      </p>
                      <h2 className="font-display font-extrabold text-lg leading-tight">
                        {currentTicket.company}
                      </h2>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-lg bg-white/15 font-mono-tabular font-bold text-sm">
                    {currentTicket.ticket_code}
                  </span>
                </div>

                {/* Status Bar */}
                <div className="px-6 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span
                    className={`font-bold ${
                      currentTicket.status === 'activo'
                        ? 'text-[#16A34A] dark:text-emerald-400'
                        : currentTicket.status === 'cancelado'
                          ? 'text-[#DC2626] dark:text-red-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {ticketStatusLabel(currentTicket.status)}
                  </span>
                  <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                    {currentTicket.rescheduled ? tr('Reprogramado $0 COP · ', 'Rescheduled $0 COP · ') : ''}
                    {currentTicket.travel_date_label}
                  </span>
                </div>

                <div className="p-6 space-y-5">
                  {/* Mechanical Breakdown Relief Banner */}
                  {currentTicket.transfer_notice && (
                    <div
                      role="status"
                      data-testid="ticket-transfer-notice"
                      className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 p-3.5 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100"
                    >
                      <Wrench className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-300 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-extrabold">
                          {tr('Trasbordo por Relevo Mecánico · Sin cobro ($0 COP)', 'Mechanical Relief Transfer · $0 COP')}
                        </p>
                        <p className="mt-0.5 leading-snug text-amber-900 dark:text-amber-200">
                          {currentTicket.transfer_notice}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Origin -> Destination */}
                  <div className="grid grid-cols-3 items-center gap-2 bg-slate-50/80 dark:bg-slate-800/60 rounded-2xl p-4 border border-slate-100 dark:border-slate-700">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {tr('Origen', 'Origin')}
                      </p>
                      <p className="font-display font-extrabold text-base text-slate-900 dark:text-white">
                        {currentTicket.origin}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {currentTicket.origin_terminal}
                      </p>
                    </div>
                    <div className="text-center flex flex-col items-center">
                      <ArrowRight
                        className="w-4 h-4 text-[var(--role-soft-text)] dark:text-slate-200"
                        aria-hidden="true"
                      />
                      <span className="text-[11px] font-mono-tabular font-semibold text-slate-500 dark:text-slate-400 mt-1">
                        {currentTicket.duration_label}
                      </span>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {tr('Destino', 'Destination')}
                      </p>
                      <p className="font-display font-extrabold text-base text-slate-900 dark:text-white">
                        {currentTicket.destination}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {currentTicket.destination_terminal}
                      </p>
                    </div>
                  </div>

                  {/* Seat & Vehicle Strip */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        {getTicketSeatsList(currentTicket).length > 1
                          ? tr('Sillas Respaldadas (1 QR Único)', 'Seats Covered (1 Single QR)')
                          : tr('Silla Asignada', 'Assigned Seat')}
                      </p>
                      <p
                        data-testid="ticket-detail-seats-summary"
                        className="font-display font-extrabold text-lg text-[var(--role-soft-text)] dark:text-white mt-0.5 font-mono-tabular"
                      >
                        {formatTicketSeatsSummary(currentTicket)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {getTicketSeatsList(currentTicket).length > 1
                          ? `${getTicketSeatsList(currentTicket).length} ${tr('cupos en un solo código QR', 'seats in one QR code')}`
                          : currentTicket.seat_position_label}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        {tr('Vehículo / Flota', 'Vehicle / Fleet')}
                      </p>
                      <p className="font-mono-tabular font-extrabold text-base text-slate-900 dark:text-white mt-0.5">
                        {currentTicket.plate}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {currentTicket.internal_number}
                      </p>
                    </div>
                  </div>

                  {/* Perforated Divider */}
                  <div className="border-t-2 border-dashed border-slate-200 dark:border-slate-700 my-2" />

                  {/* Real QR Code generated from ticket_code / qr_payload via qrcode.react */}
                  <div className="flex flex-col items-center text-center py-2">
                    <div
                      ref={qrContainerRef}
                      className="p-4 rounded-2xl bg-white border-2 border-slate-200 shadow-xs"
                      data-testid="ticket-qr-code"
                    >
                      <QRCodeSVG
                        value={currentTicket.qr_payload}
                        size={176}
                        level="M"
                        fgColor="#0F172A"
                        bgColor="#FFFFFF"
                        title={`${tr('Código QR del tiquete', 'Ticket QR code')} ${currentTicket.ticket_code}`}
                      />
                    </div>
                    <p className="text-[11px] font-bold tracking-wider uppercase text-[var(--role-soft-text)] dark:text-slate-200 mt-3">
                      {tr('Torniquetes · Validador · Conductor', 'Turnstiles · Validator · Driver')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                      {tr(
                        'Presenta este código al conductor o al lector óptico del torniquete al abordar la unidad.',
                        'Present this code to the driver or optical turnstile scanner when boarding.'
                      )}
                    </p>
                  </div>

                  {/* Passenger & Payment Metadata */}
                  <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        {tr('Pasajero Titular', 'Ticket Holder')}
                      </p>
                      <p className="font-display font-bold text-sm text-slate-900 dark:text-white">
                        {currentTicket.passenger_name}
                      </p>
                      <p className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {currentTicket.passenger_document}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        {tr('Tarifa Abonada', 'Paid Fare')}
                      </p>
                      <p className="font-mono-tabular font-extrabold text-base text-slate-900 dark:text-white">
                        {formatCOP(currentTicket.fare_cop)}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                        {currentTicket.payment_method_label} · {currentTicket.payment_reference}
                      </p>
                    </div>
                  </div>

                  {feedbackMsg && (
                    <div
                      role="status"
                      className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
                    >
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{feedbackMsg}</span>
                    </div>
                  )}

                  {/* Smart Active QR Features: Drop-off Alarm (500m) */}
                  {currentTicket.status === 'activo' && (
                    <div
                      data-testid="ticket-dropoff-alarm-card"
                      className={`p-4 rounded-2xl border transition-colors space-y-2 no-print ${
                        dropoffAlarmTriggered
                          ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-600'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              dropoffAlarmEnabled
                                ? 'bg-[var(--role-primary)] text-white'
                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <BellRing className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {tr('Avisarme antes de bajar', 'Alert me before drop-off')} ({proximityLabel})
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                              {dropoffAlarmTriggered
                                ? tr(
                                    `¡Prepárate para bajar! Estás a menos de ${proximityLabel} de ${currentTicket.destination}.`,
                                    `Get ready to alight! You are within ${proximityLabel} of ${currentTicket.destination}.`
                                  )
                                : dropoffAlarmEnabled
                                  ? `${tr('GPS activo hacia', 'GPS active toward')} ${currentTicket.destination}${
                                      dropoffDistanceLabel
                                        ? ` · ${tr('Distancia', 'Distance')}: ${dropoffDistanceLabel}`
                                        : ''
                                    }`
                                  : tr(
                                      `Emite vibración y alerta sonora a < ${proximityLabel} de ${currentTicket.destination}.`,
                                      `Vibrates and plays alert < ${proximityLabel} from ${currentTicket.destination}.`
                                    )}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={dropoffAlarmEnabled}
                          data-testid="ticket-dropoff-alarm-toggle"
                          onClick={() => setDropoffAlarmEnabled((v) => !v)}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                            dropoffAlarmEnabled
                              ? 'bg-[#16A34A]'
                              : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              dropoffAlarmEnabled ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="space-y-2.5 no-print">
                    <button
                      type="button"
                      onClick={() => onTrackBusLive(currentTicket.dispatch_id)}
                      className="w-full py-3.5 px-5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors min-h-[48px] border border-white/15"
                    >
                      <Navigation className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{tr('Ver Ubicación del Bus en Vivo', 'Track Bus Live Location')}</span>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <button
                        type="button"
                        data-testid="ticket-share-trip-btn"
                        onClick={handleToggleSharePanel}
                        className="py-2.5 px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[44px]"
                      >
                        <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{tr('Compartir viaje en vivo', 'Share live trip')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadTicketPng(currentTicket)}
                        className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 min-h-[44px]"
                      >
                        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{tr('Guardar Tiquete', 'Save Ticket')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 min-h-[44px]"
                      >
                        <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{tr('Imprimir PDF', 'Print PDF')}</span>
                      </button>
                    </div>

                    {/* Inline Live Trip Share Panel */}
                    {sharePanelOpen && (
                      <div
                        data-testid="live-trip-share-panel"
                        className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{tr('Resumen para compartir viaje en vivo', 'Live trip share summary')}</span>
                          </p>
                          <button
                            type="button"
                            onClick={() => setSharePanelOpen(false)}
                            className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:underline"
                          >
                            {tr('Ocultar', 'Hide')}
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px] rounded-xl bg-white dark:bg-slate-900/80 border border-emerald-200/80 dark:border-emerald-800/70 p-3">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">{tr('Placa y flota', 'Plate & fleet')}</span>
                            <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                              {currentTicket.plate} · {currentTicket.company}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">{tr('Hora y silla(s)', 'Time & seat(s)')}</span>
                            <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                              {currentTicket.departure_time} · {formatTicketSeatsSummary(currentTicket)}
                            </span>
                          </div>
                          <div className="col-span-2">
                            <span className="text-slate-500 dark:text-slate-400 block">{tr('Ruta activa', 'Active route')}</span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {currentTicket.origin} → {currentTicket.destination}
                            </span>
                          </div>
                          <div className="col-span-2">
                            <span className="text-slate-500 dark:text-slate-400 block">{tr('Enlace directo de seguimiento', 'Direct tracking link')}</span>
                            <span
                              data-testid="live-share-tracking-url"
                              className="font-mono-tabular text-[11px] text-emerald-700 dark:text-emerald-300 break-all"
                            >
                              {buildLiveTrackingUrl(currentTicket)}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid="copy-live-share-btn"
                            onClick={() => void handleCopyShareSummary(currentTicket)}
                            className="flex-1 min-w-[140px] py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 min-h-[40px]"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{tr('Copiar resumen', 'Copy summary')}</span>
                          </button>
                          <a
                            href={`https://wa.me/?text=${encodeURIComponent(
                              buildWhatsAppTripShareText(
                                currentTicket,
                                buildLiveTrackingUrl(currentTicket)
                              )
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="whatsapp-share-link"
                            className="flex-1 min-w-[140px] py-2.5 px-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[40px]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{tr('Enviar por WhatsApp', 'Send via WhatsApp')}</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Flexible $0 COP Reschedule to Next Turn (max 1 per active ticket) */}
                    {currentTicket.status === 'activo' && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        {currentTicket.rescheduled || (currentTicket.rescheduled_count ?? 0) >= 1 ? (
                          <div
                            data-testid="ticket-reschedule-used-badge"
                            className="w-full py-2.5 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <CalendarClock className="w-4 h-4 text-slate-500" aria-hidden="true" />
                              <span>
                                {tr(
                                  'Reprogramación gratuita utilizada (1/1)',
                                  'Free reschedule used (1/1)'
                                )}
                              </span>
                            </span>
                            {currentTicket.rescheduled_from_plate && (
                              <span className="font-mono-tabular text-[11px] text-slate-500">
                                ex {currentTicket.rescheduled_from_plate}
                              </span>
                            )}
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              data-testid="ticket-reschedule-btn"
                              onClick={() => handleOpenReschedulePanel(currentTicket)}
                              className="w-full py-2.5 px-4 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[44px]"
                            >
                              <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>
                                {tr(
                                  'Cambiar al siguiente turno ($0 COP)',
                                  'Switch to next turn ($0 COP)'
                                )}
                              </span>
                            </button>

                            {reschedulePanelOpen && (() => {
                              const { sameFleet, fallbackCorridor } =
                                findEligibleNextTurnDispatches(currentTicket, despachosActivos);
                              const eligibleDispatches =
                                sameFleet.length > 0 ? sameFleet : fallbackCorridor;
                              return (
                                <div
                                  data-testid="ticket-reschedule-panel"
                                  className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/40 p-4 space-y-3"
                                >
                                  <div>
                                    <p className="text-xs font-extrabold text-indigo-950 dark:text-indigo-100">
                                      {tr(
                                        'Reprogramación flexible sin costo ($0 COP · 1 cambio permitido)',
                                        'Flexible free reschedule ($0 COP · 1 change allowed)'
                                      )}
                                    </p>
                                    <p className="text-[11px] text-indigo-800 dark:text-indigo-300 mt-0.5">
                                      {tr(
                                        'Tu mismo código QR se reasigna al siguiente despacho disponible conservando tus sillas si están libres.',
                                        'Your same QR code is reassigned to the next available bus, keeping your seats if free.'
                                      )}
                                    </p>
                                  </div>

                                  {eligibleDispatches.length === 0 ? (
                                    <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
                                      {tr(
                                        'No hay otro turno activo disponible con cupos suficientes en este momento.',
                                        'No other active turn with enough seats is available right now.'
                                      )}
                                    </p>
                                  ) : (
                                    <div className="space-y-2">
                                      {eligibleDispatches.map((bus) => {
                                        const freeCount = Math.max(
                                          0,
                                          (bus.total_seats || 40) - bus.occupied_seats.length
                                        );
                                        const isChosen =
                                          selectedRescheduleDispatchId === bus.dispatch_id;
                                        return (
                                          <button
                                            key={bus.dispatch_id}
                                            type="button"
                                            data-testid={`reschedule-option-${bus.dispatch_id}`}
                                            onClick={() =>
                                              setSelectedRescheduleDispatchId(bus.dispatch_id)
                                            }
                                            className={`w-full text-left rounded-xl border p-3 transition-colors flex items-center justify-between gap-3 ${
                                              isChosen
                                                ? 'bg-white dark:bg-slate-900 border-indigo-600 ring-1 ring-indigo-600'
                                                : 'bg-white/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                                            }`}
                                          >
                                            <div className="min-w-0">
                                              <p className="text-xs font-extrabold text-slate-900 dark:text-white font-mono-tabular">
                                                {bus.plate} · {bus.company}
                                              </p>
                                              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                                                {bus.route_name} · {tr('Salida', 'Dep.')}{' '}
                                                {bus.departure_time}
                                              </p>
                                            </div>
                                            <span className="text-[11px] font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                                              {freeCount} {tr('libres', 'free')}
                                            </span>
                                          </button>
                                        );
                                      })}

                                      {rescheduleError && (
                                        <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                                          {rescheduleError}
                                        </p>
                                      )}

                                      <div className="flex items-center gap-2 pt-1">
                                        <button
                                          type="button"
                                          data-testid="confirm-reschedule-btn"
                                          onClick={() => handleConfirmReschedule(currentTicket)}
                                          className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold min-h-[40px]"
                                        >
                                          {tr(
                                            'Confirmar cambio ($0 COP)',
                                            'Confirm switch ($0 COP)'
                                          )}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setReschedulePanelOpen(false)}
                                          className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold min-h-[40px]"
                                        >
                                          {tr('Cerrar', 'Close')}
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </>
                        )}
                      </div>
                    )}

                    {/* Cancel Ticket Flow (POST /tiquetes/{ticket_code}/cancelar) */}
                    {currentTicket.status === 'activo' && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                        {confirmCancelCode === currentTicket.ticket_code ? (
                          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 space-y-2.5">
                            <p className="text-xs font-semibold text-red-900 dark:text-red-200">
                              {tr('¿Confirmas cancelar el tiquete', 'Confirm cancelling ticket')}{' '}
                              <strong className="font-mono-tabular">
                                {currentTicket.ticket_code}
                              </strong>
                              ?{' '}
                              {tr(
                                `${formatTicketSeatsSummary(currentTicket)} quedarán disponibles de inmediato.`,
                                `${formatTicketSeatsSummary(currentTicket)} will be released immediately.`
                              )}
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={cancelling}
                                onClick={() => handleConfirmCancelTicket(currentTicket)}
                                className="flex-1 py-2 px-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-bold min-h-[40px]"
                              >
                                {cancelling
                                  ? tr('Cancelando...', 'Cancelling...')
                                  : tr('Sí, Cancelar y Liberar Silla', 'Yes, Cancel & Release Seat')}
                              </button>
                              <button
                                type="button"
                                disabled={cancelling}
                                onClick={() => setConfirmCancelCode(null)}
                                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold min-h-[40px]"
                              >
                                {tr('Volver', 'Back')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmCancelCode(currentTicket.ticket_code)}
                            className="w-full py-2.5 px-4 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 text-[#B91C1C] dark:text-red-300 text-xs font-bold flex items-center justify-center gap-1.5 min-h-[44px]"
                          >
                            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{tr('Cancelar Tiquete', 'Cancel Ticket')}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {activeRoute && (
        <TicketPurchaseWizardModal
          open={wizardOpen}
          onClose={() => setWizardOpen(false)}
          activeRoute={activeRoute}
          liveBuses={liveBuses}
          onTicketPurchased={(ticket) => {
            setSelectedTicketId(ticket.id);
            setActiveTab('activo');
            setActiveSuccessBanner(
              tr(
                '✓ Tu tiquete QR ya está activo en tu lista',
                '✓ Your QR ticket is now active in your list'
              )
            );
            void loadTickets();
            onTicketPurchased?.(ticket);
          }}
        />
      )}
    </div>
  );
}
