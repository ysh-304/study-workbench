import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { AccentPreset, GlobalWallpaperSettings, ThemeMode } from '../types/models';

export interface AccentPalette {
  id: AccentPreset;
  label: string;
  swatch: string;
  light: {
    accent: string;
    accentRgb: string;
    accentHover: string;
    accentSoft: string;
    statusBar: string;
    heatmap: [string, string, string, string];
  };
  dark: {
    accent: string;
    accentRgb: string;
    accentHover: string;
    accentSoft: string;
    statusBar: string;
    heatmap: [string, string, string, string];
  };
}

export const ACCENT_PRESETS: AccentPalette[] = [
  {
    id: 'sky',
    label: '海屿晴蓝',
    swatch: '#2563eb',
    light: {
      accent: '#2563eb',
      accentRgb: '37 99 235',
      accentHover: '#1d4ed8',
      accentSoft: '#ebf2ff',
      statusBar: '#1d4ed8',
      heatmap: ['#c7e9fb', '#38bdf8', '#2563eb', '#312e81'],
    },
    dark: {
      accent: '#3b82f6',
      accentRgb: '59 130 246',
      accentHover: '#60a5fa',
      accentSoft: 'rgba(59, 130, 246, 0.2)',
      statusBar: '#0b1120',
      heatmap: ['#164e63', '#0284c7', '#3b82f6', '#818cf8'],
    },
  },
  {
    id: 'indigo',
    label: '星河靛蓝',
    swatch: '#4f46e5',
    light: {
      accent: '#4f46e5',
      accentRgb: '79 70 229',
      accentHover: '#4338ca',
      accentSoft: '#e0e7ff',
      statusBar: '#4338ca',
      heatmap: ['#c7d2fe', '#818cf8', '#4f46e5', '#312e81'],
    },
    dark: {
      accent: '#6366f1',
      accentRgb: '99 102 241',
      accentHover: '#818cf8',
      accentSoft: 'rgba(99, 102, 241, 0.2)',
      statusBar: '#0f1117',
      heatmap: ['#312e81', '#4338ca', '#6366f1', '#a5b4fc'],
    },
  },
  {
    id: 'emerald',
    label: '森语翠绿',
    swatch: '#059669',
    light: {
      accent: '#059669',
      accentRgb: '5 150 105',
      accentHover: '#047857',
      accentSoft: '#d1fae5',
      statusBar: '#047857',
      heatmap: ['#a7f3d0', '#34d399', '#059669', '#065f46'],
    },
    dark: {
      accent: '#10b981',
      accentRgb: '16 185 129',
      accentHover: '#34d399',
      accentSoft: 'rgba(16, 185, 129, 0.18)',
      statusBar: '#0f1117',
      heatmap: ['#064e3b', '#047857', '#10b981', '#6ee7b7'],
    },
  },
  {
    id: 'amber',
    label: '暖陶琥珀',
    swatch: '#d97706',
    light: {
      accent: '#d97706',
      accentRgb: '217 119 6',
      accentHover: '#b45309',
      accentSoft: '#fef3c7',
      statusBar: '#b45309',
      heatmap: ['#fde68a', '#fbbf24', '#d97706', '#92400e'],
    },
    dark: {
      accent: '#f59e0b',
      accentRgb: '245 158 11',
      accentHover: '#fbbf24',
      accentSoft: 'rgba(245, 158, 11, 0.18)',
      statusBar: '#0f1117',
      heatmap: ['#78350f', '#b45309', '#f59e0b', '#fcd34d'],
    },
  },
];

export function resolveEffectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function getAccentPalette(id?: AccentPreset): AccentPalette {
  return ACCENT_PRESETS.find((item) => item.id === id) ?? ACCENT_PRESETS[0];
}

export function applyThemeToDom(
  mode: ThemeMode,
  accent: AccentPreset,
  wallpaper?: GlobalWallpaperSettings,
  nativePassthrough?: boolean,
): 'light' | 'dark' {
  const effective = resolveEffectiveTheme(mode);
  const root = document.documentElement;
  root.classList.toggle('dark', effective === 'dark');
  root.classList.toggle('light', effective === 'light');
  root.style.colorScheme = mode === 'system' ? 'light dark' : effective;

  const glassActive = Boolean(wallpaper && wallpaper.source !== 'none');
  const passthrough = Boolean(
    glassActive && wallpaper?.source === 'system-live' && nativePassthrough,
  );
  root.classList.toggle('wb-glass', glassActive);
  root.classList.toggle('wb-passthrough', passthrough);

  if (glassActive && wallpaper) {
    const effBlur = wallpaper.reduceBlur ? 0 : Math.round(wallpaper.glassBlurPx);
    const cardAlpha = wallpaper.glassOpacity;
    root.style.setProperty('--glass-blur', `${effBlur}px`);
    root.style.setProperty('--glass-saturate', effBlur === 0 ? '1' : '1.65');
    root.style.setProperty('--glass-card-alpha', cardAlpha.toFixed(2));
    root.style.setProperty('--glass-sidebar-alpha', Math.min(0.92, cardAlpha + 0.04).toFixed(2));
    root.style.setProperty('--glass-header-alpha', Math.min(0.9, cardAlpha + 0.02).toFixed(2));
    root.style.setProperty('--glass-dialog-alpha', Math.min(0.92, cardAlpha + 0.2).toFixed(2));
    root.style.setProperty(
      '--glass-elevated-alpha',
      Math.max(0.12, Math.min(0.58, cardAlpha * 0.62)).toFixed(2),
    );
  } else {
    root.style.removeProperty('--glass-blur');
    root.style.removeProperty('--glass-saturate');
    root.style.removeProperty('--glass-card-alpha');
    root.style.removeProperty('--glass-sidebar-alpha');
    root.style.removeProperty('--glass-header-alpha');
    root.style.removeProperty('--glass-dialog-alpha');
    root.style.removeProperty('--glass-elevated-alpha');
  }

  const palette = getAccentPalette(accent);
  const tokens = effective === 'dark' ? palette.dark : palette.light;
  root.style.setProperty('--accent', tokens.accent);
  root.style.setProperty('--accent-rgb', tokens.accentRgb);
  root.style.setProperty('--accent-hover', tokens.accentHover);
  root.style.setProperty('--accent-soft', tokens.accentSoft);
  root.style.setProperty('--heatmap-1', tokens.heatmap[0]);
  root.style.setProperty('--heatmap-2', tokens.heatmap[1]);
  root.style.setProperty('--heatmap-3', tokens.heatmap[2]);
  root.style.setProperty('--heatmap-4', tokens.heatmap[3]);

  if (Capacitor.isNativePlatform()) {
    if (glassActive) {
      const style = effective === 'dark' ? Style.Dark : Style.Light;
      const bg = effective === 'dark' ? '#0b1120' : '#eef2f7';
      void StatusBar.setStyle({ style }).catch(() => {});
      void StatusBar.setBackgroundColor({ color: bg }).catch(() => {});
    } else {
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      void StatusBar.setBackgroundColor({ color: tokens.statusBar }).catch(() => {});
    }
  }
  return effective;
}
