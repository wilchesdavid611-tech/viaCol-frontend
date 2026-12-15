import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bus,
  CheckCircle2,
  Clock,
  LogIn,
  RefreshCw,
  Ticket as TicketIcon,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { DigitalTicket, DispatchRecord, SeatMapResponse } from '../types/viacol';
import { extractTicketDepartureTime } from '../utils/rescheduleLogic';

export type RescheduleMessageCard =
  | {
      type: 'login_required';
    }
  | {
      type: 'active_tickets';
      corridorName: string;
      tickets: DigitalTicket[];
      alreadyRescheduledCount: number;
    }
  | {
      type: 'available_buses';
      ticket: DigitalTicket;
      corridorName: string;
      dispatches: DispatchRecord[];
      selectedDispatchId?: string;
    }
  | {
      type: 'seat_selector';
      ticket: DigitalTicket;
      targetDispatch: DispatchRecord;
      seatMap: SeatMapResponse;
      selectedSeatNumber?: number;
    }
  | {
      type: 'confirm_summary';
      ticket: DigitalTicket;
      targetDispatch: DispatchRecord;
      selectedSeatNumber: number;
      selectedSeatLabel: string;
      submitting?: boolean;
      confirmed?: boolean;
      error?: string | null;
    }
  | {
      type: 'reschedule_success';
      updatedTicket: DigitalTicket;
      previousPlate: string;
      previousSeat: number;
      previousTime: string;
    };

interface ChatRescheduleCardProps {
  card: RescheduleMessageCard;
  disabled?: boolean;
  onRequireLogin?: () => void;
  onViewNextBuses: (ticket: DigitalTicket) => void;
  onSelectBus: (ticket: DigitalTicket, dispatch: DispatchRecord) => void;
  onSelectSeat: (
    ticket: DigitalTicket,
    dispatch: DispatchRecord,
    seatNumber: number,
    seatLabel: string
  ) => void;
  onConfirmReschedule: (
    ticket: DigitalTicket,
    dispatch: DispatchRecord,
    seatNumber: number
  ) => void;
  onOpenTickets?: (ticketId: string) => void;
}

export function ChatRescheduleCard({
  card,
  disabled = false,
  onRequireLogin,
  onViewNextBuses,
  onSelectBus,
  onSelectSeat,
  onConfirmReschedule,
  onOpenTickets,
}: ChatRescheduleCardProps) {
  // STEP 1A: Login required card
  if (card.type === 'login_required') {
    return (
      <div
        data-testid="reschedule-login-card"
        className="mt-2.5 rounded-xl border border-[var(--role-border)] dark:border-slate-600 bg-[var(--role-soft-bg)] dark:bg-slate-900/80 p-3 space-y-2.5"
      >
        <p className="text-xs font-medium text-slate-700 dark:text-slate-200 leading-relaxed">
          Para consultar tus tiquetes vigentes y cambiar tu viaje sin costo adicional necesitas
          iniciar sesión con tu cuenta ViaCol.
        </p>
        <button
          type="button"
          onClick={() => onRequireLogin?.()}
          data-testid="reschedule-login-btn"
          className="w-full py-2.5 px-3.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-display font-bold flex items-center justify-center gap-2 transition-colors min-h-[42px]"
        >
          <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Iniciar Sesión para Reprogramar</span>
        </button>
      </div>
    );
  }

  // STEP 1B: Active ticket card(s) inside chat
  if (card.type === 'active_tickets') {
    return (
      <div data-testid="reschedule-ticket-list" className="mt-2.5 space-y-2.5">
        {card.tickets.map((ticket) => {
          const originalTime = extractTicketDepartureTime(ticket);
          const corridorLabel =
            ticket.corridor_name || `${ticket.origin} → ${ticket.destination}`;
          return (
            <div
              key={ticket.ticket_code}
              data-testid={`reschedule-ticket-card-${ticket.ticket_code}`}
              className="rounded-xl border border-[var(--role-border)] dark:border-slate-600 bg-[var(--role-soft-bg)]/70 dark:bg-slate-900/90 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[var(--role-soft-text)] dark:text-slate-100">
                  <TicketIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="font-mono-tabular font-extrabold text-xs">
                    {ticket.ticket_code}
                  </span>
                </div>
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  Vigente sin abordar
                </span>
              </div>

              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Corredor</p>
                <p className="font-display font-bold text-xs text-slate-900 dark:text-white leading-snug">
                  {corridorLabel}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--role-border)]/70 dark:border-slate-700 text-xs">
                <div>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    Bus perdido
                  </span>
                  <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                    {ticket.plate}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    Hora original
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-800 dark:text-slate-200">
                    {originalTime}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    Silla actual
                  </span>
                  <span className="font-mono-tabular font-extrabold text-[var(--role-soft-text)] dark:text-sky-300">
                    #{ticket.seat_number}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={() => onViewNextBuses(ticket)}
                data-testid={`reschedule-view-buses-btn-${ticket.ticket_code}`}
                className="w-full py-2.5 px-3 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:opacity-50 text-white text-xs font-display font-bold flex items-center justify-center gap-1.5 transition-colors min-h-[40px]"
              >
                <Bus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Ver siguientes buses disponibles</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          );
        })}

        {card.alreadyRescheduledCount > 0 && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
            Nota: {card.alreadyRescheduledCount} tiquete(s) ya reprogramado(s) anteriormente no
            pueden volver a cambiarse.
          </p>
        )}
      </div>
    );
  }

  // STEP 2: Selectable active dispatches from GET /despachos/activos
  if (card.type === 'available_buses') {
    return (
      <div data-testid="reschedule-buses-list" className="mt-2.5 space-y-2">
        {card.dispatches.map((dispatch) => {
          const isSelected = card.selectedDispatchId === dispatch.id;
          const freeSeats = dispatch.available_seats ?? 0;
          return (
            <button
              key={dispatch.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectBus(card.ticket, dispatch)}
              data-testid={`reschedule-bus-option-${dispatch.id}`}
              aria-label={`Seleccionar bus ${dispatch.plate}, salida ${dispatch.departure_time}, ${freeSeats} cupos libres, $0 COP Saldo a favor`}
              className={`w-full text-left rounded-xl border p-3 transition-all disabled:opacity-60 ${
                isSelected
                  ? 'border-[var(--role-primary)] bg-[var(--role-soft-bg)] dark:bg-slate-800 ring-1 ring-[var(--role-primary)]'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/70 hover:border-[var(--role-primary)] hover:bg-[var(--role-soft-bg)]/50 dark:hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[var(--role-primary)] text-white flex items-center justify-center shrink-0">
                    <Bus className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono-tabular font-extrabold text-xs text-slate-900 dark:text-white truncate">
                      {dispatch.plate}{' '}
                      <span className="font-sans font-semibold text-slate-500 dark:text-slate-400">
                        · {dispatch.company || 'ViaCol'}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1 mt-0.5 font-mono-tabular">
                      <Clock className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
                      <span>Salida {dispatch.departure_time}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {freeSeats} cupos libres
                      </span>
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  $0 COP (Saldo a favor)
                </span>
                <span className="font-bold text-[var(--role-soft-text)] dark:text-sky-300 inline-flex items-center gap-0.5">
                  <span>Elegir silla</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  // STEP 3: Interactive mini seat map inside chat bubble
  if (card.type === 'seat_selector') {
    const seats = card.seatMap.seats;
    const rowsMap = new Map<number, typeof seats>();
    for (const s of seats) {
      const list = rowsMap.get(s.row) ?? [];
      list.push(s);
      rowsMap.set(s.row, list);
    }
    const sortedRows = Array.from(rowsMap.entries()).sort((a, b) => a[0] - b[0]);

    return (
      <div
        data-testid="reschedule-mini-seatmap"
        className="mt-2 rounded-xl border border-[var(--role-border)] dark:border-slate-700 bg-slate-50 dark:bg-slate-900/90 p-2.5 space-y-2"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
            Bus {card.targetDispatch.plate} · {card.targetDispatch.departure_time}
          </span>
          <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
            {card.seatMap.available_seats} libres
          </span>
        </div>

        {/* Legend: green = libre, red/gray = ocupado, role-primary = seleccionada */}
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-semibold text-slate-600 dark:text-slate-300 pb-1.5 border-b border-slate-200 dark:border-slate-700">
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-emerald-500/20 border border-emerald-600" />
            <span>Libre</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-red-100 dark:bg-red-950/60 border border-red-300 dark:border-red-800" />
            <span>Ocupada</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-[var(--role-primary)] border border-[var(--role-primary)]" />
            <span>Seleccionada</span>
          </span>
        </div>

        {/* Front / Driver indicator */}
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 text-center">
          Frente · Conductor
        </div>

        {/* Compact 2 + aisle + 2 seat matrix with bounded scroll */}
        <div className="max-h-44 overflow-y-auto pr-1 space-y-1.5">
          {sortedRows.map(([rowNum, rowSeats]) => {
            const leftSeats = rowSeats.slice(0, 2);
            const rightSeats = rowSeats.slice(2, 4);
            return (
              <div
                key={rowNum}
                className="grid grid-cols-[1fr_1fr_16px_1fr_1fr] gap-1.5 items-center"
              >
                {leftSeats.map((seat) => {
                  const isFree = seat.status === 'disponible';
                  const isSelected = card.selectedSeatNumber === seat.seat_number;
                  return (
                    <button
                      key={seat.seat_number}
                      type="button"
                      disabled={!isFree || disabled}
                      data-testid={`chat-seat-${seat.seat_number}`}
                      aria-label={`Silla #${seat.seat_number} ${seat.position_label} ${
                        isSelected ? 'seleccionada' : isFree ? 'disponible' : 'ocupada'
                      }`}
                      onClick={() =>
                        onSelectSeat(
                          card.ticket,
                          card.targetDispatch,
                          seat.seat_number,
                          seat.position_label
                        )
                      }
                      className={`h-8 rounded-lg font-mono-tabular text-[11px] font-bold border transition-colors ${
                        isSelected
                          ? 'bg-[var(--role-primary)] border-[var(--role-primary)] text-white shadow-xs'
                          : isFree
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500/80 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                            : 'bg-slate-200/80 dark:bg-slate-800 border-red-200/80 dark:border-red-900/60 text-slate-400 dark:text-slate-500 cursor-not-allowed line-through'
                      }`}
                    >
                      {seat.seat_number}
                    </button>
                  );
                })}
                <span className="text-[9px] font-mono-tabular text-slate-400 text-center select-none">
                  {rowNum}
                </span>
                {rightSeats.map((seat) => {
                  const isFree = seat.status === 'disponible';
                  const isSelected = card.selectedSeatNumber === seat.seat_number;
                  return (
                    <button
                      key={seat.seat_number}
                      type="button"
                      disabled={!isFree || disabled}
                      data-testid={`chat-seat-${seat.seat_number}`}
                      aria-label={`Silla #${seat.seat_number} ${seat.position_label} ${
                        isSelected ? 'seleccionada' : isFree ? 'disponible' : 'ocupada'
                      }`}
                      onClick={() =>
                        onSelectSeat(
                          card.ticket,
                          card.targetDispatch,
                          seat.seat_number,
                          seat.position_label
                        )
                      }
                      className={`h-8 rounded-lg font-mono-tabular text-[11px] font-bold border transition-colors ${
                        isSelected
                          ? 'bg-[var(--role-primary)] border-[var(--role-primary)] text-white shadow-xs'
                          : isFree
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500/80 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                            : 'bg-slate-200/80 dark:bg-slate-800 border-red-200/80 dark:border-red-900/60 text-slate-400 dark:text-slate-500 cursor-not-allowed line-through'
                      }`}
                    >
                      {seat.seat_number}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // STEP 4A: Confirmation summary card ($0 COP)
  if (card.type === 'confirm_summary') {
    const previousTime = extractTicketDepartureTime(card.ticket);
    return (
      <div
        data-testid="reschedule-confirm-card"
        className="mt-2.5 rounded-xl border border-[var(--role-border)] dark:border-slate-600 bg-[var(--role-soft-bg)]/60 dark:bg-slate-900/90 p-3 space-y-2.5"
      >
        <div className="space-y-2 text-xs">
          <div className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Bus anterior
            </span>
            <p className="font-mono-tabular font-bold text-slate-800 dark:text-slate-200 mt-0.5">
              {card.ticket.plate} / {previousTime} — Silla #{card.ticket.seat_number}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Se libera automáticamente al confirmar
            </p>
          </div>

          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-[var(--role-border)] dark:border-slate-600">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--role-soft-text)] dark:text-sky-300">
              Nuevo bus
            </span>
            <p className="font-mono-tabular font-extrabold text-slate-900 dark:text-white mt-0.5">
              {card.targetDispatch.plate} / {card.targetDispatch.departure_time} — Silla #
              {card.selectedSeatNumber}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {card.targetDispatch.company || 'ViaCol Express'} · {card.selectedSeatLabel}
            </p>
          </div>

          <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
              Total a pagar
            </span>
            <span className="font-mono-tabular font-extrabold text-xs text-emerald-700 dark:text-emerald-300 text-right">
              $0 COP (Transferencia sin costo adicional)
            </span>
          </div>
        </div>

        {card.error && (
          <div
            role="alert"
            className="p-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-[11px] text-red-700 dark:text-red-300 flex items-start gap-1.5"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{card.error}</span>
          </div>
        )}

        <button
          type="button"
          disabled={disabled || card.submitting || card.confirmed}
          data-testid="reschedule-confirm-btn"
          onClick={() =>
            onConfirmReschedule(card.ticket, card.targetDispatch, card.selectedSeatNumber)
          }
          className="w-full py-2.5 px-3.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:opacity-55 text-white text-xs font-display font-bold flex items-center justify-center gap-2 transition-colors min-h-[42px]"
        >
          {card.submitting ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Reprogramando tiquete...</span>
            </>
          ) : card.confirmed ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cambio confirmado</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Confirmar cambio de bus</span>
            </>
          )}
        </button>
      </div>
    );
  }

  // STEP 4B: Updated QR Boarding Pass card inside chat
  const { updatedTicket, previousPlate, previousSeat } = card;
  return (
    <div
      data-testid="reschedule-success-qr-card"
      className="mt-2.5 rounded-2xl border border-[var(--role-border)] dark:border-slate-600 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
    >
      <div className="bg-[var(--role-primary)] text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-white/80">
            Pase QR Actualizado · $0 COP
          </p>
          <p className="font-display font-extrabold text-xs truncate">
            {updatedTicket.origin} → {updatedTicket.destination}
          </p>
        </div>
        <span className="font-mono-tabular font-bold text-xs bg-white/15 px-2 py-0.5 rounded-md shrink-0">
          {updatedTicket.ticket_code}
        </span>
      </div>

      <div className="p-3 space-y-2.5">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
            <span className="block text-[10px] text-slate-500 dark:text-slate-400">Nuevo bus</span>
            <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
              {updatedTicket.plate}
            </span>
            <span className="block text-[10px] text-slate-500 dark:text-slate-400 font-mono-tabular">
              {updatedTicket.travel_date_label}
            </span>
          </div>
          <div className="p-2 rounded-lg bg-[var(--role-soft-bg)] dark:bg-slate-800 border border-[var(--role-border)] dark:border-slate-600">
            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
              Nueva silla
            </span>
            <span className="font-mono-tabular font-extrabold text-base text-[var(--role-soft-text)] dark:text-white">
              #{updatedTicket.seat_number}
            </span>
            <span className="block text-[10px] text-slate-600 dark:text-slate-300">
              {updatedTicket.seat_position_label}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-center">
          <div
            data-testid="reschedule-qr-svg"
            className="p-2 rounded-xl bg-white border border-slate-200 shadow-xs"
          >
            <QRCodeSVG
              value={updatedTicket.qr_payload}
              size={128}
              level="M"
              fgColor="#0F172A"
              bgColor="#FFFFFF"
              title={`Código QR actualizado ${updatedTicket.ticket_code}`}
            />
          </div>
          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-1.5 text-center leading-snug">
            Silla anterior #{previousSeat} ({previousPlate}) liberada · Mis Tiquetes sincronizado
          </p>
        </div>

        {onOpenTickets && (
          <button
            type="button"
            onClick={() => onOpenTickets(updatedTicket.id)}
            data-testid="reschedule-open-tickets-btn"
            className="w-full py-2 px-3 rounded-xl border border-[var(--role-border)] dark:border-slate-600 bg-[var(--role-soft-bg)] dark:bg-slate-800 hover:opacity-90 text-[var(--role-soft-text)] dark:text-slate-100 text-xs font-bold transition-colors min-h-[38px]"
          >
            Ver pase completo en Mis Tiquetes
          </button>
        )}
      </div>
    </div>
  );
}
