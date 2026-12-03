import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { formatMessage, translations } from './translations';
import type { TranslationDictionary, UILanguage } from './translations';

/**
 * LanguageContext — Zero-dependency Bilingual UI State (TR | EN)
 *
 * STRICT SEPARATION RULE:
 * Controls ONLY the application interface language and persists it in localStorage.
 * Never mutates any BrandProfile's `outputLanguage` setting.
 */

const UI_LANGUAGE_STORAGE_KEY = 'squadpost.v1.uiLanguage';

interface LanguageContextValue {
  language: UILanguage;
  setLanguage: (lang: UILanguage) => void;
  t: TranslationDictionary;
  fmt: (template: string, params?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function readInitialLanguage(): UILanguage {
  if (typeof window === 'undefined') return 'EN';
  try {
    const stored = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
    if (stored === 'TR' || stored === 'EN') return stored;
  } catch {
    // Fallback safely to EN if storage is unavailable
  }
  return 'EN';
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<UILanguage>(() => readInitialLanguage());

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language === 'TR' ? 'tr' : 'en';
    }
  }, [language]);

  const setLanguage = useCallback((nextLang: UILanguage) => {
    setLanguageState(nextLang);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, nextLang);
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: translations[language] as TranslationDictionary,
      fmt: formatMessage,
    }),
    [language, setLanguage],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
