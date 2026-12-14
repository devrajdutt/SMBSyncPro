import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

export type UiThemeMode = 'm3-dark' | 'm3-light' | 'classic';

interface MaterialYouNativePalette {
  supported: boolean;
  primaryDark?: string;
  onPrimaryDark?: string;
  primaryContainerDark?: string;
  onPrimaryContainerDark?: string;
  secondaryContainerDark?: string;
  primaryLight?: string;
  onPrimaryLight?: string;
  primaryContainerLight?: string;
  onPrimaryContainerLight?: string;
  secondaryContainerLight?: string;
}

interface ThemeContextValue {
  uiTheme: UiThemeMode;
  setUiTheme: (mode: UiThemeMode) => void;
  useDynamicAndroidColors: boolean;
  setUseDynamicAndroidColors: (enabled: boolean) => void;
  hasNativeDynamicColors: boolean;
  isM3: boolean;
  isLight: boolean;
  cycleThemeMode: () => void;
  rollbackToClassic: () => void;
}

const THEME_STORAGE_KEY = 'smbsyncpro_ui_theme';
const DYNAMIC_COLOR_STORAGE_KEY = 'smbsyncpro_m3_dynamic';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readNativeMaterialYouPalette(): MaterialYouNativePalette {
  try {
    const w = window as unknown as {
      AndroidBridge?: { getMaterialYouPalette?: () => string };
    };
    if (typeof w.AndroidBridge?.getMaterialYouPalette !== 'function') {
      return { supported: false };
    }
    const raw = w.AndroidBridge.getMaterialYouPalette();
    if (!raw) return { supported: false };
    const parsed = JSON.parse(raw) as MaterialYouNativePalette;
    return parsed && parsed.supported ? parsed : { supported: false };
  } catch {
    return { supported: false };
  }
}

function applyNativeSystemBars(mode: UiThemeMode): void {
  try {
    const w = window as unknown as {
      AndroidBridge?: { setSystemBarTheme?: (isLight: boolean, hexColor: string) => void };
    };
    const isLight = mode === 'm3-light';
    const hexColor =
      mode === 'm3-light'
        ? '#F7F9FC'
        : mode === 'm3-dark'
        ? '#111318'
        : '#0F172A';

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', hexColor);
    }

    if (typeof w.AndroidBridge?.setSystemBarTheme === 'function') {
      w.AndroidBridge.setSystemBarTheme(isLight, hexColor);
    }
  } catch {
    // Ignore non-Android or restricted WebView contexts
  }
}

const DYNAMIC_VAR_KEYS = [
  '--md-primary',
  '--md-on-primary',
  '--md-primary-container',
  '--md-on-primary-container',
  '--md-secondary-container',
] as const;

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [uiTheme, setUiThemeState] = useState<UiThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'm3-dark' || saved === 'm3-light' || saved === 'classic') {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return 'm3-dark';
  });

  const [useDynamicAndroidColors, setUseDynamicAndroidColorsState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DYNAMIC_COLOR_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const [nativePalette, setNativePalette] = useState<MaterialYouNativePalette>(() =>
    readNativeMaterialYouPalette()
  );

  useEffect(() => {
    setNativePalette(readNativeMaterialYouPalette());
  }, []);

  const setUiTheme = useCallback((mode: UiThemeMode) => {
    setUiThemeState(mode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const setUseDynamicAndroidColors = useCallback((enabled: boolean) => {
    setUseDynamicAndroidColorsState(enabled);
    try {
      localStorage.setItem(DYNAMIC_COLOR_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const cycleThemeMode = useCallback(() => {
    setUiTheme(
      uiTheme === 'm3-dark'
        ? 'm3-light'
        : uiTheme === 'm3-light'
        ? 'classic'
        : 'm3-dark'
    );
  }, [uiTheme, setUiTheme]);

  const rollbackToClassic = useCallback(() => {
    setUiTheme('classic');
  }, [setUiTheme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.uiTheme = uiTheme;

    for (const k of DYNAMIC_VAR_KEYS) {
      root.style.removeProperty(k);
    }

    if (uiTheme !== 'classic' && useDynamicAndroidColors && nativePalette.supported) {
      if (uiTheme === 'm3-light') {
        if (nativePalette.primaryLight) root.style.setProperty('--md-primary', nativePalette.primaryLight);
        if (nativePalette.onPrimaryLight) root.style.setProperty('--md-on-primary', nativePalette.onPrimaryLight);
        if (nativePalette.primaryContainerLight) {
          root.style.setProperty('--md-primary-container', nativePalette.primaryContainerLight);
        }
        if (nativePalette.onPrimaryContainerLight) {
          root.style.setProperty('--md-on-primary-container', nativePalette.onPrimaryContainerLight);
        }
        if (nativePalette.secondaryContainerLight) {
          root.style.setProperty('--md-secondary-container', nativePalette.secondaryContainerLight);
        }
      } else {
        if (nativePalette.primaryDark) root.style.setProperty('--md-primary', nativePalette.primaryDark);
        if (nativePalette.onPrimaryDark) root.style.setProperty('--md-on-primary', nativePalette.onPrimaryDark);
        if (nativePalette.primaryContainerDark) {
          root.style.setProperty('--md-primary-container', nativePalette.primaryContainerDark);
        }
        if (nativePalette.onPrimaryContainerDark) {
          root.style.setProperty('--md-on-primary-container', nativePalette.onPrimaryContainerDark);
        }
        if (nativePalette.secondaryContainerDark) {
          root.style.setProperty('--md-secondary-container', nativePalette.secondaryContainerDark);
        }
      }
    }

    applyNativeSystemBars(uiTheme);
  }, [uiTheme, useDynamicAndroidColors, nativePalette]);

  return (
    <ThemeContext.Provider
      value={{
        uiTheme,
        setUiTheme,
        useDynamicAndroidColors,
        setUseDynamicAndroidColors,
        hasNativeDynamicColors: nativePalette.supported,
        isM3: uiTheme !== 'classic',
        isLight: uiTheme === 'm3-light',
        cycleThemeMode,
        rollbackToClassic,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useUiTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      uiTheme: 'm3-dark',
      setUiTheme: () => {},
      useDynamicAndroidColors: true,
      setUseDynamicAndroidColors: () => {},
      hasNativeDynamicColors: false,
      isM3: true,
      isLight: false,
      cycleThemeMode: () => {},
      rollbackToClassic: () => {},
    };
  }
  return ctx;
}
