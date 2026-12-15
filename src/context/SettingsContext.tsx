import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { TRANSLATIONS, type Language, type Translations } from '../i18n/translations';
import type { PaymentMethodCode } from '../types/viacol';
import type { ProximityAlarmMeters, TargetHeadwayMinutes } from '../utils/settingsHelpers';

export type ThemeMode = 'light' | 'dark' | 'system';
export type SpeedUnit = 'kmh' | 'mph';
export type TextScale = 'normal' | 'large';
export type ChatbotResponseStyle = 'concise' | 'detailed';

export interface AppSettings {
  language: Language;
  theme: ThemeMode;
  speedUnit: SpeedUnit;
  textScale: TextScale;
  reducedMotion: boolean;
  dataSaverMode: boolean;
  soundAlerts: boolean;
  proximityAlarmEnabled: boolean;
  proximityAlarmMeters: ProximityAlarmMeters;
  voiceAlertsEnabled: boolean;
  preferredOriginStopId: string;
  preferredPaymentMethod: PaymentMethodCode;
  targetHeadwayMinutes: TargetHeadwayMinutes;
  autoTelemetryAlertsEnabled: boolean;
  gpsOnlyDuringActiveTrip: boolean;
  chatbotEnabled: boolean;
  chatbotQuickSuggestions: boolean;
  chatbotStyle: ChatbotResponseStyle;
}

const SETTINGS_STORAGE_KEY = 'viacol_app_settings_v2';

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'es',
  theme: 'light',
  speedUnit: 'kmh',
  textScale: 'normal',
  reducedMotion: false,
  dataSaverMode: false,
  soundAlerts: true,
  proximityAlarmEnabled: false,
  proximityAlarmMeters: 500,
  voiceAlertsEnabled: false,
  preferredOriginStopId: 'STOP-FACA-01',
  preferredPaymentMethod: 'nequi',
  targetHeadwayMinutes: 8,
  autoTelemetryAlertsEnabled: true,
  gpsOnlyDuringActiveTrip: true,
  chatbotEnabled: true,
  chatbotQuickSuggestions: true,
  chatbotStyle: 'concise',
};

interface SettingsContextValue {
  settings: AppSettings;
  resolvedTheme: 'light' | 'dark';
  t: Translations;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
  formatSpeed: (speedKmh: number) => string;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function loadSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    settings.theme === 'system' ? (systemPrefersDark ? 'dark' : 'light') : settings.theme;

  // Apply .dark class, lang attribute, accessibility text scale, and data-saver motion class on <html>
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.lang = settings.language;
    root.style.fontSize = settings.textScale === 'large' ? '114%' : '100%';
    root.classList.toggle('reduce-motion', settings.reducedMotion || settings.dataSaverMode);
  }, [
    resolvedTheme,
    settings.language,
    settings.textScale,
    settings.reducedMotion,
    settings.dataSaverMode,
  ]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(DEFAULT_SETTINGS));
    }
  }, []);

  const formatSpeed = useCallback(
    (speedKmh: number) => {
      if (settings.speedUnit === 'mph') {
        return `${Math.round(speedKmh * 0.621371)} mph`;
      }
      return `${Math.round(speedKmh)} km/h`;
    },
    [settings.speedUnit]
  );

  const value: SettingsContextValue = {
    settings,
    resolvedTheme,
    t: TRANSLATIONS[settings.language],
    updateSettings,
    resetSettings,
    formatSpeed,
  };

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings debe usarse dentro de SettingsProvider');
  }
  return ctx;
}
