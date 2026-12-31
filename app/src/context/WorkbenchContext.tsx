import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { loadWorkbenchData } from '../db/database';
import { StudyDataProvider, useStudyData } from './StudyDataContext';
import {
  ThemeWallpaperProvider,
  useThemeWallpaper,
  useTranscodeProgress,
} from './ThemeWallpaperContext';
import {
  UiNavProvider,
  useStudySurface,
  useToast,
  useToastActions,
  useUiNav,
  type ToastMessage,
} from './UiNavContext';

export type { ToastMessage };
export {
  useStudyData,
  useStudySurface,
  useThemeWallpaper,
  useToast,
  useToastActions,
  useTranscodeProgress,
  useUiNav,
};

function WorkbenchHydrator({
  onReady,
  children,
}: {
  onReady: () => void;
  children: ReactNode;
}) {
  const { pushToast } = useToastActions();
  const { hydrateThemeState } = useThemeWallpaper();
  const { hydrateStudyData } = useStudyData();

  useEffect(() => {
    let alive = true;
    loadWorkbenchData()
      .then((loaded) => {
        if (!alive) return;
        hydrateThemeState(loaded.settings, loaded.mediaBlobs);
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
  }, [hydrateStudyData, hydrateThemeState, onReady, pushToast]);

  return <>{children}</>;
}

/**
 * 轻量组合 Provider：
 * - UiNavProvider（Toast / 导航 / StudySurface boolean 切片）
 * - ThemeWallpaperProvider（主题 / 壁纸 / 原生资产 / 独立 TranscodeProgressContext）
 * - StudyDataProvider（科目 / 待办 / 专注记录 / 打卡 / 笔记，无常驻全库序列化）
 */
export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const handleReady = useCallback(() => setReady(true), []);

  return (
    <UiNavProvider>
      <ThemeWallpaperProvider ready={ready}>
        <StudyDataProvider ready={ready}>
          <WorkbenchHydrator onReady={handleReady}>{children}</WorkbenchHydrator>
        </StudyDataProvider>
      </ThemeWallpaperProvider>
    </UiNavProvider>
  );
}

/** 轻量聚合兼容 Hook；高频更新组件应优先使用 useToast / useStudySurface / useThemeWallpaper / useStudyData */
export function useWorkbench() {
  const ui = useUiNav();
  const toast = useToast();
  const toastActions = useToastActions();
  const theme = useThemeWallpaper();
  const data = useStudyData();
  const transcodeProgress = useTranscodeProgress();
  return {
    ...ui,
    ...toast,
    ...toastActions,
    ...theme,
    ...data,
    transcodeProgress,
  };
}
