import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bus,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  MapPin,
  RefreshCw,
  Share2,
  Ticket,
  User,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { TermsAndPoliciesModal } from './TermsAndPoliciesModal';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import type {
  BusSeat,
  DigitalTicket,
  LiveBus,
  MasterRoute,
  PaymentMethodCode,
} from '../types/viacol';
import type { CorridorMapBusItem } from '../utils/operationalFixes';
import { calculateSegmentFare } from '../utils/telematicsLogic';
import { formatCOP } from '../utils/transitLogic';
import { formatTicketSeatsSummary, getTicketSeatsList } from '../utils/viacolStoreLogic';

interface TicketPurchaseWizardModalProps {
  open: boolean;
  onClose: () => void;
  activeRoute: MasterRoute;
  liveBuses: LiveBus[];
  initialDispatchId?: string | null;
  initialStep?: 1 | 2 | 3;
  onTicketPurchased: (ticket: DigitalTicket) => void;
}

const DEFAULT_STOPS = [
  { id: 'STOP-FACA-01', name: 'Facatativá Terminal', municipality: 'Facatativá', order: 1, km_from_start: 0 },
  { id: 'STOP-CART-01', name: 'Cartagenita', municipality: 'Facatativá', order: 2, km_from_start: 4.4 },
  { id: 'STOP-MADR-01', name: 'Madrid Parque', municipality: 'Madrid', order: 3, km_from_start: 13.8 },
  { id: 'STOP-MOSQ-01', name: 'Mosquera Glorieta', municipality: 'Mosquera', order: 4, km_from_start: 18.4 },
  { id: 'STOP-CORZ-01', name: 'El Corzo', municipality: 'Madrid / Mosquera', order: 5, km_from_start: 21.1 },
  { id: 'STOP-BOG-C13', name: 'Portal Calle 13', municipality: 'Bogotá D.C.', order: 6, km_from_start: 34.5 },
];

export function TicketPurchaseWizardModal({
  open,
  onClose,
  activeRoute,
  liveBuses: _liveBuses,
  initialDispatchId = null,
  initialStep = 1,
  onTicketPurchased,
}: TicketPurchaseWizardModalProps) {
  const { user } = useAuth();
  const { settings } = useSettings();
  const { tr } = useLanguage();
  const {
    corridorBusItems,
    getSeatMapForBus,
    issueTicket,
    syncWithBackend,
    syncing,
  } = useViaColStore();

  const stops = useMemo(
    () =>
      Array.isArray(activeRoute?.stops) && activeRoute.stops.length >= 2
        ? activeRoute.stops
        : DEFAULT_STOPS,
    [activeRoute]
  );

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [originId, setOriginId] = useState<string>(() => {
    const pref = stops.find((s) => s.id === settings.preferredOriginStopId);
    return pref?.id || stops[0]?.id || 'STOP-FACA-01';
  });
  const [destinationId, setDestinationId] = useState<string>(
    stops[stops.length - 1]?.id || 'STOP-BOG-C13'
  );

  const [selectedDispatchId, setSelectedDispatchId] = useState<string>('');
  const [selectedSeats, setSelectedSeats] = useState<number[]>([]);

  const [passengerName, setPassengerName] = useState('');
  const [passengerDoc, setPassengerDoc] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>(
    settings.preferredPaymentMethod || 'nequi'
  );
  const [paymentAccount, setPaymentAccount] = useState('3124589021');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedTicket, setIssuedTicket] = useState<DigitalTicket | null>(null);
  const [closing, setClosing] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  const availableBuses = corridorBusItems;

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setError(null);
    setIssuedTicket(null);
    setClosing(false);
    setShareFeedback(null);
    setSelectedSeats([]);

    const prefOrigin = stops.find((s) => s.id === settings.preferredOriginStopId);
    const resolvedOrigin = prefOrigin?.id || stops[0]?.id || 'STOP-FACA-01';
    const fallbackDest =
      stops[stops.length - 1]?.id === resolvedOrigin
        ? stops[0]?.id || 'STOP-FACA-01'
        : stops[stops.length - 1]?.id || 'STOP-BOG-C13';
    setOriginId(resolvedOrigin);
    setDestinationId(fallbackDest);
    setPaymentMethod(settings.preferredPaymentMethod || 'nequi');
    setPassengerName(user?.full_name && user.role !== 'invitado' ? user.full_name : '');
    setPassengerDoc(user?.document_id || '');

    if (initialDispatchId) {
      setSelectedDispatchId(initialDispatchId);
      setStep(initialStep === 3 ? 3 : 2);
    } else {
      setSelectedDispatchId('');
      setStep(initialStep);
    }

    // Background sync with FastAPI without blocking or erasing shared store
    void syncWithBackend(activeRoute?.id);
  }, [
    open,
    initialDispatchId,
    initialStep,
    stops,
    user,
    settings.preferredOriginStopId,
    settings.preferredPaymentMethod,
    activeRoute?.id,
    syncWithBackend,
  ]);

  const effectiveDispatchId = selectedDispatchId || availableBuses[0]?.dispatch_id || '';

  const selectedBusMeta: CorridorMapBusItem | null = useMemo(
    () =>
      availableBuses.find((b) => b.dispatch_id === effectiveDispatchId) ||
      availableBuses[0] ||
      null,
    [availableBuses, effectiveDispatchId]
  );

  // Always derives the live 40-seat map synchronously from ViaColStoreContext (never throws or empties)
  const seatMap = useMemo(
    () => (effectiveDispatchId ? getSeatMapForBus(effectiveDispatchId) : null),
    [effectiveDispatchId, getSeatMapForBus]
  );

  // Drop any selected seat that becomes occupied externally
  useEffect(() => {
    if (!seatMap) return;
    setSelectedSeats((prev) => {
      if (prev.length === 0) return prev;
      const filtered = prev.filter((num) =>
        seatMap.seats.some((s) => s.seat_number === num && s.status === 'disponible')
      );
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [seatMap]);

  if (!open) return null;

  const originStop = stops.find((s) => s.id === originId) || stops[0];
  const destStop = stops.find((s) => s.id === destinationId) || stops[stops.length - 1];
  const segmentFare = calculateSegmentFare(
    originStop,
    destStop,
    activeRoute?.base_fare_cop ?? 8500,
    activeRoute?.distance_km
  );

  const handleGoToStep2 = () => {
    setError(null);
    if (originId === destinationId) {
      setError(
        tr(
          'Selecciona un paradero de destino diferente al origen.',
          'Select a destination stop different from the origin.'
        )
      );
      return;
    }
    setStep(2);
  };

  const handleSelectBus = (bus: CorridorMapBusItem) => {
    setError(null);
    setSelectedDispatchId(bus.dispatch_id);
    setSelectedSeats([]);
    setStep(3);
  };

  const handleStepTabClick = (targetStep: 1 | 2 | 3) => {
    setError(null);
    if (targetStep === 1) {
      setStep(1);
      return;
    }
    if (targetStep === 2) {
      if (originId === destinationId) {
        setError(
          tr(
            'Selecciona un paradero de destino diferente al origen.',
            'Select a destination stop different from the origin.'
          )
        );
        return;
      }
      setStep(2);
      return;
    }
    if (targetStep === 3 && effectiveDispatchId) {
      setStep(3);
    }
  };

  const totalSelectedSeats = selectedSeats.length;
  const totalFareCop = segmentFare.fareCop * Math.max(1, totalSelectedSeats);

  const handleToggleSeat = (seatNumber: number) => {
    setError(null);
    setSelectedSeats((prev) => {
      if (prev.includes(seatNumber)) {
        return prev.filter((n) => n !== seatNumber);
      }
      return [...prev, seatNumber].sort((a, b) => a - b);
    });
  };

  const handleConfirmPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!effectiveDispatchId || selectedSeats.length === 0) {
      setError(
        tr(
          'Toca una o varias sillas libres en el croquis para emitir tu tiquete QR único.',
          'Tap one or more available seats on the layout to issue your consolidated QR ticket.'
        )
      );
      return;
    }
    if (!passengerName.trim() || !passengerDoc.trim()) {
      setError(
        tr(
          'Completa el nombre y número de documento del pasajero.',
          'Enter the passenger name and document number.'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const issued = issueTicket({
        dispatch_id: effectiveDispatchId,
        seat_number: selectedSeats[0],
        seat_numbers: selectedSeats,
        passenger_name: passengerName.trim(),
        passenger_document: passengerDoc.trim(),
        payment_method: paymentMethod,
        payment_account: paymentAccount.trim() || passengerDoc.trim(),
        origin_stop_id: originStop?.id || 'STOP-FACA-01',
        destination_stop_id: destStop?.id || 'STOP-BOG-C13',
        origin_stop: originStop?.name || 'Facatativá Terminal',
        destination_stop: destStop?.name || 'Portal Calle 13',
        fare_cop: segmentFare.fareCop * selectedSeats.length,
      });
      setIssuedTicket(issued);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinishAndViewTickets = () => {
    if (closing) return;
    setClosing(true);
    const finalizedTicket = issuedTicket;
    setTimeout(() => {
      setClosing(false);
      if (finalizedTicket) {
        onTicketPurchased(finalizedTicket);
      }
      onClose();
    }, 180);
  };

  const handleRequestClose = () => {
    if (issuedTicket) {
      handleFinishAndViewTickets();
      return;
    }
    onClose();
  };

  const handleDownloadOrShareQr = async () => {
    if (!issuedTicket) return;
    const seatsText = formatTicketSeatsSummary(issuedTicket);
    const summaryText = `Tiquete ViaCol ${issuedTicket.ticket_code} · Bus ${issuedTicket.plate} · ${seatsText} · ${issuedTicket.origin_terminal} → ${issuedTicket.destination_terminal} · ${formatCOP(issuedTicket.fare_cop)}`;

    try {
      const svgEl = qrContainerRef.current?.querySelector('svg');
      if (svgEl) {
        const serializer = new XMLSerializer();
        const svgStr = serializer.serializeToString(svgEl);
        const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `ViaCol-QR-${issuedTicket.ticket_code}.svg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `Tiquete QR ViaCol ${issuedTicket.ticket_code}`,
          text: summaryText,
        }).catch(() => undefined);
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(summaryText).catch(() => undefined);
      }
      setShareFeedback(
        tr(
          '✓ Código QR descargado y resumen copiado para compartir.',
          '✓ QR code downloaded and summary copied to share.'
        )
      );
      setTimeout(() => setShareFeedback(null), 3500);
    } catch {
      setShareFeedback(
        tr(
          '✓ Tiquete listo para mostrar desde Mis Tiquetes.',
          '✓ Ticket ready to show from My Tickets.'
        )
      );
      setTimeout(() => setShareFeedback(null), 3200);
    }
  };

  const renderSeatButton = (seat: BusSeat) => {
    const isOccupied = seat.status === 'ocupada' || seat.status === 'bloqueado';
    const isSelected = selectedSeats.includes(seat.seat_number);
    return (
      <button
        key={seat.seat_number}
        type="button"
        disabled={isOccupied}
        data-testid={`wizard-seat-${seat.seat_number}`}
        aria-pressed={isSelected}
        onClick={() => handleToggleSeat(seat.seat_number)}
        className={`h-11 rounded-lg border text-xs font-mono-tabular font-extrabold flex flex-col items-center justify-center leading-tight transition-colors ${
          isOccupied
            ? 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-400 cursor-not-allowed'
            : isSelected
              ? 'bg-[#2563EB] border-[#1D4ED8] text-white shadow-xs ring-2 ring-blue-300/60'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 hover:border-[#2563EB]'
        }`}
      >
        <span className="inline-flex items-center gap-0.5">
          <span>{seat.seat_number}</span>
          {isSelected && <Check className="w-3 h-3" aria-hidden="true" />}
        </span>
        <span
          className={`text-[9px] font-sans font-bold ${
            isSelected
              ? 'text-white/95'
              : isOccupied
                ? 'text-slate-400'
                : 'text-emerald-700/80 dark:text-emerald-300/80'
          }`}
        >
          {isOccupied ? '✕' : isSelected ? tr('Elegida', 'Picked') : seat.code}
        </span>
      </button>
    );
  };

  return (
    <div
      className={`fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4 overflow-y-auto transition-opacity duration-200 ${
        closing ? 'opacity-0' : 'opacity-100'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-wizard-title"
      data-testid="ticket-purchase-wizard-modal"
    >
      <div
        className={`w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden my-auto transition-all duration-200 ${
          closing ? 'opacity-0 scale-95' : 'viacol-fade-scale-in'
        }`}
      >
        {/* Header */}
        <div
          className={`text-white px-6 py-4 flex items-center justify-between gap-3 transition-colors duration-300 ${
            issuedTicket ? 'bg-[#16A34A]' : 'bg-[var(--role-primary)]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0 ${
                issuedTicket ? 'viacol-check-pop' : ''
              }`}
            >
              {issuedTicket ? (
                <CheckCircle2 className="w-6 h-6 text-white" aria-hidden="true" />
              ) : (
                <Ticket className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h2 id="purchase-wizard-title" className="font-display text-lg font-extrabold truncate">
                {issuedTicket
                  ? tr('¡Tiquete Comprado con Éxito!', 'Ticket Purchased Successfully!')
                  : tr('Compra Guiada de Tiquete QR', 'Guided QR Ticket Purchase')}
              </h2>
              <p className="text-xs text-white/90 truncate">
                {issuedTicket
                  ? tr(
                      'Tu pase digital QR está confirmado y listo para abordar',
                      'Your digital QR boarding pass is confirmed and ready'
                    )
                  : tr(
                      'Corredor Facatativá – Madrid – Mosquera – Portal Calle 13',
                      'Facatativá – Madrid – Mosquera – Portal Calle 13 Corridor'
                    )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            aria-label={tr('Cerrar asistente de compra', 'Close purchase wizard')}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive 3-Step Indicator Bar */}
        {!issuedTicket && (
          <div className="px-6 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2">
            {[
              { n: 1 as const, label: tr('1. Origen y Destino', '1. Origin & Dest.') },
              { n: 2 as const, label: tr('2. Elegir Bus', '2. Pick Bus') },
              { n: 3 as const, label: tr('3. Silla y QR', '3. Seat & QR') },
            ].map((item) => {
              const isCurrent = step === item.n;
              const isDone = step > item.n;
              const isClickable =
                item.n === 1 ||
                item.n === 2 ||
                (item.n === 3 && Boolean(selectedDispatchId));
              return (
                <button
                  key={item.n}
                  type="button"
                  disabled={!isClickable}
                  data-testid={`wizard-step-tab-${item.n}`}
                  onClick={() => handleStepTabClick(item.n)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border text-left transition-colors ${
                    isCurrent
                      ? 'bg-[var(--role-soft-bg)] dark:bg-slate-900 border-[var(--role-primary)] text-[var(--role-soft-text)] dark:text-sky-300'
                      : isDone
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:border-emerald-400 cursor-pointer'
                        : isClickable
                          ? 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[var(--role-primary)] cursor-pointer'
                          : 'bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {isDone && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="p-5 sm:p-6 max-h-[78vh] overflow-y-auto">
          {issuedTicket ? (
            /* Confirmación de Compra Exitosa (Smooth In-Modal QR Screen) */
            <div className="space-y-4 viacol-fade-scale-in" data-testid="wizard-ticket-success">
              <div className="flex flex-col items-center text-center bg-emerald-50/70 dark:bg-emerald-950/30 rounded-2xl border border-emerald-200 dark:border-emerald-800/80 p-5">
                <div
                  ref={qrContainerRef}
                  className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm inline-flex items-center justify-center"
                >
                  <QRCodeSVG
                    value={issuedTicket.qr_payload || issuedTicket.ticket_code}
                    size={184}
                    level="M"
                    includeMargin={false}
                  />
                </div>
                <p
                  data-testid="wizard-issued-ticket-code"
                  className="mt-3 font-mono-tabular text-base font-extrabold tracking-wider text-slate-900 dark:text-white"
                >
                  {issuedTicket.ticket_code}
                </p>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 font-semibold mt-0.5">
                  {getTicketSeatsList(issuedTicket).length > 1
                    ? tr(
                        `1 código QR consolidado válido para tus ${getTicketSeatsList(issuedTicket).length} sillas`,
                        `1 consolidated QR code valid for all ${getTicketSeatsList(issuedTicket).length} seats`
                      )
                    : tr(
                        'Presenta este código QR al conductor o en el torniquete de abordaje',
                        'Show this QR code to the driver or at the boarding gate'
                      )}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Pasajero', 'Passenger')}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {issuedTicket.passenger_name}
                    {issuedTicket.passenger_document ? ` (${issuedTicket.passenger_document})` : ''}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Flota y Placa', 'Fleet & Plate')}
                  </span>
                  <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white text-right">
                    {issuedTicket.company} · {issuedTicket.plate}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {getTicketSeatsList(issuedTicket).length > 1
                      ? tr('Sillas respaldadas (QR único)', 'Seats covered (single QR)')
                      : tr('Silla asignada', 'Assigned seat')}
                  </span>
                  <span
                    data-testid="wizard-issued-seats-summary"
                    className="font-mono-tabular font-extrabold text-[var(--role-soft-text)] dark:text-sky-300 text-right"
                  >
                    {formatTicketSeatsSummary(issuedTicket)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Origen → Destino', 'Origin → Destination')}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {issuedTicket.origin_terminal || issuedTicket.origin} →{' '}
                    {issuedTicket.destination_terminal || issuedTicket.destination}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-slate-800/40">
                  <span className="text-slate-600 dark:text-slate-300 font-bold">
                    {tr('Valor pagado', 'Amount paid')}
                  </span>
                  <span className="font-mono-tabular text-sm font-extrabold text-[#16A34A] dark:text-emerald-400">
                    {formatCOP(issuedTicket.fare_cop)}
                  </span>
                </div>
              </div>

              {shareFeedback && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200 text-center viacol-banner-slide-in"
                >
                  {shareFeedback}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  data-testid="wizard-download-share-qr-btn"
                  onClick={() => void handleDownloadOrShareQr()}
                  className="px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[44px] transition-colors"
                >
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{tr('Descargar / Compartir QR', 'Download / Share QR')}</span>
                </button>

                <button
                  type="button"
                  data-testid="wizard-done-view-tickets-btn"
                  onClick={handleFinishAndViewTickets}
                  className="px-5 py-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[44px] shadow-sm transition-colors"
                >
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{tr('Listo, ver en Mis Tiquetes', 'Done, view in My Tickets')}</span>
                </button>
              </div>
            </div>
          ) : step === 1 ? (
            /* STEP 1: Origin & Destination Selection */
            <div className="space-y-5" data-testid="wizard-step-1">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Paso 1: Selecciona tu Origen y Destino', 'Step 1: Select Origin & Destination')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr('Corredor Troncal de Occidente · Tarifa base', 'Western Trunk Corridor · Base fare')}{' '}
                  <strong className="font-mono-tabular text-slate-800 dark:text-slate-200">
                    {formatCOP(activeRoute?.base_fare_cop ?? 8500)}
                  </strong>
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="wizard-origin"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                      {tr('Paradero de Origen', 'Origin Stop')}
                    </span>
                  </label>
                  <select
                    id="wizard-origin"
                    data-testid="wizard-origin-select"
                    value={originId}
                    onChange={(e) => setOriginId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                  >
                    {stops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.municipality})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="wizard-dest"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#DC2626]" aria-hidden="true" />
                      {tr('Paradero de Destino', 'Destination Stop')}
                    </span>
                  </label>
                  <select
                    id="wizard-dest"
                    data-testid="wizard-dest-select"
                    value={destinationId}
                    onChange={(e) => setDestinationId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                  >
                    {stops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.municipality})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div
                data-testid="wizard-segment-fare-card"
                className="p-4 rounded-2xl bg-[var(--role-soft-bg)] dark:bg-slate-800/70 border border-[var(--role-border)] dark:border-slate-700 flex items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <p className="font-bold text-slate-900 dark:text-white">
                    {originStop?.name} → {destStop?.name}
                  </p>
                  <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                    {tr('Tramo de', 'Segment of')}{' '}
                    {segmentFare.distanceKm > 0 ? `${segmentFare.distanceKm} km` : '34.5 km'} ·{' '}
                    {tr('Tarifa calculada automáticamente', 'Automatically calculated fare')}
                  </p>
                </div>
                <span
                  data-testid="wizard-calculated-fare"
                  className="font-mono-tabular font-extrabold text-base text-[var(--role-soft-text)] dark:text-sky-300 shrink-0"
                >
                  {formatCOP(segmentFare.fareCop)}
                </span>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 min-h-[44px]"
                >
                  {tr('Cancelar', 'Cancel')}
                </button>
                <button
                  type="button"
                  data-testid="wizard-step1-next"
                  onClick={handleGoToStep2}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-extrabold min-h-[44px]"
                >
                  <span>{tr('Buscar Buses Disponibles', 'Find Available Buses')}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : step === 2 ? (
            /* STEP 2: Active Buses from GET /despachos/activos */
            <div className="space-y-4" data-testid="wizard-step-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    {tr('Paso 2: Elige un Bus Disponible', 'Step 2: Choose an Available Bus')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {originStop?.name} → {destStop?.name} · {tr('Salidas activas en tiempo real', 'Live active departures')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void syncWithBackend(activeRoute?.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {tr('Actualizar', 'Refresh')}
                </button>
              </div>

              <div className="space-y-2.5">
                {availableBuses.map((bus) => (
                    <div
                      key={bus.dispatch_id}
                      data-testid={`wizard-bus-${bus.dispatch_id}`}
                      className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[var(--role-soft-bg)] dark:bg-slate-800 text-[var(--role-soft-text)] dark:text-sky-300 border border-[var(--role-border)] dark:border-slate-600 flex items-center justify-center shrink-0">
                          <Bus className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white">
                              {bus.plate}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {bus.company}
                              {bus.internal_number && bus.internal_number !== '#000'
                                ? ` ${bus.internal_number}`
                                : ''}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold uppercase">
                              {bus.status_label}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 font-mono-tabular">
                            {tr('Salida', 'Dep.')} {bus.departure_time} · {bus.available_seats}/{bus.total_seats}{' '}
                            {tr('cupos libres', 'seats free')} ·{' '}
                            <strong>{formatCOP(segmentFare.fareCop)}</strong>
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={bus.is_full}
                        data-testid={`wizard-select-bus-${bus.dispatch_id}`}
                        onClick={() => handleSelectBus(bus)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-bold min-h-[40px]"
                      >
                        <span>
                          {bus.is_full
                            ? tr('Cupo Lleno', 'Sold Out')
                            : tr('Elegir Silla', 'Pick Seat')}
                        </span>
                        {!bus.is_full && <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
                      </button>
                    </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  data-testid="wizard-step2-back-origin"
                  onClick={() => {
                    setError(null);
                    setStep(1);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tr('Cambiar Origen y Destino', 'Change Origin & Destination')}</span>
                </button>
              </div>
            </div>
          ) : (
            /* STEP 3: Interactive Seat Map & Purchase Confirmation */
            <form onSubmit={handleConfirmPurchase} className="space-y-3" data-testid="wizard-step-3" noValidate>
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    {tr('Paso 3: Selecciona tu Silla y Confirma QR', 'Step 3: Pick Your Seat & Confirm QR')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5" data-testid="wizard-step3-bus-header">
                    Bus{' '}
                    <strong className="font-mono-tabular text-slate-800 dark:text-slate-200">
                      {selectedBusMeta?.plate || seatMap?.plate || selectedDispatchId}
                    </strong>{' '}
                    · {selectedBusMeta?.company || seatMap?.company || 'Flota Sabana S.A.'} ·{' '}
                    <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                      {seatMap?.available_seats ?? selectedBusMeta?.available_seats ?? 0}/
                      {seatMap?.total_seats ?? selectedBusMeta?.total_seats ?? 40} {tr('libres', 'free')}
                    </span>
                    {' '}· {originStop?.name} → {destStop?.name}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="wizard-step3-back-bus"
                    onClick={() => {
                      setError(null);
                      setStep(2);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tr('Cambiar Bus', 'Change Bus')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="wizard-step3-back-origin"
                    onClick={() => {
                      setError(null);
                      setStep(1);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tr('Cambiar Origen/Destino', 'Change Origin/Dest')}</span>
                  </button>
                </div>
              </div>

              <div
                data-testid="wizard-bus-schematic"
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {tr('Croquis del Bus (puedes elegir varias sillas)', 'Bus Layout (select multiple seats)')}
                    {selectedSeats.length > 0
                      ? ` — ${selectedSeats.length === 1 ? `Silla #${selectedSeats[0]}` : `Sillas: ${selectedSeats.join(', ')}`}`
                      : ''}
                  </span>
                  <div className="flex items-center gap-3 text-[11px] font-semibold">
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-100 border border-emerald-400" />
                      {tr('Libre', 'Free')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                      <span className="w-2.5 h-2.5 rounded-sm bg-slate-200 border border-slate-300" />
                      {tr('Ocupada', 'Occupied')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-blue-400">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" />
                      {tr('Elegida', 'Picked')}
                    </span>
                  </div>
                </div>

                {/* Bus Front Deck: Driver Seat + Entry Door */}
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                    <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-slate-700 text-white text-[10px] flex items-center justify-center">
                      ●
                    </span>
                    {tr('Conductor', 'Driver')}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-slate-400">
                    {tr('Frente del Bus', 'Front of Bus')}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300">
                    {tr('Puerta Acceso →', 'Entry Door →')}
                  </span>
                </div>

                {seatMap && seatMap.seats.length > 0 && (
                  <div className="max-h-52 overflow-y-auto pr-1 space-y-1.5">
                    {Array.from({ length: Math.ceil(seatMap.seats.length / 4) }).map((_, rowIdx) => {
                      const rowSeats = seatMap.seats.slice(rowIdx * 4, rowIdx * 4 + 4);
                      return (
                        <div key={rowIdx} className="grid grid-cols-5 gap-1.5 items-center">
                          {rowSeats[0] ? renderSeatButton(rowSeats[0]) : <div />}
                          {rowSeats[1] ? renderSeatButton(rowSeats[1]) : <div />}
                          <div className="flex items-center justify-center text-[9px] font-bold uppercase tracking-widest text-slate-400 select-none">
                            {rowIdx === 0 ? tr('Pasillo', 'Aisle') : `${tr('F', 'R')}${rowIdx + 1}`}
                          </div>
                          {rowSeats[2] ? renderSeatButton(rowSeats[2]) : <div />}
                          {rowSeats[3] ? renderSeatButton(rowSeats[3]) : <div />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="wizard-pax-name"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Nombre del Pasajero *', 'Passenger Name *')}
                    </span>
                  </label>
                  <input
                    id="wizard-pax-name"
                    data-testid="wizard-pax-name"
                    type="text"
                    value={passengerName}
                    onChange={(e) => setPassengerName(e.target.value)}
                    placeholder={tr('Ej. David Morales', 'e.g. David Morales')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="wizard-pax-doc"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Cédula / Documento *', 'ID / Document *')}
                  </label>
                  <input
                    id="wizard-pax-doc"
                    data-testid="wizard-pax-doc"
                    type="text"
                    value={passengerDoc}
                    onChange={(e) => setPassengerDoc(e.target.value)}
                    placeholder={tr('Ej. 1070945123', 'e.g. 1070945123')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-tabular text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    required
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="wizard-payment"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    <span className="inline-flex items-center gap-1">
                      <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Medio de Pago', 'Payment Method')}
                    </span>
                  </label>
                  <select
                    id="wizard-payment"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodCode)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                  >
                    <option value="nequi">Nequi</option>
                    <option value="daviplata">DaviPlata</option>
                    <option value="pse">PSE</option>
                    <option value="tarjeta_credito">{tr('Tarjeta Crédito / Débito', 'Credit / Debit Card')}</option>
                    <option value="efectivo_taquilla">{tr('Efectivo en Taquilla', 'Cash at Box Office')}</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="wizard-account"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Celular / Referencia de Pago', 'Phone / Payment Reference')}
                  </label>
                  <input
                    id="wizard-account"
                    type="text"
                    value={paymentAccount}
                    onChange={(e) => setPaymentAccount(e.target.value)}
                    placeholder="312 458 9021"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-tabular text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedSeats.length > 1
                      ? `${selectedSeats.length} sillas (${selectedSeats.join(', ')}) × ${formatCOP(segmentFare.fareCop)} · 1 QR único`
                      : `${tr('Tarifa del tramo', 'Segment fare')} (${originStop?.name} → ${destStop?.name})`}
                  </p>
                  <p
                    data-testid="wizard-total-fare"
                    className="font-mono-tabular font-extrabold text-lg text-slate-900 dark:text-white"
                  >
                    {formatCOP(totalFareCop)}
                  </p>
                </div>

                <button
                  type="submit"
                  data-testid="wizard-confirm-purchase-btn"
                  disabled={submitting || selectedSeats.length === 0}
                  className="px-5 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-extrabold min-h-[44px] border border-white/15"
                >
                  {submitting
                    ? tr('Confirmando...', 'Confirming...')
                    : selectedSeats.length > 1
                      ? tr(
                          `Generar 1 QR para ${selectedSeats.length} Sillas`,
                          `Generate 1 QR for ${selectedSeats.length} Seats`
                        )
                      : tr('Confirmar y Generar Código QR', 'Confirm & Generate QR Code')}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {tr(
                    'Al comprar aceptas las políticas operativas del servicio.',
                    'By purchasing you accept the service operational policies.'
                  )}
                </span>
                <button
                  type="button"
                  data-testid="wizard-terms-btn"
                  onClick={() => setTermsOpen(true)}
                  className="inline-flex items-center gap-1 font-bold text-[var(--role-primary)] dark:text-blue-400 hover:underline shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tr('Términos, Condiciones y Políticas de Viaje', 'Terms, Conditions & Travel Policies')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <TermsAndPoliciesModal open={termsOpen} onClose={() => setTermsOpen(false)} />
    </div>
  );
}
