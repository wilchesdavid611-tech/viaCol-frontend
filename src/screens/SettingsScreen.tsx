import React, { useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  MapPin,
  Monitor,
  Moon,
  Navigation,
  RotateCcw,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  useSettings,
  type TextScale,
  type ThemeMode,
} from '../context/SettingsContext';
import { INITIAL_ROUTES } from '../data/seedData';
import type { Language } from '../i18n/translations';
import type { PaymentMethodCode } from '../types/viacol';
import {
  formatProximityDistanceLabel,
  playOperationalChime,
  speakRoadAlertSpanish,
  validatePasswordChange,
  type ProximityAlarmMeters,
  type TargetHeadwayMinutes,
} from '../utils/settingsHelpers';

interface SettingsScreenProps {
  onOpenChatbot: () => void;
}

const HEADWAY_OPTIONS: TargetHeadwayMinutes[] = [6, 8, 10];

export function SettingsScreen({ onOpenChatbot }: SettingsScreenProps) {
  const { settings, resolvedTheme, t, updateSettings, resetSettings } = useSettings();
  const { tr } = useLanguage();
  const { user, setPushAlerts } = useAuth();
  const role = user?.role ?? 'invitado';
  const isOpsRole = role === 'despachador' || role === 'admin';
  const corridorStops = INITIAL_ROUTES[0]?.stops || [];

  const proximityOptions: Array<{ value: ProximityAlarmMeters; label: string }> = [
    { value: 300, label: tr('300 metros', '300 meters') },
    { value: 500, label: tr('500 metros', '500 meters') },
    { value: 1000, label: tr('1 kilómetro', '1 kilometer') },
  ];

  const paymentOptions: Array<{ value: PaymentMethodCode; label: string }> = [
    { value: 'nequi', label: 'Nequi' },
    { value: 'daviplata', label: 'Daviplata' },
    { value: 'pse', label: 'PSE' },
    { value: 'efectivo_taquilla', label: tr('Efectivo en Taquilla', 'Cash at Box Office') },
  ];

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  const handleTestSound = () => {
    const played = playOperationalChime();
    showToast(
      played
        ? tr(
            'Sonido de notificación operativo reproducido correctamente.',
            'Operational notification chime played successfully.'
          )
        : tr(
            'Aviso sonoro activado (verifica el volumen del dispositivo).',
            'Audio alert enabled (check your device volume).'
          )
    );
  };

  const handleTestVoice = () => {
    const sample = tr(
      'Alerta en vía: Trancón reportado en Glorieta Mosquera.',
      'Road alert: Traffic jam reported at Mosquera Roundabout.'
    );
    const spoken = speakRoadAlertSpanish(sample, true);
    showToast(
      spoken
        ? tr('Reproduciendo lectura de alerta vial...', 'Playing voice road alert sample...')
        : tr(
            'Tu navegador no tiene voces de síntesis activas en este dispositivo.',
            'Your browser does not have active speech synthesis voices on this device.'
          )
    );
  };

  const handleResetPreferences = () => {
    resetSettings();
    showToast(
      tr(
        'Preferencias locales restablecidas sin cerrar tu sesión.',
        'Local preferences reset without signing you out.'
      )
    );
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    const validation = validatePasswordChange(currentPassword, newPassword, confirmPassword);
    if (!validation.valid) {
      setPasswordError(
        validation.error || tr('Revisa los campos de contraseña.', 'Review password fields.')
      );
      return;
    }

    setPasswordSaving(true);
    setTimeout(() => {
      setPasswordSaving(false);
      setPasswordModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast(
        tr(
          'Contraseña actualizada correctamente para tu cuenta ViaCol.',
          'Password updated successfully for your ViaCol account.'
        )
      );
    }, 350);
  };

  const themeOptions: Array<{
    id: ThemeMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'light', label: t.settings.themeLight, icon: Sun },
    { id: 'dark', label: t.settings.themeDark, icon: Moon },
    { id: 'system', label: t.settings.themeSystem, icon: Monitor },
  ];

  const langOptions: Array<{ id: Language; label: string; code: string }> = [
    { id: 'es', label: 'Español', code: 'ES' },
    { id: 'en', label: 'English', code: 'EN' },
  ];

  return (
    <div
      data-testid="commercial-settings-screen"
      className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100"
    >
      <div className="max-w-5xl mx-auto px-4 lg:px-8 py-6 pb-28 space-y-6">
        {/* Clean Commercial Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--role-soft-bg)] dark:bg-slate-800 border border-[var(--role-border)] dark:border-slate-600 text-xs font-bold uppercase tracking-wider text-[var(--role-soft-text)] dark:text-slate-100">
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span>ViaCol · {t.roles[role]}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white mt-2">
              {tr('Configuración', 'Settings')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {tr(
                'Personaliza tu experiencia de viaje, alertas en ruta, accesibilidad y privacidad.',
                'Customize your travel experience, en-route alerts, accessibility, and privacy.'
              )}
            </p>
          </div>
        </header>

        {toastMsg && (
          <div
            role="status"
            data-testid="settings-toast"
            className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
            <span>{toastMsg}</span>
          </div>
        )}

        {/* 4 Commercial Blocks */}
        <div className="grid lg:grid-cols-2 gap-5 items-start">
          {/* BLOCK 1: Asistente Virtual e Interfaz */}
          <section
            data-testid="settings-block-interface"
            aria-labelledby="settings-interface-heading"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--role-soft-bg)] dark:bg-slate-800 border border-[var(--role-border)] dark:border-slate-700 text-[var(--role-soft-text)] dark:text-slate-200 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-interface-heading"
                  className="font-display text-base font-extrabold text-slate-900 dark:text-white"
                >
                  {tr('1. Asistente Virtual e Interfaz', '1. Virtual Assistant & Interface')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Controla la burbuja del bot, escala tipográfica, apariencia y consumo de datos.',
                    'Control the assistant bubble, typography scale, appearance, and data usage.'
                  )}
                </p>
              </div>
            </div>

            {/* Mostrar Asistente Virtual ViaCol (Bot) */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {tr('Mostrar Asistente Virtual ViaCol (Bot)', 'Show ViaCol Virtual Assistant (Bot)')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Oculta o vuelve a mostrar inmediatamente la burbuja flotante en toda la app.',
                    'Instantly hide or show the floating assistant bubble across the app.'
                  )}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                data-testid="settings-chatbot-toggle"
                aria-checked={settings.chatbotEnabled}
                aria-label={tr('Mostrar Asistente Virtual ViaCol', 'Show ViaCol Virtual Assistant')}
                onClick={() => updateSettings({ chatbotEnabled: !settings.chatbotEnabled })}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  settings.chatbotEnabled ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    settings.chatbotEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {settings.chatbotEnabled && (
              <button
                type="button"
                onClick={onOpenChatbot}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--role-soft-bg)] dark:bg-slate-800 border border-[var(--role-border)] dark:border-slate-700 text-[var(--role-soft-text)] dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity min-h-[42px]"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{tr('Abrir Asistente Virtual ahora', 'Open Virtual Assistant now')}</span>
              </button>
            )}

            {/* Tamaño de texto (Normal / Grande) */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                {tr('Tamaño de texto', 'Text size')}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: 'normal', label: tr('Normal (100%)', 'Normal (100%)') },
                    { id: 'large', label: tr('Grande (Lectura fácil)', 'Large (Easy reading)') },
                  ] as Array<{ id: TextScale; label: string }>
                ).map((opt) => {
                  const active = settings.textScale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`settings-text-scale-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => updateSettings({ textScale: opt.id })}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold min-h-[44px] transition-colors ${
                        active
                          ? 'bg-[var(--role-primary)] text-white border-[var(--role-primary)] dark:border-slate-500'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Modo ahorro de datos móviles */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Wifi className="w-4 h-4 text-[var(--role-primary)] mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {tr('Modo ahorro de datos móviles', 'Mobile data saver mode')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Actualiza el mapa cada 12 s (en vez de 4 s) y reduce animaciones en carretera.',
                      'Updates the live map every 12 s (instead of 4 s) and reduces road animations.'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                data-testid="settings-datasaver-toggle"
                aria-checked={settings.dataSaverMode}
                aria-label={tr('Modo ahorro de datos móviles', 'Mobile data saver mode')}
                onClick={() => updateSettings({ dataSaverMode: !settings.dataSaverMode })}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  settings.dataSaverMode ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    settings.dataSaverMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Apariencia e Idioma compactos */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                  {resolvedTheme === 'dark' ? (
                    <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {tr('Tema visual', 'Appearance')}
                </span>
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={tr('Tema visual', 'Appearance')}>
                  {themeOptions.map((opt) => {
                    const Icon = opt.icon;
                    const active = settings.theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`theme-option-${opt.id}`}
                        onClick={() => updateSettings({ theme: opt.id })}
                        className={`py-2 px-1.5 rounded-lg border text-[11px] font-bold flex flex-col items-center gap-1 transition-colors ${
                          active
                            ? 'border-[var(--role-primary)] bg-[var(--role-soft-bg)] dark:bg-slate-800 text-[var(--role-soft-text)] dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                  {tr('Idioma', 'Language')}
                </span>
                <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={tr('Idioma', 'Language')}>
                  {langOptions.map((opt) => {
                    const active = settings.language === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`lang-option-${opt.id}`}
                        onClick={() => updateSettings({ language: opt.id })}
                        className={`py-2 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-between transition-colors min-h-[46px] ${
                          active
                            ? 'border-[var(--role-primary)] bg-[var(--role-soft-bg)] dark:bg-slate-800 text-[var(--role-soft-text)] dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* BLOCK 2: Alertas, Sonido y Asistencia en Ruta */}
          <section
            data-testid="settings-block-alerts"
            aria-labelledby="settings-alerts-heading"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[#D97706] dark:text-amber-400 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-alerts-heading"
                  className="font-display text-base font-extrabold text-slate-900 dark:text-white"
                >
                  {tr('2. Alertas, Sonido y Asistencia en Ruta', '2. Alerts, Audio & Route Assistance')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Avisos sonoros, proximidad a paradero destino y lectura manos libres por voz.',
                    'Audio alerts, destination stop proximity alarm, and hands-free voice readout.'
                  )}
                </p>
              </div>
            </div>

            {/* Sonido de aviso operativo + Probar sonido */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Volume2 className="w-4 h-4 text-[var(--role-primary)] mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {tr('Sonido de aviso operativo', 'Operational audio alerts')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tr(
                        'Tono nítido al abordar, recibir alertas o acercarse al destino.',
                        'Crisp chime on boarding, road alerts, or approaching destination.'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="settings-sound-toggle"
                  aria-checked={settings.soundAlerts}
                  aria-label={tr('Sonido de aviso operativo', 'Operational audio alerts')}
                  onClick={() => updateSettings({ soundAlerts: !settings.soundAlerts })}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    settings.soundAlerts ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      settings.soundAlerts ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                data-testid="settings-test-sound-btn"
                onClick={handleTestSound}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[38px]"
              >
                <Volume2 className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                <span>{tr('Probar sonido', 'Test sound')}</span>
              </button>
            </div>

            {/* Alarma de proximidad a paradero (300 m / 500 m / 1 km) */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {tr('Alarma de proximidad a paradero', 'Stop proximity alarm')} ({formatProximityDistanceLabel(settings.proximityAlarmMeters)})
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'El dispositivo vibra y suena antes de llegar al paradero de destino.',
                      'Device vibrates and chimes before reaching your destination stop.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="settings-proximity-toggle"
                  aria-checked={settings.proximityAlarmEnabled}
                  aria-label={tr('Alarma de proximidad a paradero', 'Stop proximity alarm')}
                  onClick={() =>
                    updateSettings({ proximityAlarmEnabled: !settings.proximityAlarmEnabled })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    settings.proximityAlarmEnabled ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      settings.proximityAlarmEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {proximityOptions.map((opt) => {
                  const active = settings.proximityAlarmMeters === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`settings-proximity-${opt.value}`}
                      aria-pressed={active}
                      onClick={() => updateSettings({ proximityAlarmMeters: opt.value })}
                      className={`py-2 px-2.5 rounded-xl border text-xs font-bold min-h-[40px] transition-colors ${
                        active
                          ? 'bg-[var(--role-primary)] text-white border-[var(--role-primary)] dark:border-slate-500'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lectura de alertas viales por voz (manos libres) */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {tr('Lectura de alertas viales por voz (manos libres)', 'Hands-free voice road alerts')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Lee en voz alta reportes críticos ideal para conducción segura.',
                      'Reads critical road reports aloud for safer driving.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="settings-voice-alerts-toggle"
                  aria-checked={settings.voiceAlertsEnabled}
                  aria-label={tr('Lectura de alertas viales por voz', 'Hands-free voice road alerts')}
                  onClick={() =>
                    updateSettings({ voiceAlertsEnabled: !settings.voiceAlertsEnabled })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    settings.voiceAlertsEnabled ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      settings.voiceAlertsEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="settings-test-voice-btn"
                  onClick={handleTestVoice}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 min-h-[36px]"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                  <span>{tr('Escuchar ejemplo de alerta vial', 'Play road alert sample')}</span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={user?.push_alerts_enabled ?? false}
                  onClick={() => setPushAlerts(!(user?.push_alerts_enabled ?? false))}
                  className="text-xs font-bold text-[var(--role-soft-text)] dark:text-slate-300 hover:underline"
                >
                  Push: {user?.push_alerts_enabled ? tr('Activas', 'Active') : tr('Pausadas', 'Paused')}
                </button>
              </div>
            </div>
          </section>

          {/* BLOCK 3: Preferencias de Viaje y Operación (según Rol) */}
          <section
            data-testid="settings-block-travel-ops"
            aria-labelledby="settings-travel-heading"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[#16A34A] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-travel-heading"
                  className="font-display text-base font-extrabold text-slate-900 dark:text-white"
                >
                  {tr('3. Preferencias de Viaje y Operación', '3. Travel & Operations Preferences')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Agiliza tus trayectos habituales y parámetros operativos del corredor Calle 13.',
                    'Streamline frequent trips and Calle 13 corridor operational parameters.'
                  )}
                </p>
              </div>
            </div>

            {/* Paradero habitual de origen */}
            <div>
              <label
                htmlFor="settings-origin-stop"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {tr('Paradero habitual de origen', 'Default origin stop')}
              </label>
              <select
                id="settings-origin-stop"
                data-testid="settings-origin-stop-select"
                value={settings.preferredOriginStopId}
                onChange={(e) => updateSettings({ preferredOriginStopId: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
              >
                {corridorStops.map((stop) => (
                  <option key={stop.id} value={stop.id}>
                    {stop.name} ({stop.municipality})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {tr(
                  'Se preselecciona automáticamente al abrir el Mapa en Vivo o comprar un tiquete.',
                  'Automatically preselected when opening the Live Map or purchasing a ticket.'
                )}
              </p>
            </div>

            {/* Método de pago preferido */}
            <div>
              <label
                htmlFor="settings-payment-method"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5"
              >
                <CreditCard className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                {tr('Método de pago preferido', 'Preferred payment method')}
              </label>
              <select
                id="settings-payment-method"
                data-testid="settings-payment-method-select"
                value={settings.preferredPaymentMethod}
                onChange={(e) =>
                  updateSettings({
                    preferredPaymentMethod: e.target.value as PaymentMethodCode,
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
              >
                {paymentOptions.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Role-specific Dispatcher / Admin operational controls */}
            {isOpsRole && (
              <div
                data-testid="settings-ops-role-controls"
                className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3.5"
              >
                <div className="space-y-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                    {tr('Intervalo objetivo de despacho', 'Target dispatch headway')}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {HEADWAY_OPTIONS.map((mins) => {
                      const active = settings.targetHeadwayMinutes === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          data-testid={`settings-headway-${mins}`}
                          aria-pressed={active}
                          onClick={() => updateSettings({ targetHeadwayMinutes: mins })}
                          className={`py-2 px-3 rounded-xl border font-mono-tabular text-xs font-bold min-h-[40px] transition-colors ${
                            active
                              ? 'bg-[var(--role-primary)] text-white border-[var(--role-primary)] dark:border-slate-500'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {mins} min
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                  <div className="flex items-start gap-2 min-w-0">
                    <ShieldAlert className="w-4 h-4 text-[#D97706] mt-0.5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {tr('Alertas automáticas de control operacional', 'Automatic operational control alerts')}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        {tr(
                          'Exceso de velocidad (> 80 km/h) y detención prolongada fuera de paraderos.',
                          'Overspeeding (> 80 km/h) and prolonged stops outside authorized bays.'
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    data-testid="settings-auto-telemetry-toggle"
                    aria-checked={settings.autoTelemetryAlertsEnabled}
                    aria-label={tr(
                      'Alertas automáticas de exceso de velocidad y detención prolongada',
                      'Automatic overspeed and prolonged stop alerts'
                    )}
                    onClick={() =>
                      updateSettings({
                        autoTelemetryAlertsEnabled: !settings.autoTelemetryAlertsEnabled,
                      })
                    }
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      settings.autoTelemetryAlertsEnabled
                        ? 'bg-[#16A34A]'
                        : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                        settings.autoTelemetryAlertsEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* BLOCK 4: Privacidad, Seguridad y Cuenta */}
          <section
            data-testid="settings-block-privacy-account"
            aria-labelledby="settings-privacy-heading"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-privacy-heading"
                  className="font-display text-base font-extrabold text-slate-900 dark:text-white"
                >
                  {tr('4. Privacidad, Seguridad y Cuenta', '4. Privacy, Security & Account')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    'Control de permisos GPS, clave de acceso y mantenimiento local de la app.',
                    'GPS permission controls, account password, and local app preferences.'
                  )}
                </p>
              </div>
            </div>

            {/* Privacidad GPS */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Navigation className="w-4 h-4 text-[var(--role-primary)] mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {tr('Privacidad GPS', 'GPS Privacy')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Compartir ubicación GPS únicamente durante un viaje o turno activo.',
                      'Share GPS location only during an active trip or driving shift.'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                data-testid="settings-gps-privacy-toggle"
                aria-checked={settings.gpsOnlyDuringActiveTrip}
                aria-label={tr(
                  'Compartir ubicación GPS únicamente durante un viaje o turno activo',
                  'Share GPS location only during an active trip or shift'
                )}
                onClick={() =>
                  updateSettings({
                    gpsOnlyDuringActiveTrip: !settings.gpsOnlyDuringActiveTrip,
                  })
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  settings.gpsOnlyDuringActiveTrip ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    settings.gpsOnlyDuringActiveTrip ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Seguridad: Cambiar contraseña */}
            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                data-testid="settings-change-password-btn"
                onClick={() => {
                  setPasswordError(null);
                  setPasswordModalOpen(true);
                }}
                className="w-full py-3 px-4 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors min-h-[46px] border border-white/15"
              >
                <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tr('Cambiar contraseña', 'Change password')}</span>
              </button>

              <button
                type="button"
                data-testid="settings-reset-prefs-btn"
                onClick={handleResetPreferences}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 transition-colors min-h-[44px]"
              >
                <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tr('Restablecer preferencias de la aplicación', 'Reset application preferences')}</span>
              </button>
            </div>
          </section>
        </div>

        {/* Commercial Footer */}
        <footer
          data-testid="settings-commercial-footer"
          className="pt-4 border-t border-slate-200 dark:border-slate-800 text-center"
        >
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {tr(
              'ViaCol · Movilidad Inteligente Sabana Occidente · Versión 1.0',
              'ViaCol · Sabana Occidente Smart Mobility · Version 1.0'
            )}
          </p>
        </footer>
      </div>

      {/* Change Password Modal */}
      {passwordModalOpen && (
        <div
          className="fixed inset-0 z-[1300] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-password-title"
          data-testid="change-password-modal"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[var(--role-primary)] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5" aria-hidden="true" />
                <div>
                  <h3 id="change-password-title" className="font-display text-base font-extrabold">
                    {tr('Cambiar contraseña', 'Change password')}
                  </h3>
                  <p className="text-[11px] text-white/80">
                    {tr('Cuenta', 'Account')}: {user?.full_name || tr('Usuario ViaCol', 'ViaCol User')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                aria-label={tr('Cerrar ventana de contraseña', 'Close password modal')}
                className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePasswordSubmit} className="p-6 space-y-4">
              {passwordError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{passwordError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="pw-current"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {tr('Contraseña actual', 'Current password')}
                </label>
                <input
                  id="pw-current"
                  type={showPasswords ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={tr('Ingresa tu contraseña actual', 'Enter your current password')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor="pw-new"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {tr('Nueva contraseña', 'New password')}
                </label>
                <input
                  id="pw-new"
                  type={showPasswords ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={tr('Mínimo 6 caracteres', 'At least 6 characters')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor="pw-confirm"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {tr('Confirmar nueva contraseña', 'Confirm new password')}
                </label>
                <input
                  id="pw-confirm"
                  type={showPasswords ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={tr('Repite tu nueva contraseña', 'Repeat your new password')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                {showPasswords ? (
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {showPasswords
                    ? tr('Ocultar contraseñas', 'Hide passwords')
                    : tr('Mostrar contraseñas', 'Show passwords')}
                </span>
              </button>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 min-h-[42px]"
                >
                  {tr('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  data-testid="change-password-submit-btn"
                  disabled={passwordSaving}
                  className="px-5 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:opacity-60 text-white text-xs font-extrabold min-h-[42px]"
                >
                  {passwordSaving
                    ? tr('Guardando...', 'Saving...')
                    : tr('Actualizar contraseña', 'Update password')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
