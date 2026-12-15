import React, { createContext, useCallback, useContext } from 'react';
import { useSettings } from './SettingsContext';
import type { Language, Translations } from '../i18n/translations';

export interface LanguageContextValue {
  language: Language;
  isEs: boolean;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: Translations;
  /** Concise bilingual helper ensuring 100% ES/EN parity with zero mixed strings. */
  tr: (es: string, en: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { settings, updateSettings, t } = useSettings();
  const language: Language = settings.language;
  const isEs = language === 'es';

  const setLanguage = useCallback(
    (lang: Language) => {
      updateSettings({ language: lang });
    },
    [updateSettings]
  );

  const toggleLanguage = useCallback(() => {
    updateSettings({ language: language === 'es' ? 'en' : 'es' });
  }, [language, updateSettings]);

  const tr = useCallback((es: string, en: string) => (isEs ? es : en), [isEs]);

  return (
    <LanguageContext.Provider
      value={{
        language,
        isEs,
        setLanguage,
        toggleLanguage,
        t,
        tr,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage debe usarse dentro de LanguageProvider');
  }
  return ctx;
}
