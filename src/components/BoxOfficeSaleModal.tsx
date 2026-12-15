import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bus,
  Check,
  CheckCircle2,
  CreditCard,
  MapPin,
  RefreshCw,
  Ticket,
  User,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLanguage } from '../context/LanguageContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import type {
  BusSeat,
  DigitalTicket,
  DispatchRecord,
  LiveBus,
  MasterRoute,
  PaymentMethodCode,
} from '../types/viacol';
import { calculateSegmentFare } from '../utils/telematicsLogic';
import { formatCOP } from '../utils/transitLogic';

interface BoxOfficeSaleModalProps {
  open: boolean;
  onClose: () => void;
  activeDispatches: DispatchRecord[];
  liveBuses: LiveBus[];
  activeRoute: MasterRoute;
  onSaleCompleted: (ticket: DigitalTicket) => void;
}

const DEFAULT_STOPS = [
  { id: 'STOP-FACA-01', name: 'Facatativá Terminal', municipality: 'Facatativá', order: 1, km_from_start: 0 },
  { id: 'STOP-CART-01', name: 'Cartagenita', municipality: 'Facatativá', order: 2, km_from_start: 4.4 },
  { id: 'STOP-MADR-01', name: 'Madrid Parque', municipality: 'Madrid', order: 3, km_from_start: 13.8 },
  { id: 'STOP-MOSQ-01', name: 'Mosquera Glorieta', municipality: 'Mosquera', order: 4, km_from_start: 18.4 },
  { id: 'STOP-CORZ-01', name: 'El Corzo', municipality: 'Madrid / Mosquera', order: 5, km_from_start: 21.1 },
  { id: 'STOP-BOG-C13', name: 'Portal Calle 13', municipality: 'Bogotá D.C.', order: 6, km_from_start: 34.5 },
];

export function BoxOfficeSaleModal({
  open,
  onClose,
  activeDispatches: _activeDispatches,
  liveBuses: _liveBuses,
  activeRoute,
  onSaleCompleted,
}: BoxOfficeSaleModalProps) {
  const { tr } = useLanguage();
  const {
    corridorBusItems,
    getSeatMapForBus,
    issueTicket,
    syncWithBackend,
    syncing: refreshingDispatches,
  } = useViaColStore();

  const stops = useMemo(
    () =>
      Array.isArray(activeRoute?.stops) && activeRoute.stops.length >= 2
        ? activeRoute.stops
        : DEFAULT_STOPS,
    [activeRoute]
  );

  const busOptions = corridorBusItems;

  const handleRefreshDispatches = () => {
    void syncWithBackend(activeRoute?.id);
  };

  const [selectedDispatchId, setSelectedDispatchId] = useState<string>('');
  const [originStopId, setOriginStopId] = useState<string>(stops[0]?.id || 'STOP-FACA-01');
  const [destinationStopId, setDestinationStopId] = useState<string>(
    stops[stops.length - 1]?.id || 'STOP-BOG-C13'
  );
  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const [passengerName, setPassengerName] = useState('');
  const [passengerDoc, setPassengerDoc] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>('efectivo_taquilla');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedTicket, setIssuedTicket] = useState<DigitalTicket | null>(null);
  const loadingSeats = false;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setIssuedTicket(null);
    setOriginStopId(stops[0]?.id || 'STOP-FACA-01');
    setDestinationStopId(stops[stops.length - 1]?.id || 'STOP-BOG-C13');
    if (!selectedDispatchId || !busOptions.some((b) => b.dispatch_id === selectedDispatchId)) {
      setSelectedDispatchId(busOptions[0]?.dispatch_id || '');
    }
  }, [open, busOptions, selectedDispatchId, stops]);

  const effectiveDispatchId = selectedDispatchId || busOptions[0]?.dispatch_id || '';
  const seatMap = useMemo(
    () => (effectiveDispatchId ? getSeatMapForBus(effectiveDispatchId) : null),
    [effectiveDispatchId, getSeatMapForBus]
  );

  useEffect(() => {
    if (!seatMap) {
      setSelectedSeat(null);
      return;
    }
    setSelectedSeat((prev) => {
      if (prev && seatMap.seats.some((s) => s.seat_number === prev && s.status === 'disponible')) {
        return prev;
      }
      const firstFree = seatMap.seats.find((s) => s.status === 'disponible');
      return firstFree?.seat_number ?? null;
    });
  }, [seatMap]);

  if (!open) return null;

  const originStop = stops.find((s) => s.id === originStopId) || stops[0];
  const destStop = stops.find((s) => s.id === destinationStopId) || stops[stops.length - 1];
  const segmentFare = calculateSegmentFare(
    originStop,
    destStop,
    seatMap?.fare_cop ?? activeRoute?.base_fare_cop ?? 8500
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!effectiveDispatchId) {
      setError(tr('Selecciona un bus activo para emitir el tiquete.', 'Select an active bus to issue the ticket.'));
      return;
    }
    if (originStopId === destinationStopId) {
      setError(
        tr(
          'Selecciona un paradero de destino diferente al origen.',
          'Select a destination stop different from the origin.'
        )
      );
      return;
    }
    if (!selectedSeat) {
      setError(tr('Selecciona una silla libre en el mapa del vehículo.', 'Select an available seat on the vehicle map.'));
      return;
    }
    if (!passengerName.trim() || !passengerDoc.trim()) {
      setError(
        tr(
          'Ingresa el nombre completo y el documento del pasajero.',
          'Enter the passenger full name and ID document.'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const ticket = issueTicket({
        dispatch_id: effectiveDispatchId,
        seat_number: selectedSeat,
        passenger_name: passengerName.trim(),
        passenger_document: passengerDoc.trim(),
        payment_method: paymentMethod,
        payment_account: paymentMethod === 'efectivo_taquilla' ? 'TAQUILLA-FACA' : passengerDoc.trim(),
        origin_stop_id: originStop?.id || 'STOP-FACA-01',
        destination_stop_id: destStop?.id || 'STOP-BOG-C13',
        origin_stop: originStop?.name || 'Facatativá Terminal',
        destination_stop: destStop?.name || 'Portal Calle 13',
        fare_cop: segmentFare.fareCop,
      });
      setIssuedTicket(ticket);
      onSaleCompleted(ticket);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSellAnother = () => {
    setIssuedTicket(null);
    setPassengerName('');
    setPassengerDoc('');
    setError(null);
  };

  const renderSeat = (seat: BusSeat) => {
    const isOccupied = seat.status === 'ocupada' || seat.status === 'bloqueado';
    const isSelected = selectedSeat === seat.seat_number;
    return (
      <button
        key={seat.seat_number}
        type="button"
        disabled={isOccupied}
        onClick={() => setSelectedSeat(seat.seat_number)}
        data-testid={`taquilla-seat-${seat.seat_number}`}
        className={`h-9 rounded-lg border text-[11px] font-mono-tabular font-extrabold flex items-center justify-center gap-0.5 transition-colors ${
          isOccupied
            ? 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-400 cursor-not-allowed'
            : isSelected
              ? 'bg-[#2563EB] border-[#1D4ED8] text-white shadow-xs'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 hover:border-[#2563EB]'
        }`}
      >
        <span>{seat.seat_number}</span>
        {isSelected && <Check className="w-3 h-3" aria-hidden="true" />}
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="box-office-modal-title"
      data-testid="box-office-sale-modal"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-[var(--role-primary)] text-white px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Ticket className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="box-office-modal-title" className="font-display text-lg font-extrabold truncate">
                {tr('Venta Rápida en Taquilla', 'Quick Box Office Sale')}
              </h2>
              <p className="text-xs text-white/80 truncate">
                {tr(
                  'Emisión inmediata de tiquete QR con asignación de silla en vivo',
                  'Instant QR ticket issuance with live seat assignment'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Cerrar modal de venta en taquilla', 'Close box office modal')}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 max-h-[82vh] overflow-y-auto">
          {issuedTicket ? (
            <div className="space-y-4 text-center" data-testid="taquilla-ticket-issued">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                {tr('Tiquete emitido exitosamente en Taquilla', 'Ticket issued successfully at Box Office')}
              </div>

              <div className="max-w-sm mx-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-5 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono-tabular font-extrabold text-[var(--role-soft-text)] dark:text-emerald-300">
                    {issuedTicket.ticket_code}
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-700 dark:text-slate-200">
                    {formatCOP(issuedTicket.fare_cop)}
                  </span>
                </div>

                <div className="bg-white p-3 rounded-xl inline-block border border-slate-200">
                  <QRCodeSVG value={issuedTicket.qr_payload} size={148} />
                </div>

                <div className="text-left text-xs space-y-1 text-slate-700 dark:text-slate-300 border-t border-slate-200 dark:border-slate-700 pt-3">
                  <p>
                    <strong>{tr('Pasajero:', 'Passenger:')}</strong> {issuedTicket.passenger_name} ({issuedTicket.passenger_document})
                  </p>
                  <p>
                    <strong>{tr('Bus / Silla:', 'Bus / Seat:')}</strong> {issuedTicket.plate} · {tr('Silla', 'Seat')} #{issuedTicket.seat_number}
                  </p>
                  <p>
                    <strong>{tr('Ruta:', 'Route:')}</strong> {issuedTicket.origin} → {issuedTicket.destination}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleSellAnother}
                  className="px-4 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-bold min-h-[42px]"
                >
                  {tr('Emitir Otro Tiquete', 'Issue Another Ticket')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[42px]"
                >
                  {tr('Cerrar Taquilla', 'Close Box Office')}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* Active Bus Selector */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="taquilla-bus"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                  >
                    <Bus className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                    {tr('Bus Activo del Corredor', 'Active Corridor Bus')}
                  </label>
                  <button
                    type="button"
                    onClick={handleRefreshDispatches}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--role-soft-text)] dark:text-emerald-300 hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    {tr('Refrescar sillas', 'Refresh seats')}
                  </button>
                </div>
                <select
                  id="taquilla-bus"
                  value={selectedDispatchId}
                  onChange={(e) => setSelectedDispatchId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                >
                  {busOptions.length === 0 ? (
                    <option value="">{tr('Sin buses activos disponibles', 'No active buses available')}</option>
                  ) : (
                    busOptions.map((opt) => (
                      <option key={opt.dispatch_id} value={opt.dispatch_id}>
                        {opt.plate} ({opt.internal_number}) · {tr('Salida', 'Dep.')} {opt.departure_time} · {opt.status_label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Mandatory Origin & Destination Stops for FastAPI */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="taquilla-origin"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                      {tr('Paradero de Origen *', 'Origin Stop *')}
                    </span>
                  </label>
                  <select
                    id="taquilla-origin"
                    data-testid="taquilla-origin-select"
                    value={originStopId}
                    onChange={(e) => setOriginStopId(e.target.value)}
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
                    htmlFor="taquilla-dest"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#DC2626]" aria-hidden="true" />
                      {tr('Paradero de Destino *', 'Destination Stop *')}
                    </span>
                  </label>
                  <select
                    id="taquilla-dest"
                    data-testid="taquilla-dest-select"
                    value={destinationStopId}
                    onChange={(e) => setDestinationStopId(e.target.value)}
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

              {/* Seat Selector Grid */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {tr('Seleccionar Silla Libre', 'Select Available Seat')}
                    {selectedSeat ? ` — ${tr('Elegida', 'Selected')}: #${selectedSeat}` : ''}
                  </span>
                  <span className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
                    {seatMap
                      ? `${seatMap.available_seats}/${seatMap.total_seats} ${tr('libres', 'free')}`
                      : '—'}
                  </span>
                </div>

                {loadingSeats ? (
                  <div className="grid grid-cols-8 gap-1.5">
                    {Array.from({ length: 16 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-9 rounded-lg bg-slate-200 dark:bg-slate-700 animate-pulse"
                      />
                    ))}
                  </div>
                ) : seatMap && seatMap.seats.length > 0 ? (
                  <div className="grid grid-cols-8 sm:grid-cols-10 gap-1.5 max-h-44 overflow-y-auto pr-1">
                    {seatMap.seats.map((seat) => renderSeat(seat))}
                  </div>
                ) : busOptions.length === 0 ? (
                  <div className="py-4 text-center space-y-2.5">
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {tr(
                        'No hay buses despachados activos en este momento',
                        'No active dispatched buses at this time'
                      )}
                    </p>
                    <button
                      type="button"
                      data-testid="taquilla-refresh-dispatches-btn"
                      onClick={() => void handleRefreshDispatches()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--role-primary)] text-white text-xs font-bold"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshingDispatches ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{tr('Actualizar', 'Refresh')}</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'No se encontraron sillas disponibles para el bus seleccionado.',
                      'No available seats found for the selected bus.'
                    )}
                  </p>
                )}
              </div>

              {/* Passenger Info */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="taquilla-pax-name"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Nombre del Pasajero *', 'Passenger Name *')}
                    </span>
                  </label>
                  <input
                    id="taquilla-pax-name"
                    data-testid="taquilla-pax-name"
                    type="text"
                    value={passengerName}
                    onChange={(e) => setPassengerName(e.target.value)}
                    placeholder={tr('Ej. María Fernanda Torres', 'e.g. Maria Fernanda Torres')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="taquilla-pax-doc"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Cédula / Documento *', 'ID / Document *')}
                  </label>
                  <input
                    id="taquilla-pax-doc"
                    data-testid="taquilla-pax-doc"
                    type="text"
                    value={passengerDoc}
                    onChange={(e) => setPassengerDoc(e.target.value)}
                    placeholder={tr('Ej. 1070945123', 'e.g. 1070945123')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono-tabular text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    required
                  />
                </div>
              </div>

              {/* Payment Method */}
              <div>
                <label
                  htmlFor="taquilla-payment"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  <span className="inline-flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                    {tr('Medio de Pago en Taquilla', 'Box Office Payment Method')}
                  </span>
                </label>
                <select
                  id="taquilla-payment"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodCode)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                >
                  <option value="efectivo_taquilla">{tr('Efectivo en Taquilla', 'Cash at Box Office')}</option>
                  <option value="nequi">Nequi</option>
                  <option value="daviplata">DaviPlata</option>
                  <option value="tarjeta_credito">{tr('Datáfono / Tarjeta', 'Card Terminal')}</option>
                  <option value="pse">PSE</option>
                </select>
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
                    {tr('Tarifa del tramo', 'Segment fare')} ({originStop?.name} → {destStop?.name})
                  </p>
                  <p className="font-mono-tabular font-extrabold text-lg text-slate-900 dark:text-white">
                    {formatCOP(segmentFare.fareCop)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
                  >
                    {tr('Cancelar', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    data-testid="taquilla-submit-btn"
                    disabled={submitting || !selectedSeat || !selectedDispatchId}
                    className="px-5 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-extrabold min-h-[44px] border border-white/15"
                  >
                    {submitting
                      ? tr('Emitiendo...', 'Issuing...')
                      : tr('Emitir Tiquete QR', 'Issue QR Ticket')}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
