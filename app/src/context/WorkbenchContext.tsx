import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { loadWorkbenchData } from '../db/database';
import { StudyDataProvider, useStudyData } from './StudyDataContext';
import { ThemeSettingsProvider, useThemeSettings } from './ThemeSettingsContext';
import {
  UiNavProvider,
  useStudySurface,
  useToast,
  useToastActions,
  useUiNav,
  type ToastMessage,
} from './UiNavContext';
import {
  WallpaperLibraryProvider,
  useTranscodeProgress,
  useWallpaperLibrary,
} from './WallpaperLibraryContext';

export type { ToastMessage };
export {
  useStudyData,
  useStudySurface,
  useThemeSettings,
  useToast,
  useToastActions,
  useTranscodeProgress,
  useUiNav,
  useWallpaperLibrary,
};

function WorkbenchHydrator({
  onReady,
  children,
}: {
  onReady: () => void;
  children: ReactNode;
}) {
  const { pushToast } = useToastActions();
  const { hydrateSettings } = useThemeSettings();
  const { hydrateWebMediaBlobs } = useWallpaperLibrary();
  const { hydrateStudyData } = useStudyData();

  useEffect(() => {
    let alive = true;
    loadWorkbenchData()
      .then((loaded) => {
        if (!alive) return;
        hydrateSettings(loaded.settings);
        hydrateWebMediaBlobs(loaded.mediaBlobs);
        hydrateStudyData(loaded);
        onReady();
      })
      .catch(() => {
        if (!alive) return;
        pushToast('本地数据库初始化失败，请检查浏览器存储权限', 'error');
        onReady();
      });
    return () => {
      alive = false;
    };
  }, [hydrateSettings, hydrateStudyData, hydrateWebMediaBlobs, onReady, pushToast]);

  return <>{children}</>;
}

/**
 * 分层组合 Provider：
 * - UiNavProvider（Toast / 导航 / StudySurface boolean 切片）
 * - ThemeSettingsProvider（主题 / 配置 / 液态玻璃 DOM 同步）
 * - WallpaperLibraryProvider（原生资产 / SAF 目录 / 系统透传 / 独立 TranscodeProgressContext）
 * - StudyDataProvider（科目 / 待办 / 专注记录 / 打卡 / 笔记）
 */
export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const handleReady = useCallback(() => setReady(true), []);

  return (
    <UiNavProvider>
      <ThemeSettingsProvider>
        <WallpaperLibraryProvider ready={ready}>
          <StudyDataProvider ready={ready}>
            <WorkbenchHydrator onReady={handleReady}>{children}</WorkbenchHydrator>
          </StudyDataProvider>
        </WallpaperLibraryProvider>
      </ThemeSettingsProvider>
    </UiNavProvider>
  );
}
