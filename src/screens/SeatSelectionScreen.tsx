import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bus,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Lock,
  Printer,
  RefreshCw,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { TermsAndPoliciesModal } from '../components/TermsAndPoliciesModal';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import { INITIAL_ROUTES } from '../data/seedData';
import { getPaymentMethods, lockBusSeat } from '../services/api';
import type {
  BusSeat,
  CorridorStop,
  DigitalTicket,
  LiveBus,
  MasterRoute,
  PaymentMethod,
  PaymentMethodCode,
} from '../types/viacol';
import { formatCountdownMMSS } from '../utils/fastapiAdapters';
import { calculateSegmentFare } from '../utils/telematicsLogic';
import { formatCOP } from '../utils/transitLogic';
import { formatTicketSeatsSummary } from '../utils/viacolStoreLogic';

interface SeatSelectionScreenProps {
  dispatchId: string;
  stops: CorridorStop[];
  activeRoute?: MasterRoute;
  liveBuses?: LiveBus[];
  onBack: () => void;
  onGoToDispatcher?: () => void;
  onTicketPurchased: (ticket: DigitalTicket) => void;
  onRequireLogin: () => void;
}

const DEFAULT_STOPS: CorridorStop[] = INITIAL_ROUTES[0]?.stops || [];

export function SeatSelectionScreen({
  dispatchId,
  stops: incomingStops,
  activeRoute,
  liveBuses = [],
  onBack,
  onGoToDispatcher,
  onTicketPurchased,
  onRequireLogin,
}: SeatSelectionScreenProps) {
  const { user, isGuest } = useAuth();
  const { tr } = useLanguage();
  const {
    corridorBusItems,
    getSeatMapForBus,
    issueTicket,
    syncWithBackend,
  } = useViaColStore();
  void liveBuses;

  const stops = useMemo(
    () => (Array.isArray(incomingStops) && incomingStops.length >= 2 ? incomingStops : DEFAULT_STOPS),
    [incomingStops]
  );

  const isStaffBoxOffice = user?.role === 'despachador' || user?.role === 'admin';
  const availableBuses = corridorBusItems;

  const [selectedDispatchId, setSelectedDispatchId] = useState<string>(
    () => dispatchId || availableBuses[0]?.dispatch_id || ''
  );

  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [selectedSeats, setSelectedSeats] = useState<number[]>([]);
  const [lockedSeatNumber, setLockedSeatNumber] = useState<number | null>(null);
  const [lockRemainingSec, setLockRemainingSec] = useState<number>(0);
  const [lockingSeat, setLockingSeat] = useState<boolean>(false);
  const [selectedPayment, setSelectedPayment] = useState<PaymentMethodCode>(
    isStaffBoxOffice ? 'efectivo_taquilla' : 'nequi'
  );

  const [passengerName, setPassengerName] = useState(
    user && !isGuest && !isStaffBoxOffice ? user.full_name : ''
  );
  const [passengerDoc, setPassengerDoc] = useState(
    user && !isGuest && !isStaffBoxOffice ? user.document_id || '' : ''
  );
  const [paymentAccount, setPaymentAccount] = useState(
    isStaffBoxOffice
      ? 'TAQUILLA-FACA'
      : user && !isGuest
        ? user.phone || ''
        : ''
  );
  const [originStopId, setOriginStopId] = useState(stops[0]?.id || 'STOP-FACA-01');
  const [destinationStopId, setDestinationStopId] = useState(
    stops[stops.length - 1]?.id || 'STOP-BOG-C13'
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedBoxOfficeTicket, setIssuedBoxOfficeTicket] = useState<DigitalTicket | null>(null);
  const [qrModalClosing, setQrModalClosing] = useState(false);
  const [saleRegisteredBanner, setSaleRegisteredBanner] = useState<string | null>(null);
  const [recentlySoldSeatNumber, setRecentlySoldSeatNumber] = useState<number | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soldSeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      if (soldSeatTimerRef.current) clearTimeout(soldSeatTimerRef.current);
    };
  }, []);

  const fallbackRoute: MasterRoute = activeRoute || {
    ...INITIAL_ROUTES[0],
    stops,
  };

  // Ensure selectedDispatchId always points to an active bus in ViaColStoreContext (defaulting to the first)
  useEffect(() => {
    if (availableBuses.length === 0) return;
    setSelectedDispatchId((prev) => {
      if (prev && availableBuses.some((b) => b.dispatch_id === prev)) return prev;
      if (dispatchId && availableBuses.some((b) => b.dispatch_id === dispatchId)) return dispatchId;
      return availableBuses[0].dispatch_id;
    });
  }, [availableBuses, dispatchId]);

  // Load payment methods & trigger background store sync on mount
  useEffect(() => {
    let active = true;
    void syncWithBackend(activeRoute?.id);
    void getPaymentMethods()
      .then((methodsRes) => {
        if (!active) return;
        setPaymentMethods(methodsRes);
        if (methodsRes.length > 0 && !methodsRes.some((m) => m.code === selectedPayment)) {
          setSelectedPayment(isStaffBoxOffice ? 'efectivo_taquilla' : methodsRes[0].code);
        }
      })
      .catch(() => {
        // Keep defaults
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoute?.id, isStaffBoxOffice]);

  const effectiveDispatchId = selectedDispatchId || availableBuses[0]?.dispatch_id || '';

  // Live 40-seat map synchronously synced with ViaColStoreContext
  const seatMap = useMemo(
    () => (effectiveDispatchId ? getSeatMapForBus(effectiveDispatchId) : null),
    [effectiveDispatchId, getSeatMapForBus]
  );

  // Keep selectedSeats valid if seats become occupied externally or bus changes
  useEffect(() => {
    setLockedSeatNumber(null);
    setLockRemainingSec(0);
    if (!seatMap) {
      setSelectedSeats([]);
      return;
    }
    setSelectedSeats((prev) =>
      prev.filter((num) =>
        seatMap.seats.some((s) => s.seat_number === num && s.status === 'disponible')
      )
    );
  }, [effectiveDispatchId, seatMap]);

  // 5-minute countdown timer for temporary seat lock
  useEffect(() => {
    if (lockRemainingSec <= 0) return;
    const timer = setInterval(() => {
      setLockRemainingSec((prev) => {
        if (prev <= 1) {
          setLockedSeatNumber(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockRemainingSec > 0]);

  const handleSelectAndLockSeat = async (seat: BusSeat) => {
    const isHeldByOther =
      seat.status === 'bloqueado' && seat.seat_number !== lockedSeatNumber;
    if (seat.status === 'ocupada' || isHeldByOther || !effectiveDispatchId) return;

    setError(null);
    const alreadySelected = selectedSeats.includes(seat.seat_number);
    setSelectedSeats((prev) =>
      alreadySelected
        ? prev.filter((n) => n !== seat.seat_number)
        : [...prev, seat.seat_number].sort((a, b) => a - b)
    );

    if (isGuest || alreadySelected) {
      return;
    }

    setLockingSeat(true);
    try {
      const lockRes = await lockBusSeat(effectiveDispatchId, seat.seat_number);
      setLockedSeatNumber(lockRes.seat_number);
      setLockRemainingSec(lockRes.ttl_seconds || 300);
    } catch {
      setLockedSeatNumber(seat.seat_number);
      setLockRemainingSec(300);
    } finally {
      setLockingSeat(false);
    }
  };

  const activePaymentMethod =
    paymentMethods.find((m) => m.code === selectedPayment) || paymentMethods[0];

  const originStop = stops.find((s) => s.id === originStopId) || stops[0];
  const destStop = stops.find((s) => s.id === destinationStopId) || stops[stops.length - 1];
  const segmentFare = calculateSegmentFare(
    originStop,
    destStop,
    seatMap?.fare_cop ?? fallbackRoute.base_fare_cop ?? 8500,
    fallbackRoute.distance_km
  );

  const unitFareCop = segmentFare.fareCop;
  const activeFareCop = unitFareCop * Math.max(1, selectedSeats.length);

  // Organize seats into rows of 4: [A, B | AISLE | C, D]
  const rows: Array<Array<BusSeat>> = [];
  if (seatMap) {
    for (let i = 0; i < seatMap.seats.length; i += 4) {
      rows.push(seatMap.seats.slice(i, i + 4));
    }
  }

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isGuest) {
      onRequireLogin();
      return;
    }
    if (!effectiveDispatchId) {
      setError(tr('Selecciona un bus activo del corredor.', 'Select an active corridor bus.'));
      return;
    }
    if (originStopId === destinationStopId) {
      setError(
        tr(
          'Selecciona un paradero de destino diferente al de abordaje.',
          'Select a destination stop different from the boarding stop.'
        )
      );
      return;
    }
    if (selectedSeats.length === 0) {
      setError(
        tr(
          'Selecciona una o varias sillas disponibles en el mapa del bus.',
          'Select one or more available seats on the bus map.'
        )
      );
      return;
    }
    if (!passengerName.trim() || !passengerDoc.trim()) {
      setError(
        tr(
          'Completa el nombre completo y número de documento del pasajero.',
          'Enter the passenger full name and ID document number.'
        )
      );
      return;
    }
    if (!paymentAccount.trim() && selectedPayment !== 'efectivo_taquilla') {
      setError(
        tr(
          `Ingresa el dato requerido para ${activePaymentMethod?.name || 'el pago'}.`,
          `Enter the required reference for ${activePaymentMethod?.name || 'payment'}.`
        )
      );
      return;
    }

    setSubmitting(true);
    const startedAt = Date.now();
    try {
      const issuedTicket = issueTicket({
        dispatch_id: effectiveDispatchId,
        seat_number: selectedSeats[0],
        seat_numbers: selectedSeats,
        passenger_name: passengerName.trim(),
        passenger_document: passengerDoc.trim(),
        payment_method: selectedPayment,
        payment_account:
          paymentAccount.trim() ||
          (selectedPayment === 'efectivo_taquilla' ? 'TAQUILLA-FACA' : passengerDoc.trim()),
        origin_stop_id: originStop?.id || 'STOP-FACA-01',
        destination_stop_id: destStop?.id || 'STOP-BOG-C13',
        origin_stop: originStop?.name || 'Facatativá Terminal',
        destination_stop: destStop?.name || 'Portal Calle 13',
        fare_cop: unitFareCop * selectedSeats.length,
      });

      setSelectedSeats([]);
      setLockedSeatNumber(null);
      setLockRemainingSec(0);

      if (isStaffBoxOffice) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < 180) {
          await new Promise((resolve) => setTimeout(resolve, 180 - elapsed));
        }
        setQrModalClosing(false);
        setIssuedBoxOfficeTicket(issuedTicket);
        onTicketPurchased(issuedTicket);
      } else {
        onTicketPurchased(issuedTicket);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSellNextTicket = () => {
    if (qrModalClosing) return;
    const soldTicket = issuedBoxOfficeTicket;
    setQrModalClosing(true);

    setTimeout(() => {
      setIssuedBoxOfficeTicket(null);
      setQrModalClosing(false);
      setPassengerName('');
      setPassengerDoc('');
      setError(null);

      if (soldTicket) {
        setSaleRegisteredBanner(
          tr(
            `✓ Venta registrada: ${formatTicketSeatsSummary(soldTicket)} asignadas en 1 QR único.`,
            `✓ Sale registered: ${formatTicketSeatsSummary(soldTicket)} assigned in 1 single QR.`
          )
        );
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = setTimeout(() => {
          setSaleRegisteredBanner(null);
        }, 6000);

        setRecentlySoldSeatNumber(soldTicket.seat_number);
        if (soldSeatTimerRef.current) clearTimeout(soldSeatTimerRef.current);
        soldSeatTimerRef.current = setTimeout(() => {
          setRecentlySoldSeatNumber(null);
        }, 2600);
      }
    }, 180);
  };

  const renderSeatButton = (seat: BusSeat) => {
    const isRecentlySold = recentlySoldSeatNumber === seat.seat_number;
    const isOccupied = seat.status === 'ocupada' || isRecentlySold;
    const isLockedByMe = lockedSeatNumber === seat.seat_number && lockRemainingSec > 0;
    const isBlockedByOther = seat.status === 'bloqueado' && !isLockedByMe;
    const isSelected = selectedSeats.includes(seat.seat_number) && !isRecentlySold;
    const isDisabled = isOccupied || isBlockedByOther;

    return (
      <button
        key={seat.seat_number}
        type="button"
        disabled={isDisabled}
        data-testid={`seat-btn-${seat.seat_number}`}
        data-recently-sold={isRecentlySold ? 'true' : undefined}
        onClick={() => handleSelectAndLockSeat(seat)}
        aria-label={`${tr('Silla', 'Seat')} ${seat.seat_number}, ${seat.position_label}, ${
          isRecentlySold
            ? tr('recién vendida', 'just sold')
            : isOccupied
              ? tr('ocupada', 'occupied')
              : isBlockedByOther
                ? tr('bloqueada temporalmente', 'temporarily held')
                : isSelected
                  ? tr('seleccionada', 'selected')
                  : tr('disponible', 'available')
        }`}
        aria-pressed={isSelected}
        className={`h-12 rounded-xl border flex flex-col items-center justify-center transition-all duration-300 font-mono-tabular ${
          isRecentlySold
            ? 'bg-emerald-600 border-emerald-700 text-white shadow-md ring-2 ring-emerald-300 viacol-seat-sold-flash cursor-not-allowed'
            : isOccupied
              ? 'bg-slate-200/90 dark:bg-slate-800/90 border-slate-300 dark:border-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed'
              : isBlockedByOther
                ? 'bg-amber-100/90 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 cursor-not-allowed'
                : isSelected
                  ? 'bg-[#2563EB] border-[#1D4ED8] text-white shadow-sm ring-2 ring-blue-300/60'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 hover:border-[#2563EB] hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50'
        }`}
      >
        <span className="text-xs font-extrabold leading-none flex items-center gap-0.5">
          {seat.seat_number}
          {(isSelected || isRecentlySold) && <Check className="w-3 h-3" aria-hidden="true" />}
          {isBlockedByOther && <Lock className="w-2.5 h-2.5" aria-hidden="true" />}
        </span>
        <span
          className={`text-[9px] font-semibold mt-0.5 ${
            isRecentlySold || isSelected
              ? 'text-white/90'
              : isBlockedByOther
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-slate-400 dark:text-slate-500'
          }`}
        >
          {isRecentlySold
            ? tr('VENDIDA', 'SOLD')
            : isOccupied
              ? '✕'
              : isBlockedByOther
                ? tr('BLOQ', 'HELD')
                : isLockedByMe
                  ? tr('RESERVA', 'LOCKED')
                  : isSelected
                    ? tr('TU SILLA', 'YOURS')
                    : seat.code}
        </span>
      </button>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Sub-header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            data-testid="seat-screen-back-btn"
            onClick={onBack}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label={tr('Volver al mapa del corredor', 'Back to corridor map')}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-extrabold text-slate-900 dark:text-white truncate">
              {isStaffBoxOffice
                ? tr('Venta Taquilla · Selección de Silla', 'Box Office · Seat Selection')
                : tr('Selección de Silla', 'Seat Selection')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {tr(
                'Corredor Calle 13 Occidente · Reserva garantizada con bloqueo temporal de 5 min',
                'Calle 13 West Corridor · Guaranteed seat with 5-min temporary hold'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void syncWithBackend(activeRoute?.id)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 min-h-[40px] shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{tr('Actualizar sillas', 'Refresh seats')}</span>
        </button>
      </div>

      {/* Active Bus Selector Bar fed directly by ViaColStoreContext */}
      <div className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-3">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center gap-2.5">
          <label
            htmlFor="seat-screen-bus-select"
            className="text-xs font-bold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5 shrink-0"
          >
            <Bus className="w-4 h-4 text-[var(--role-primary)]" aria-hidden="true" />
            {tr('Bus activo:', 'Active bus:')}
          </label>
          <select
            id="seat-screen-bus-select"
            data-testid="seat-screen-bus-select"
            value={effectiveDispatchId}
            onChange={(e) => setSelectedDispatchId(e.target.value)}
            className="flex-1 max-w-xl px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
          >
            {availableBuses.map((bus) => (
              <option key={bus.dispatch_id} value={bus.dispatch_id}>
                {bus.plate} · {bus.company} · {tr('Salida', 'Dep.')} {bus.departure_time} · {bus.available_seats}/{bus.total_seats} {tr('libres', 'free')}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!seatMap ? (
        <div className="p-8 pb-28 max-w-2xl mx-auto w-full" data-testid="seat-screen-empty-state">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
            <AlertCircle className="w-9 h-9 text-amber-500 mx-auto" aria-hidden="true" />
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {isStaffBoxOffice && onGoToDispatcher && (
                <button
                  type="button"
                  data-testid="seat-screen-go-dispatcher-btn"
                  onClick={onGoToDispatcher}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-extrabold min-h-[42px] shadow-xs transition-colors"
                >
                  <Bus className="w-4 h-4" aria-hidden="true" />
                  <span>{tr('Ir a Despacho Rutas', 'Go to Route Dispatch')}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                data-testid="seat-screen-refresh-btn"
                onClick={() => void syncWithBackend(activeRoute?.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold min-h-[42px] transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tr('Actualizar', 'Refresh')}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-6xl w-full mx-auto px-4 lg:px-8 py-5 pb-28 space-y-5">
          {/* Bus Summary Header Banner */}
          <section className="rounded-2xl bg-[var(--role-primary)] text-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border border-white/15">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-display font-extrabold text-lg">
                  {seatMap.company}
                  {seatMap.internal_number && seatMap.internal_number !== '#000'
                    ? ` ${seatMap.internal_number}`
                    : ''}
                </span>
                <span className="text-xs font-semibold text-white/80">
                  {tr('Placa', 'Plate')} {seatMap.plate} · {seatMap.line_name}
                </span>
              </div>
              <p className="text-xs text-white/85 font-mono-tabular">
                {seatMap.departure_time} {originStop?.name} → {seatMap.arrival_time}{' '}
                {destStop?.name}
              </p>
            </div>

            <div className="flex items-center sm:flex-col sm:items-end justify-between gap-1 border-t sm:border-t-0 border-white/15 pt-3 sm:pt-0">
              <span className="text-xs font-semibold text-white/80">
                {seatMap.available_seats} {tr('sillas libres de', 'available seats of')} {seatMap.total_seats}
              </span>
              <span className="font-mono-tabular font-extrabold text-xl">
                {formatCOP(activeFareCop)}
              </span>
            </div>
          </section>

          {/* 6-second Green Confirmation Banner after Venta Taquilla modal closes */}
          {saleRegisteredBanner && (
            <div
              role="status"
              data-testid="taquilla-sale-registered-banner"
              className="px-4 py-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-700 flex items-center justify-between gap-3 text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-200 shadow-xs viacol-banner-slide-in"
            >
              <div className="flex items-start gap-2.5">
                {!saleRegisteredBanner.startsWith('✓') && (
                  <CheckCircle2 className="w-5 h-5 text-[#16A34A] dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{saleRegisteredBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setSaleRegisteredBanner(null)}
                aria-label={tr('Cerrar aviso', 'Dismiss notice')}
                className="w-7 h-7 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 flex items-center justify-center shrink-0 text-emerald-700 dark:text-emerald-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 5-Minute Temporary Seat Lock Countdown Banner */}
          {lockedSeatNumber && lockRemainingSec > 0 && (
            <div
              role="status"
              data-testid="seat-lock-countdown"
              className="px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 text-amber-950 dark:text-amber-100 font-semibold">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  {tr(
                    `Silla #${lockedSeatNumber} bloqueada temporalmente para ti. Completa el pago antes de que expire el contador.`,
                    `Seat #${lockedSeatNumber} is temporarily held for you. Complete payment before the timer expires.`
                  )}
                </span>
              </div>
              <span className="px-3 py-1 rounded-lg bg-amber-600 text-white font-mono-tabular font-extrabold text-sm">
                {formatCountdownMMSS(lockRemainingSec)}
              </span>
            </div>
          )}

          {/* 2-Column Split on Desktop: Bus Floorplan (left) + Passenger & Payment Checkout (right) */}
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Bus Interior Seat Map */}
            <section
              className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5"
              aria-label={tr('Mapa de asientos del vehículo', 'Vehicle seat map')}
            >
              {/* 4-State Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-md border border-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 inline-block" />
                  {tr('Libre', 'Free')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-md bg-[#2563EB] inline-block" />
                  {tr('Seleccionada', 'Selected')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-md border border-amber-400 bg-amber-100 dark:bg-amber-950/70 inline-block" />
                  {tr('Bloqueada', 'Held')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-md bg-slate-200 dark:bg-slate-700 inline-block" />
                  {tr('Ocupada', 'Occupied')}
                </span>
              </div>

              {/* Cabin Front Header */}
              <div className="mt-4 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Bus className="w-4 h-4 text-[var(--role-soft-text)] dark:text-slate-200" aria-hidden="true" />
                  {tr('Cabina Conductor', 'Driver Cabin')}
                </span>
                <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 text-[var(--role-soft-text)] dark:text-slate-200 border border-[var(--role-border)] dark:border-slate-700">
                  {tr('ACCESO', 'DOOR')}
                </span>
              </div>

              {/* Column Labels */}
              <div className="grid grid-cols-5 gap-2 text-center text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mt-4 mb-2">
                <span>{tr('Ventana A', 'Window A')}</span>
                <span>{tr('Pasillo B', 'Aisle B')}</span>
                <span>{tr('Pasillo', 'Aisle')}</span>
                <span>{tr('Pasillo C', 'Aisle C')}</span>
                <span>{tr('Ventana D', 'Window D')}</span>
              </div>

              {/* Seat Rows */}
              <div className="space-y-2">
                {rows.map((rowSeats, rowIndex) => (
                  <div key={rowIndex} className="grid grid-cols-5 gap-2 items-center">
                    {rowSeats.slice(0, 2).map((seat) => renderSeatButton(seat))}

                    <div
                      className="flex items-center justify-center text-[10px] text-slate-300 dark:text-slate-600 font-mono-tabular select-none"
                      aria-hidden="true"
                    >
                      |
                    </div>

                    {rowSeats.slice(2, 4).map((seat) => renderSeatButton(seat))}
                  </div>
                ))}
              </div>

              <div className="mt-4 py-2 text-center rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-[11px] font-bold tracking-wider uppercase text-slate-400 dark:text-slate-500">
                {tr('Sector Trasero · Zona Equipaje', 'Rear Section · Luggage Zone')}
              </div>
            </section>

            {/* Right Column: Passenger Data + Payment Methods + Checkout CTA */}
            <form
              onSubmit={handleCheckout}
              className="lg:col-span-6 space-y-5"
              noValidate
            >
              {/* Passenger Information */}
              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <User className="w-4 h-4 text-[var(--role-soft-text)] dark:text-slate-200" aria-hidden="true" />
                    {tr('Datos del Pasajero Titular', 'Passenger Details')}
                  </h2>
                  {isGuest && (
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      {tr('Requiere inicio de sesión', 'Sign-in required')}
                    </span>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="pax-name"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Nombre Completo', 'Full Name')}
                    </label>
                    <input
                      id="pax-name"
                      type="text"
                      value={passengerName}
                      onChange={(e) => setPassengerName(e.target.value)}
                      placeholder={tr('Nombre y apellido', 'First and last name')}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pax-doc"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Cédula / Documento', 'ID / Document')}
                    </label>
                    <input
                      id="pax-doc"
                      type="text"
                      value={passengerDoc}
                      onChange={(e) => setPassengerDoc(e.target.value)}
                      placeholder={tr('Ej. 1020485912', 'e.g. 1020485912')}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono-tabular focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="pax-origin"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Paradero de Origen', 'Origin Stop')}
                    </label>
                    <select
                      id="pax-origin"
                      value={originStopId}
                      onChange={(e) => setOriginStopId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    >
                      {stops.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="pax-dest"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Paradero de Destino', 'Destination Stop')}
                    </label>
                    <select
                      id="pax-dest"
                      value={destinationStopId}
                      onChange={(e) => setDestinationStopId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    >
                      {stops.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              {/* Payment Methods */}
              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[var(--role-soft-text)] dark:text-slate-200" aria-hidden="true" />
                    {tr('Medio de Pago', 'Payment Method')}
                  </h2>
                  <span className="text-xs font-semibold text-[#16A34A] dark:text-emerald-400 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    {tr('Transacción Segura', 'Secure Transaction')}
                  </span>
                </div>

                <div
                  className="grid grid-cols-2 sm:grid-cols-3 gap-2"
                  role="radiogroup"
                  aria-label={tr('Métodos de pago', 'Payment methods')}
                >
                  {paymentMethods.map((method) => {
                    const isSelected = selectedPayment === method.code;
                    return (
                      <button
                        key={method.code}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setSelectedPayment(method.code)}
                        className={`p-3 rounded-xl border text-left transition-all min-h-[54px] ${
                          isSelected
                            ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800 border-[var(--role-primary)] dark:border-slate-500 text-[var(--role-soft-text)] dark:text-white'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold truncate">{method.name}</span>
                          {method.badge && (
                            <span className="text-[10px] font-bold text-[#16A34A] dark:text-emerald-400">
                              {method.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {method.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {activePaymentMethod && (
                  <div>
                    <label
                      htmlFor="pax-payment-account"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {activePaymentMethod.input_label}
                    </label>
                    <input
                      id="pax-payment-account"
                      type="text"
                      value={paymentAccount}
                      onChange={(e) => setPaymentAccount(e.target.value)}
                      placeholder={activePaymentMethod.input_placeholder}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono-tabular focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                )}
              </section>

              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {/* Confirmation Bar & Primary Pay CTA */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      {selectedSeats.length > 1
                        ? tr(`Sillas seleccionadas (${selectedSeats.length}) · 1 QR único`, `Selected seats (${selectedSeats.length}) · 1 single QR`)
                        : tr('Sillas seleccionadas', 'Selected seats')}
                    </p>
                    <p
                      data-testid="seat-screen-selected-summary"
                      className="font-display font-extrabold text-base text-slate-900 dark:text-white font-mono-tabular"
                    >
                      {selectedSeats.length === 0
                        ? tr('Toca 1 o más sillas libres', 'Tap 1 or more free seats')
                        : selectedSeats.length === 1
                          ? `Silla #${selectedSeats[0]}`
                          : `Sillas: ${selectedSeats.join(', ')}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      {selectedSeats.length > 1
                        ? `${selectedSeats.length} × ${formatCOP(unitFareCop)}`
                        : tr('Total a Pagar', 'Total Due')}
                    </p>
                    <p className="font-mono-tabular font-extrabold text-xl text-slate-900 dark:text-white">
                      {formatCOP(activeFareCop)}
                    </p>
                  </div>
                </div>

                <button
                  type="submit"
                  data-testid="seat-checkout-submit-btn"
                  disabled={submitting || lockingSeat || selectedSeats.length === 0 || seatMap.is_full}
                  className="w-full py-3.5 px-5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm min-h-[50px] border border-white/15"
                >
                  <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {submitting
                      ? tr('Emitiendo tiquete QR...', 'Issuing QR ticket...')
                      : lockingSeat
                        ? tr('Bloqueando silla...', 'Holding seat...')
                        : isGuest
                          ? tr('Iniciar Sesión para Pagar', 'Sign In to Pay')
                          : selectedSeats.length > 1
                            ? `${tr(`Pagar ${selectedSeats.length} Sillas (1 QR)`, `Pay ${selectedSeats.length} Seats (1 QR)`)} · ${formatCOP(activeFareCop)}`
                            : `${tr('Pagar Tiquete', 'Pay Ticket')} ${formatCOP(activeFareCop)}`}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
                <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
                  {tr(
                    'Tiquete digital con código QR emitido al instante · Aceptado en torniquetes y abordaje en corredor.',
                    'Instant digital QR ticket · Accepted at terminal turnstiles and corridor boarding.'
                  )}
                </p>
                <div className="flex justify-center pt-0.5">
                  <button
                    type="button"
                    data-testid="seats-terms-btn"
                    onClick={() => setTermsOpen(true)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--role-primary)] dark:text-blue-400 hover:underline"
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tr('Términos, Condiciones y Políticas de Viaje', 'Terms, Conditions & Travel Policies')}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
          <TermsAndPoliciesModal open={termsOpen} onClose={() => setTermsOpen(false)} />
        </div>
      )}

      {/* Issued Box Office QR Ticket Modal (keeps staff inside Venta Taquilla without redirecting) */}
      {issuedBoxOfficeTicket && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 transition-opacity duration-200 ${
            qrModalClosing ? 'opacity-0' : 'opacity-100'
          }`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="taquilla-qr-modal-title"
          data-testid="taquilla-qr-issued-modal"
        >
          <div
            className={`w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden transition-all duration-200 ${
              qrModalClosing ? 'opacity-0 scale-95' : 'viacol-fade-scale-in'
            }`}
          >
            <div className="bg-[var(--role-primary)] text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-6 h-6 shrink-0 text-emerald-300 viacol-check-pop" aria-hidden="true" />
                <div>
                  <h2 id="taquilla-qr-modal-title" className="font-display text-base font-extrabold">
                    {tr('Tiquete QR Emitido', 'QR Ticket Issued')}
                  </h2>
                  <p className="text-xs text-white/85 font-mono-tabular">
                    {issuedBoxOfficeTicket.ticket_code} · ID {issuedBoxOfficeTicket.id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSellNextTicket}
                aria-label={tr('Cerrar modal de tiquete', 'Close ticket modal')}
                className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
                  <QRCodeSVG
                    value={issuedBoxOfficeTicket.qr_payload || issuedBoxOfficeTicket.ticket_code}
                    size={164}
                    level="M"
                    includeMargin={false}
                  />
                </div>
                <p className="mt-2.5 font-mono-tabular text-sm font-extrabold text-slate-900 dark:text-white tracking-wider">
                  {issuedBoxOfficeTicket.ticket_code}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Presentar este código QR al abordar', 'Present this QR code upon boarding')}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Pasajero', 'Passenger')}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {issuedBoxOfficeTicket.passenger_name}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Documento', 'Document')}
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900 dark:text-white text-right">
                    {issuedBoxOfficeTicket.passenger_document}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Bus y Sillas', 'Bus & Seats')}
                  </span>
                  <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white text-right">
                    {issuedBoxOfficeTicket.plate} · {formatTicketSeatsSummary(issuedBoxOfficeTicket)}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Trayecto', 'Route')}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {issuedBoxOfficeTicket.origin_terminal} → {issuedBoxOfficeTicket.destination_terminal}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {tr('Medio de pago', 'Payment method')}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {issuedBoxOfficeTicket.payment_method_label}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-slate-800/40">
                  <span className="text-slate-600 dark:text-slate-300 font-bold">
                    {tr('Valor pagado', 'Amount paid')}
                  </span>
                  <span className="font-mono-tabular text-sm font-extrabold text-[#16A34A] dark:text-emerald-400">
                    {formatCOP(issuedBoxOfficeTicket.fare_cop)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  data-testid="taquilla-print-ticket-btn"
                  onClick={() => window.print()}
                  className="py-3 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[44px] transition-colors"
                >
                  <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{tr('Imprimir / Guardar Tiquete', 'Print / Save Ticket')}</span>
                </button>
                <button
                  type="button"
                  data-testid="taquilla-sell-next-btn"
                  onClick={handleSellNextTicket}
                  className="py-3 px-4 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[44px] transition-colors shadow-sm"
                >
                  <span>{tr('Vender Siguiente Tiquete', 'Sell Next Ticket')}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
