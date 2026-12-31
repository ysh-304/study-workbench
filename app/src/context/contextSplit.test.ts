import { describe, expect, it } from 'vitest';
import * as UiNav from './UiNavContext';
import * as ThemeSettings from './ThemeSettingsContext';
import * as WallpaperLibrary from './WallpaperLibraryContext';
import * as StudyData from './StudyDataContext';
import * as Workbench from './WorkbenchContext';

describe('WorkbenchContext split architecture', () => {
  it('exports independent providers and fine-grained hooks without legacy useWorkbench', () => {
    expect(typeof UiNav.UiNavProvider).toBe('function');
    expect(typeof UiNav.useToast).toBe('function');
    expect(typeof UiNav.useToastActions).toBe('function');
    expect(typeof UiNav.useStudySurface).toBe('function');
    expect(typeof UiNav.useUiNav).toBe('function');

    expect(typeof ThemeSettings.ThemeSettingsProvider).toBe('function');
    expect(typeof ThemeSettings.useThemeSettings).toBe('function');

    expect(typeof WallpaperLibrary.WallpaperLibraryProvider).toBe('function');
    expect(typeof WallpaperLibrary.useWallpaperLibrary).toBe('function');
    expect(typeof WallpaperLibrary.useTranscodeProgress).toBe('function');

    expect(typeof StudyData.StudyDataProvider).toBe('function');
    expect(typeof StudyData.useStudyData).toBe('function');

    expect(typeof Workbench.WorkbenchProvider).toBe('function');
    expect('useWorkbench' in Workbench).toBe(false);
    expect(Workbench.useThemeSettings).toBe(ThemeSettings.useThemeSettings);
    expect(Workbench.useWallpaperLibrary).toBe(WallpaperLibrary.useWallpaperLibrary);
    expect(Workbench.useTranscodeProgress).toBe(WallpaperLibrary.useTranscodeProgress);
    expect(Workbench.useStudyData).toBe(StudyData.useStudyData);
    expect(Workbench.useUiNav).toBe(UiNav.useUiNav);
  });
});
