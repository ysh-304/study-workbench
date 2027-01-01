import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { applyThemeToDom } from '../core/themes';
import { normalizeLayoutSnapOptions } from '../core/freeLayoutEngine';
import {
  getDefaultPageRects,
  getDefaultRefWidth,
  normalizePageLayoutsMap,
} from '../core/pageLayouts';
import { DEFAULT_WALLPAPER_SETTINGS, normalizeWallpaperSettings } from '../core/wallpapers';
import { dbSaveSettings } from '../db/database';
import { createDefaultSettings } from '../db/defaults';
import type {
  AppSettings,
  CardGridRect,
  EditablePageId,
  GlobalWallpaperSettings,
  GridBreakpointKey,
  LayoutSnapOptions,
} from '../types/models';

export interface ThemeSettingsContextValue {
  settings: AppSettings;
  effectiveTheme: 'light' | 'dark';
  hydrateSettings: (nextSettings: AppSettings) => void;
  getLatestSettings: () => AppSettings;
  commitSettings: (nextSettings: AppSettings) => Promise<void>;
  mutateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  setPassthroughActive: (active: boolean) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  updateFocusScreen: (patch: Partial<AppSettings['focusScreen']>) => Promise<void>;
  updateWallpaper: (patch: Partial<GlobalWallpaperSettings>) => Promise<void>;
  updatePageLayout: (
    pageId: EditablePageId,
    breakpoint: GridBreakpointKey,
    items: CardGridRect[],
    refWidth?: number,
  ) => Promise<void>;
  resetPageLayout: (pageId: EditablePageId, breakpoint: GridBreakpointKey) => Promise<void>;
  updateLayoutSnap: (patch: Partial<LayoutSnapOptions>) => Promise<void>;
  ensureFocusModuleEnabled: () => void;
}

const ThemeSettingsContext = createContext<ThemeSettingsContextValue | null>(null);

/**
 * 主题与全局配置 Context：
 * 仅持有 AppSettings、effectiveTheme 与 DOM 液态玻璃变量同步，
 * 并通过 setPassthroughActive 接收子级 WallpaperLibraryProvider 的单向上报，避免循环依赖。
 */
export function ThemeSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>('light');
  const [passthroughActive, setPassthroughActiveState] = useState(false);

  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const passthroughRef = useRef(passthroughActive);
  passthroughRef.current = passthroughActive;

  const setPassthroughActive = useCallback((active: boolean) => {
    passthroughRef.current = active;
    setPassthroughActiveState((prev) => (prev === active ? prev : active));
  }, []);

  const hydrateSettings = useCallback((nextSettings: AppSettings) => {
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
  }, []);

  const getLatestSettings = useCallback(() => settingsRef.current, []);

  const commitSettings = useCallback(async (nextSettings: AppSettings) => {
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    await dbSaveSettings(nextSettings);
  }, []);

  const mutateSettings = useCallback((updater: (prev: AppSettings) => AppSettings) => {
    setSettings((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      settingsRef.current = next;
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const next = applyThemeToDom(
      settings.theme,
      settings.accentColor,
      settings.wallpaper,
      passthroughActive,
    );
    setEffectiveTheme(next);
    if (settings.theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      setEffectiveTheme(
        applyThemeToDom(
          'system',
          settings.accentColor,
          settings.wallpaper,
          passthroughRef.current,
        ),
      );
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [passthroughActive, settings.accentColor, settings.theme, settings.wallpaper]);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      mutateSettings((prev) => ({
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      }));
    },
    [mutateSettings],
  );

  const ensureFocusModuleEnabled = useCallback(() => {
    mutateSettings((prev) => {
      if (prev.enabledModules.includes('focus')) return prev;
      return {
        ...prev,
        enabledModules: ['focus' as const, ...prev.enabledModules],
        updatedAt: Date.now(),
      };
    });
  }, [mutateSettings]);

  const updateFocusScreen = useCallback(
    async (patch: Partial<AppSettings['focusScreen']>) => {
      mutateSettings((prev) => ({
        ...prev,
        focusScreen: {
          ...prev.focusScreen,
          ...patch,
        },
        updatedAt: Date.now(),
      }));
    },
    [mutateSettings],
  );

  const updateWallpaper = useCallback(
    async (patch: Partial<GlobalWallpaperSettings>) => {
      mutateSettings((prev) => ({
        ...prev,
        wallpaper: normalizeWallpaperSettings({
          ...(prev.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS),
          ...patch,
        }),
        updatedAt: Date.now(),
      }));
    },
    [mutateSettings],
  );

  const updatePageLayout = useCallback(
    async (
      pageId: EditablePageId,
      breakpoint: GridBreakpointKey,
      items: CardGridRect[],
      refWidth?: number,
    ) => {
      mutateSettings((prev) => {
        const snap = normalizeLayoutSnapOptions(prev.layoutSnap);
        const currentAll = normalizePageLayoutsMap(prev.pageLayouts, prev.dashboard, snap);
        const savedRef =
          typeof refWidth === 'number' && Number.isFinite(refWidth) && refWidth >= 200
            ? Math.round(refWidth)
            : breakpoint === 'wide'
              ? currentAll[pageId].wideRefWidth
              : currentAll[pageId].compactRefWidth;
        const nextAll = normalizePageLayoutsMap(
          {
            ...currentAll,
            [pageId]: {
              ...currentAll[pageId],
              mode: 'free',
              ...(breakpoint === 'wide'
                ? { wideRefWidth: savedRef, wide: items }
                : { compactRefWidth: savedRef, compact: items }),
            },
          },
          prev.dashboard,
          snap,
        );
        return {
          ...prev,
          layoutSnap: snap,
          pageLayouts: nextAll,
          updatedAt: Date.now(),
        };
      });
    },
    [mutateSettings],
  );

  const resetPageLayout = useCallback(
    async (pageId: EditablePageId, breakpoint: GridBreakpointKey) => {
      mutateSettings((prev) => {
        const snap = normalizeLayoutSnapOptions(prev.layoutSnap);
        const currentAll = normalizePageLayoutsMap(prev.pageLayouts, prev.dashboard, snap);
        const defaultRef = getDefaultRefWidth(breakpoint);
        return {
          ...prev,
          layoutSnap: snap,
          pageLayouts: {
            ...currentAll,
            [pageId]: {
              ...currentAll[pageId],
              mode: 'free',
              ...(breakpoint === 'wide'
                ? { wideRefWidth: defaultRef, wide: getDefaultPageRects(pageId, 'wide') }
                : { compactRefWidth: defaultRef, compact: getDefaultPageRects(pageId, 'compact') }),
            },
          },
          updatedAt: Date.now(),
        };
      });
    },
    [mutateSettings],
  );

  const updateLayoutSnap = useCallback(
    async (patch: Partial<LayoutSnapOptions>) => {
      mutateSettings((prev) => {
        const prevSnap = normalizeLayoutSnapOptions(prev.layoutSnap);
        const nextSnap = normalizeLayoutSnapOptions({ ...prevSnap, ...patch });
        const turningOffOverlap = prevSnap.allowOverlap && !nextSnap.allowOverlap;
        return {
          ...prev,
          layoutSnap: nextSnap,
          pageLayouts: turningOffOverlap
            ? normalizePageLayoutsMap(prev.pageLayouts, prev.dashboard, nextSnap)
            : prev.pageLayouts,
          updatedAt: Date.now(),
        };
      });
    },
    [mutateSettings],
  );

  const value = useMemo<ThemeSettingsContextValue>(
    () => ({
      settings,
      effectiveTheme,
      hydrateSettings,
      getLatestSettings,
      commitSettings,
      mutateSettings,
      setPassthroughActive,
      updateSettings,
      updateFocusScreen,
      updateWallpaper,
      updatePageLayout,
      resetPageLayout,
      updateLayoutSnap,
      ensureFocusModuleEnabled,
    }),
    [
      commitSettings,
      effectiveTheme,
      ensureFocusModuleEnabled,
      getLatestSettings,
      hydrateSettings,
      mutateSettings,
      resetPageLayout,
      setPassthroughActive,
      settings,
      updateFocusScreen,
      updateLayoutSnap,
      updatePageLayout,
      updateSettings,
      updateWallpaper,
    ],
  );

  return (
    <ThemeSettingsContext.Provider value={value}>{children}</ThemeSettingsContext.Provider>
  );
}

export function useThemeSettings(): ThemeSettingsContextValue {
  const ctx = useContext(ThemeSettingsContext);
  if (!ctx) throw new Error('useThemeSettings 必须在 ThemeSettingsProvider 内使用');
  return ctx;
}
