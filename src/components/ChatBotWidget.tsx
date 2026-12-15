import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ChatRescheduleCard,
  type RescheduleMessageCard,
} from './ChatRescheduleCards';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import {
  getActiveDispatches,
  getBusSeatMap,
  getMyTickets,
  rescheduleTicket,
  sendAssistantChat,
} from '../services/api';
import type {
  DigitalTicket,
  DispatchRecord,
  LiveBus,
  MasterRoute,
  RoadAlert,
  UserRole,
} from '../types/viacol';
import {
  buildAssistantChatPayload,
  getAssistantQuickSuggestions,
} from '../utils/apiPayloadBuilders';
import {
  evaluateTicketsForReschedule,
  extractTicketDepartureTime,
  filterEligibleRescheduleDispatches,
  isReschedulePrompt,
} from '../utils/rescheduleLogic';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  sources?: string[];
  card?: RescheduleMessageCard;
}

interface ChatBotWidgetProps {
  isOpen: boolean;
  onToggle: (open: boolean) => void;
  activeRoute: MasterRoute;
  buses: LiveBus[];
  alerts: RoadAlert[];
  placement?: 'sidebar' | 'corner';
  onRequireLogin?: () => void;
  onTicketRescheduled?: (ticket: DigitalTicket) => void;
  onOpenTickets?: (ticketId: string) => void;
}

const MAINTENANCE_FALLBACK_ES =
  'En este momento el Asistente ViaCol IA se encuentra en mantenimiento breve. Mientras restablecemos la conexión, puedes consultar tus buses activos, horarios y alertas viales directamente en el Mapa en Vivo.';

const MAINTENANCE_FALLBACK_EN =
  'ViaCol AI Assistant is currently under brief maintenance. While we restore the connection, you can check active buses, schedules, and road alerts directly on the Live Map.';

export function ChatBotWidget({
  isOpen,
  onToggle,
  activeRoute,
  buses,
  alerts,
  placement = 'corner',
  onRequireLogin,
  onTicketRescheduled,
  onOpenTickets,
}: ChatBotWidgetProps) {
  const { user, isAuthenticated } = useAuth();
  const { settings, t } = useSettings();
  const { despachosActivos } = useViaColStore();
  const role: UserRole = user?.role ?? 'invitado';

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'model',
      text: t.chatbot.welcome,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastMessageRef = useRef<HTMLDivElement | null>(null);

  const nowTime = () =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Keep welcome message synchronized when language switches and no user messages yet
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id === 'welcome') {
        return [{ ...prev[0], text: t.chatbot.welcome }];
      }
      return prev;
    });
  }, [t.chatbot.welcome]);

  useEffect(() => {
    if (!isOpen || !scrollRef.current) return;
    const lastMsg = messages[messages.length - 1];
    if (lastMsg?.card && lastMessageRef.current) {
      lastMessageRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen, loading]);

  const quickPrompts = useMemo(
    () => getAssistantQuickSuggestions(role, settings.language),
    [role, settings.language]
  );

  // Merge ViaColStore dispatches with any additional live buses for operational context
  const operationalDispatches = useMemo(() => {
    if (despachosActivos.length > 0) {
      return despachosActivos;
    }
    return buses.map((b) => ({
      plate: b.plate,
      company: b.company,
      status_label: b.is_full ? 'Cupo lleno' : b.status_label,
      departure_time: b.departure_time,
      total_seats: b.total_seats,
      available_seats: b.available_seats,
    }));
  }, [despachosActivos, buses]);

  if (!settings.chatbotEnabled && !isOpen) {
    return null;
  }

  // ---------- MISSED-BUS TICKET RESCHEDULE GUIDED FLOW (100% INSIDE CHAT) ----------

  // Step 1: Validate session & fetch GET /tiquetes/mis-tiquetes
  const startRescheduleFlow = async () => {
    if (!isAuthenticated) {
      setMessages((prev) => [
        ...prev,
        {
          id: `m-resched-auth-${Date.now()}`,
          role: 'model',
          text: 'Con gusto te ayudo a reprogramar tu tiquete **sin costo adicional ($0 COP)**. Primero necesito verificar tu cuenta:',
          timestamp: nowTime(),
          card: { type: 'login_required' },
        },
      ]);
      return;
    }

    const tickets = await getMyTickets();
    const evaluation = evaluateTicketsForReschedule(tickets);

    if (evaluation.eligibleTickets.length === 0) {
      if (evaluation.alreadyRescheduledTickets.length > 0) {
        const codes = evaluation.alreadyRescheduledTickets
          .map((tk) => `**${tk.ticket_code}**`)
          .join(', ');
        setMessages((prev) => [
          ...prev,
          {
            id: `m-resched-limit-${Date.now()}`,
            role: 'model',
            text: `Tu tiquete vigente (${codes}) ya fue reprogramado una vez. Por política de ViaCol solo se permite **una reprogramación sin costo** por tiquete y no encontré otros tiquetes vigentes sin abordar disponibles para cambio.`,
            timestamp: nowTime(),
            sources: ['GET /tiquetes/mis-tiquetes'],
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `m-resched-empty-${Date.now()}`,
          role: 'model',
          text: 'No encontré tiquetes vigentes sin abordar en tu cuenta.',
          timestamp: nowTime(),
          sources: ['GET /tiquetes/mis-tiquetes'],
        },
      ]);
      return;
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `m-resched-step1-${Date.now()}`,
        role: 'model',
        text: `Encontré **${evaluation.eligibleTickets.length}** tiquete(s) vigente(s) sin abordar. Puedes cambiarlo al siguiente bus del mismo corredor por **$0 COP (Saldo a favor)**:`,
        timestamp: nowTime(),
        sources: ['GET /tiquetes/mis-tiquetes'],
        card: {
          type: 'active_tickets',
          corridorName: activeRoute.name,
          tickets: evaluation.eligibleTickets,
          alreadyRescheduledCount: evaluation.alreadyRescheduledTickets.length,
        },
      },
    ]);
  };

  // Step 2: Fetch GET /despachos/activos & render selectable buses for same corridor
  const handleViewNextBuses = async (ticket: DigitalTicket) => {
    if (loading) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const allActiveDispatches = await getActiveDispatches();
      const eligibleBuses = filterEligibleRescheduleDispatches(
        allActiveDispatches,
        ticket,
        activeRoute.id
      );

      if (eligibleBuses.length === 0) {
        setMessages((prev) => [
          ...prev,
          {
            id: `m-resched-nobuses-${Date.now()}`,
            role: 'model',
            text: `Consulté los despachos activos del corredor **${ticket.origin} → ${ticket.destination}**, pero en este momento no hay otros buses con cupos libres disponibles para reprogramar **${ticket.ticket_code}**. Intenta nuevamente en unos minutos.`,
            timestamp: nowTime(),
            sources: ['GET /despachos/activos'],
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `m-resched-step2-${Date.now()}`,
          role: 'model',
          text: `Estos son los siguientes buses activos disponibles para **${ticket.ticket_code}** en el mismo corredor. Selecciona la flota que deseas abordar:`,
          timestamp: nowTime(),
          sources: ['GET /despachos/activos'],
          card: {
            type: 'available_buses',
            ticket,
            corridorName: ticket.corridor_name || activeRoute.name,
            dispatches: eligibleBuses,
          },
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `m-resched-err2-${Date.now()}`,
          role: 'model',
          text:
            err instanceof Error
              ? err.message
              : 'No se pudieron consultar los despachos activos en este momento.',
          timestamp: nowTime(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Step 3: Fetch GET /tiquetes/bus/{nuevo_dispatch_id}/asientos & render mini seat map in bubble
  const handleSelectBus = async (ticket: DigitalTicket, dispatch: DispatchRecord) => {
    if (loading) return;
    setErrorMsg(null);
    setLoading(true);

    // Highlight selected bus on the step 2 card
    setMessages((prev) =>
      prev.map((m) =>
        m.card?.type === 'available_buses' && m.card.ticket.ticket_code === ticket.ticket_code
          ? { ...m, card: { ...m.card, selectedDispatchId: dispatch.id } }
          : m
      )
    );

    try {
      const seatMap = await getBusSeatMap(dispatch.id);
      if (seatMap.is_full || seatMap.available_seats <= 0) {
        setMessages((prev) => [
          ...prev,
          {
            id: `m-resched-full-${Date.now()}`,
            role: 'model',
            text: `El bus **${dispatch.plate}** acaba de quedarse sin sillas libres. Por favor selecciona otra flota de la lista anterior.`,
            timestamp: nowTime(),
            sources: [`GET /tiquetes/bus/${dispatch.id}/asientos`],
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `m-resched-step3-${Date.now()}`,
          role: 'model',
          text: `Mapa de sillas en vivo para el bus **${dispatch.plate}** (${dispatch.departure_time}). Toca una silla verde disponible para continuar:`,
          timestamp: nowTime(),
          sources: [`GET /tiquetes/bus/${dispatch.id}/asientos`],
          card: {
            type: 'seat_selector',
            ticket,
            targetDispatch: dispatch,
            seatMap,
          },
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `m-resched-err3-${Date.now()}`,
          role: 'model',
          text:
            err instanceof Error
              ? err.message
              : 'No fue posible cargar el mapa de sillas de este bus.',
          timestamp: nowTime(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Step 4A: Show $0 COP confirmation summary card inside chat
  const handleSelectSeat = (
    ticket: DigitalTicket,
    dispatch: DispatchRecord,
    seatNumber: number,
    seatLabel: string
  ) => {
    if (loading) return;

    setMessages((prev) => {
      const withSelectedSeat = prev.map((m) =>
        m.card?.type === 'seat_selector' &&
        m.card.ticket.ticket_code === ticket.ticket_code &&
        m.card.targetDispatch.id === dispatch.id
          ? { ...m, card: { ...m.card, selectedSeatNumber: seatNumber } }
          : m
      );

      // If the latest message is already an unconfirmed summary for this same ticket, update it in place
      const lastMsg = withSelectedSeat[withSelectedSeat.length - 1];
      if (
        lastMsg?.card?.type === 'confirm_summary' &&
        lastMsg.card.ticket.ticket_code === ticket.ticket_code &&
        !lastMsg.card.confirmed
      ) {
        return withSelectedSeat.map((m, idx) =>
          idx === withSelectedSeat.length - 1
            ? {
                ...m,
                text: `Revisa el resumen de tu cambio para el tiquete **${ticket.ticket_code}** (sin costo adicional):`,
                timestamp: nowTime(),
                card: {
                  type: 'confirm_summary',
                  ticket,
                  targetDispatch: dispatch,
                  selectedSeatNumber: seatNumber,
                  selectedSeatLabel: seatLabel,
                  submitting: false,
                  confirmed: false,
                  error: null,
                },
              }
            : m
        );
      }

      return [
        ...withSelectedSeat,
        {
          id: `m-resched-step4-${Date.now()}`,
          role: 'model',
          text: `Revisa el resumen de tu cambio para el tiquete **${ticket.ticket_code}** (sin costo adicional):`,
          timestamp: nowTime(),
          card: {
            type: 'confirm_summary',
            ticket,
            targetDispatch: dispatch,
            selectedSeatNumber: seatNumber,
            selectedSeatLabel: seatLabel,
            submitting: false,
            confirmed: false,
            error: null,
          },
        },
      ];
    });
  };

  // Step 4B: Execute PATCH /tiquetes/{ticket_code}/reprogramar & render updated QR pass
  const handleConfirmReschedule = async (
    ticket: DigitalTicket,
    dispatch: DispatchRecord,
    seatNumber: number
  ) => {
    if (loading) return;

    // Strict client-side guard in addition to backend enforcement
    if (ticket.status !== 'activo' || ticket.rescheduled || (ticket.rescheduled_count ?? 0) >= 1) {
      setMessages((prev) => [
        ...prev,
        {
          id: `m-resched-forbid-${Date.now()}`,
          role: 'model',
          text: `No es posible reprogramar **${ticket.ticket_code}** porque ya fue abordado, cancelado o reprogramado anteriormente.`,
          timestamp: nowTime(),
        },
      ]);
      return;
    }

    setLoading(true);
    setMessages((prev) =>
      prev.map((m) =>
        m.card?.type === 'confirm_summary' &&
        m.card.ticket.ticket_code === ticket.ticket_code &&
        !m.card.confirmed
          ? { ...m, card: { ...m.card, submitting: true, error: null } }
          : m
      )
    );

    try {
      const updatedTicket = await rescheduleTicket(ticket.ticket_code, {
        nuevo_dispatch_id: dispatch.id,
        nuevo_seat_number: seatNumber,
      });

      const previousPlate = ticket.plate;
      const previousSeat = ticket.seat_number;
      const previousTime = extractTicketDepartureTime(ticket);

      setMessages((prev) => [
        ...prev.map((m) =>
          m.card?.type === 'confirm_summary' &&
          m.card.ticket.ticket_code === ticket.ticket_code
            ? { ...m, card: { ...m.card, submitting: false, confirmed: true, error: null } }
            : m
        ),
        {
          id: `m-resched-ok-${Date.now()}`,
          role: 'model',
          text: `✅ ¡Listo! Tu tiquete **${updatedTicket.ticket_code}** fue reprogramado por **$0 COP**. Tu silla anterior **#${previousSeat}** en el bus **${previousPlate}** quedó liberada automáticamente y **Mis Tiquetes** ya está actualizado:`,
          timestamp: nowTime(),
          sources: [`PATCH /tiquetes/${ticket.ticket_code}/reprogramar`],
          card: {
            type: 'reschedule_success',
            updatedTicket,
            previousPlate,
            previousSeat,
            previousTime,
          },
        },
      ]);

      onTicketRescheduled?.(updatedTicket);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo completar la reprogramación. Intenta con otra silla.';
      setMessages((prev) =>
        prev.map((m) =>
          m.card?.type === 'confirm_summary' &&
          m.card.ticket.ticket_code === ticket.ticket_code &&
          !m.card.confirmed
            ? { ...m, card: { ...m.card, submitting: false, error: msg } }
            : m
        )
      );
    } finally {
      setLoading(false);
    }
  };

  // ---------- MAIN MESSAGE HANDLER ----------

  const sendMessage = async (rawText: string, isRetry = false) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    setErrorMsg(null);
    setLastFailedPrompt(null);
    const currentTimestamp = nowTime();
    const priorMessages = isRetry ? messages.slice(0, -1) : messages;

    if (!isRetry) {
      setMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: 'user' as const,
          text: trimmed,
          timestamp: currentTimestamp,
        },
      ]);
      setInput('');
    }
    setLoading(true);

    try {
      // Missed-bus ticket rescheduling interactive flow inside chat
      if (isReschedulePrompt(trimmed)) {
        await startRescheduleFlow();
        return;
      }

      // Send directly to FastAPI POST ${VITE_API_URL}/asistente/chat with JWT Authorization
      const payload = buildAssistantChatPayload({
        mensaje: trimmed,
        rol_usuario: role,
        nombre_usuario: user?.full_name || user?.username || 'Viajero ViaCol',
        historialMessages: priorMessages,
        dispatches: operationalDispatches,
        alerts,
        corridorName: activeRoute?.name || 'Facatativá – Portal Calle 13',
      });

      const response = await sendAssistantChat(payload);

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: response.respuesta,
          timestamp: nowTime(),
        },
      ]);
    } catch {
      // Polite maintenance reply in the chat bubble without breaking or locking the conversation
      setMessages((prev) => [
        ...prev,
        {
          id: `m-maint-${Date.now()}`,
          role: 'model',
          text:
            settings.language === 'en'
              ? MAINTENANCE_FALLBACK_EN
              : MAINTENANCE_FALLBACK_ES,
          timestamp: nowTime(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleClear = () => {
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setMessages([
      {
        id: 'welcome',
        role: 'model',
        text: t.chatbot.welcome,
        timestamp: nowTime(),
      },
    ]);
  };

  return (
    <div className="no-print">
      {/* Floating Launcher Button — docked cleanly inside desktop sidebar rail when inside AppShell so it NEVER overlaps main-content buttons */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => onToggle(true)}
          data-testid="chatbot-launcher"
          aria-label={t.chatbot.openLabel}
          className="fixed bottom-[76px] right-4 lg:bottom-5 lg:right-5 z-[1150] inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white shadow-lg border border-white/20 transition-transform active:scale-95 min-h-[44px]"
        >
          <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="text-xs font-display font-bold hidden sm:inline truncate">
            {t.chatbot.title}
          </span>
        </button>
      )}

      {/* Chat Drawer / Panel */}
      {isOpen && (
        <section
          role="dialog"
          aria-label={t.chatbot.title}
          data-testid="chatbot-panel"
          className="fixed bottom-0 right-0 sm:bottom-5 sm:right-5 z-[1150] w-full sm:w-[436px] h-[86vh] sm:h-[680px] max-h-[90vh] bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 sm:rounded-3xl rounded-t-3xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-[var(--role-primary)] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm truncate flex items-center gap-1.5">
                  <span>{t.chatbot.title}</span>
                  <Sparkles className="w-3.5 h-3.5 text-white/80 shrink-0" aria-hidden="true" />
                </h2>
                <p className="text-[11px] text-white/80 truncate">{t.chatbot.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleClear}
                className="w-9 h-9 rounded-xl hover:bg-white/15 flex items-center justify-center text-white/80 hover:text-white transition-colors"
                aria-label={t.chatbot.clearChat}
                title={t.chatbot.clearChat}
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onToggle(false)}
                className="w-9 h-9 rounded-xl hover:bg-white/15 flex items-center justify-center text-white/80 hover:text-white transition-colors"
                aria-label={t.chatbot.closeLabel}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Messages Container */}
          <div
            ref={scrollRef}
            data-testid="chatbot-messages"
            className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3 bg-slate-50 dark:bg-[#0B1120]"
          >
            {messages.map((msg, msgIndex) => {
              const isUser = msg.role === 'user';
              const isLastMessage = msgIndex === messages.length - 1;
              return (
                <div
                  key={msg.id}
                  ref={isLastMessage ? lastMessageRef : undefined}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`${
                      msg.card ? 'w-full max-w-[95%]' : 'max-w-[86%]'
                    } rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-[var(--role-primary)] text-white rounded-br-md dark:border dark:border-slate-600/80'
                        : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-md shadow-xs'
                    }`}
                  >
                    {msg.text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
                      part.startsWith('**') && part.endsWith('**') ? (
                        <strong key={i} className="font-bold">
                          {part.slice(2, -2)}
                        </strong>
                      ) : (
                        <React.Fragment key={i}>{part}</React.Fragment>
                      )
                    )}

                    {!isUser && msg.card && (
                      <ChatRescheduleCard
                        card={msg.card}
                        disabled={loading}
                        onRequireLogin={() => {
                          onToggle(false);
                          onRequireLogin?.();
                        }}
                        onViewNextBuses={handleViewNextBuses}
                        onSelectBus={handleSelectBus}
                        onSelectSeat={handleSelectSeat}
                        onConfirmReschedule={handleConfirmReschedule}
                        onOpenTickets={
                          onOpenTickets
                            ? (ticketId) => {
                                onToggle(false);
                                onOpenTickets(ticketId);
                              }
                            : undefined
                        }
                      />
                    )}
                  </div>
                  <span className="text-[10px] font-mono-tabular text-slate-400 mt-1 px-1">
                    {msg.timestamp}
                  </span>
                </div>
              );
            })}

            {loading && (
              <div
                data-testid="chatbot-typing-indicator"
                role="status"
                aria-live="polite"
                className="flex items-start"
              >
                <div className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl rounded-bl-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
                  <span className="flex items-center gap-1" aria-hidden="true">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--role-primary)] dark:bg-sky-400 animate-bounce [animation-delay:0ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--role-primary)] dark:bg-sky-400 animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--role-primary)] dark:bg-sky-400 animate-bounce [animation-delay:300ms]" />
                  </span>
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 animate-pulse">
                    {settings.language === 'en'
                      ? 'ViaCol AI is typing...'
                      : 'ViaCol IA está escribiendo...'}
                  </span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
                {lastFailedPrompt && (
                  <button
                    type="button"
                    onClick={() => sendMessage(lastFailedPrompt, true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-100 dark:bg-red-900/60 hover:bg-red-200 dark:hover:bg-red-900 text-red-800 dark:text-red-200 font-bold text-[11px] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{settings.language === 'es' ? 'Reintentar' : 'Retry'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3 Role-Adapted Quick Suggestion Buttons */}
          {settings.chatbotQuickSuggestions && (
            <div
              data-testid="chatbot-quick-strip"
              className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {quickPrompts.map((promptText, idx) => (
                  <button
                    key={promptText}
                    type="button"
                    disabled={loading}
                    data-testid={`chatbot-quick-${idx}`}
                    onClick={() => sendMessage(promptText)}
                    className={`text-left text-[11px] leading-snug font-semibold px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-50 border ${
                      idx === 0
                        ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800 text-[var(--role-soft-text)] dark:text-sky-300 border-[var(--role-border)] dark:border-slate-600 hover:bg-[var(--role-primary)] hover:text-white hover:border-[var(--role-primary)]'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-[var(--role-soft-bg)] hover:text-[var(--role-soft-text)] hover:border-[var(--role-border)] dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0 pb-safe"
          >
            <label htmlFor="viacol-chatbot-input" className="sr-only">
              {t.chatbot.placeholder}
            </label>
            <input
              id="viacol-chatbot-input"
              data-testid="chatbot-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              placeholder={t.chatbot.placeholder}
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
            />
            <button
              type="submit"
              data-testid="chatbot-send-btn"
              disabled={loading || !input.trim()}
              className="w-11 h-11 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:opacity-45 text-white border border-white/15 flex items-center justify-center shrink-0 transition-colors"
              aria-label={t.chatbot.send}
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

