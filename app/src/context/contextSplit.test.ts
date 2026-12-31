import { describe, expect, it } from 'vitest';
import * as UiNav from './UiNavContext';
import * as ThemeWallpaper from './ThemeWallpaperContext';
import * as StudyData from './StudyDataContext';
import * as Workbench from './WorkbenchContext';

describe('WorkbenchContext split architecture', () => {
  it('exports independent providers and fine-grained hooks', () => {
    expect(typeof UiNav.UiNavProvider).toBe('function');
    expect(typeof UiNav.useToast).toBe('function');
    expect(typeof UiNav.useToastActions).toBe('function');
    expect(typeof UiNav.useStudySurface).toBe('function');
    expect(typeof UiNav.useUiNav).toBe('function');

    expect(typeof ThemeWallpaper.ThemeWallpaperProvider).toBe('function');
    expect(typeof ThemeWallpaper.useThemeWallpaper).toBe('function');
    expect(typeof ThemeWallpaper.useTranscodeProgress).toBe('function');

    expect(typeof StudyData.StudyDataProvider).toBe('function');
    expect(typeof StudyData.useStudyData).toBe('function');

    expect(typeof Workbench.WorkbenchProvider).toBe('function');
    expect(typeof Workbench.useWorkbench).toBe('function');
    expect(Workbench.useThemeWallpaper).toBe(ThemeWallpaper.useThemeWallpaper);
    expect(Workbench.useStudyData).toBe(StudyData.useStudyData);
    expect(Workbench.useUiNav).toBe(UiNav.useUiNav);
  });
});
