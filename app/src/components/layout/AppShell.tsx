import type { ReactNode } from 'react';
import {
  Check,
  LockKeyhole,
  Maximize2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  SlidersHorizontal,
  Sun,
  Timer,
} from 'lucide-react';
import { getModuleById, getOrderedEnabledModules } from '../../core/moduleRegistry';
import { useFocusClock, useFocusState } from '../../context/FocusContext';
import { useThemeWallpaper, useUiNav } from '../../context/WorkbenchContext';
import { formatTimerSeconds, getLocalDateKey } from '../../utils/dateStats';
import { CommandPalette } from './CommandPalette';
import { StudyBackdrop } from './StudyBackdrop';

function LiveFocusPill({ translucent }: { translucent: boolean }) {
  const { active, isForceLockActive } = useFocusState();
  const { displaySec } = useFocusClock();
  const { setActiveModule } = useUiNav();

  if (!active) return null;

  return (
    <button
      type="button"
      onClick={() => setActiveModule('focus')}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold tabular-nums transition ${
        translucent
          ? 'border border-white/25 bg-white/15 text-white hover:bg-white/25'
          : 'bg-accent text-white hover:bg-accent-hover'
      }`}
    >
      {isForceLockActive ? (
        <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <Timer className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{formatTimerSeconds(displaySec)}</span>
    </button>
  );
}

export function AppShell({
  children,
  hasUpdateBadge = false,
}: {
  children: ReactNode;
  hasUpdateBadge?: boolean;
}) {
  const { settings, effectiveTheme, updateSettings } = useThemeWallpaper();
  const {
    activeModule,
    setActiveModule,
    isImmersive,
    setIsImmersive,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    dashboardEditMode,
    setDashboardEditMode,
    setCommandPaletteOpen,
  } = useUiNav();

  const todayKey = getLocalDateKey();

  const enabledModules = getOrderedEnabledModules(settings.enabledModules);
  const navItems = [
    getModuleById('dashboard'),
    ...enabledModules,
    getModuleById('settings'),
  ];
  const currentMeta = getModuleById(activeModule);
  const isStudySurface = activeModule === 'focus' || isImmersive;
  const isGlassSurface = settings.wallpaper.source !== 'none';

  return (
    <div className="relative flex h-dvh w-full overflow-hidden">
      <StudyBackdrop />
      <CommandPalette />

      {/* Pad 及桌面侧栏 */}
      {!isImmersive && (
        <aside
          className={`relative z-20 hidden shrink-0 flex-col border-r transition-[width] duration-200 md:flex ${
            sidebarCollapsed ? 'w-[72px]' : 'w-[216px]'
          } ${
            isStudySurface
              ? 'border-white/15 bg-slate-950/38 text-white backdrop-blur-xl'
              : 'wb-glass-chrome border-border-subtle bg-sidebar text-txt'
          }`}
          style={{
            paddingTop: 'var(--safe-top)',
            paddingBottom: 'var(--safe-bottom)',
            paddingLeft: 'var(--safe-left)',
          }}
        >
          <div className="flex h-16 shrink-0 items-center gap-2.5 px-4">
            <img
              src="/app-icon.png"
              alt="学习工作台"
              className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-amber-400/35"
            />
            {!sidebarCollapsed && (
              <span className="truncate text-[15px] font-bold tracking-tight">学习工作台</span>
            )}
          </div>

          <nav className="wb-scroller flex-1 space-y-1 overflow-y-auto px-2.5 py-2" aria-label="主导航">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              const iconColor = isStudySurface
                ? active
                  ? 'text-white'
                  : 'text-white/75'
                : active
                  ? 'text-accent'
                  : item.iconColorClass ?? 'text-txt-secondary';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveModule(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`touch-min flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${
                    sidebarCollapsed ? 'justify-center px-0' : ''
                  } ${
                    active
                      ? isStudySurface
                        ? 'bg-white/20 font-semibold text-white'
                        : 'bg-accent-soft font-semibold text-accent'
                      : isStudySurface
                        ? 'font-medium text-white/75 hover:bg-white/10 hover:text-white'
                        : 'font-medium text-txt-secondary hover:bg-hover hover:text-txt'
                  }`}
                >
                  <span className={`relative shrink-0 ${iconColor}`}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    {item.id === 'settings' && hasUpdateBadge && (
                      <span
                        aria-label="发现新版本"
                        className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-sidebar"
                      />
                    )}
                  </span>
                  {!sidebarCollapsed && (
                    <span className="flex min-w-0 flex-1 items-center justify-between gap-1.5">
                      <span className="truncate">{item.label}</span>
                      {item.id === 'settings' && hasUpdateBadge && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0 space-y-2 border-t px-2.5 py-3 border-current/10">
            {!sidebarCollapsed && (
              <div className="px-1">
                <LiveFocusPill translucent={isStudySurface} />
              </div>
            )}
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
              className={`touch-min flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              } ${
                isStudySurface
                  ? 'text-white/75 hover:bg-white/10 hover:text-white'
                  : 'text-txt-muted hover:bg-hover hover:text-txt'
              }`}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <>
                  <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                  <span>收起侧栏</span>
                </>
              )}
            </button>
          </div>
        </aside>
      )}

      {/* 右侧主内容区 */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* 顶栏（沉浸态隐藏） */}
        {!isImmersive && (
          <header
            className={`flex shrink-0 items-center justify-between gap-2 px-4 md:px-5 lg:px-6 ${
              isStudySurface
                ? 'border-b border-white/15 bg-slate-950/32 text-white backdrop-blur-xl'
                : 'wb-glass-chrome border-b border-border-subtle/70 bg-[var(--bg-header)] text-txt backdrop-blur-md'
            }`}
            style={{
              paddingTop: 'var(--safe-top)',
              paddingRight: 'max(1rem, var(--safe-right))',
              height: 'calc(3.75rem + var(--safe-top))',
            }}
          >
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h1 className="truncate text-lg font-bold tracking-tight">{currentMeta.label}</h1>
              {activeModule === 'dashboard' && (
                <span className="hidden truncate text-xs font-medium text-txt-muted tabular-nums sm:inline">
                  {todayKey} · 已启用 {settings.enabledModules.length} 个模块
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <LiveFocusPill translucent={isStudySurface} />

              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                aria-label="打开全局检索"
                className={`touch-min inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium transition sm:w-44 lg:w-52 ${
                  isStudySurface
                    ? 'border-white/20 bg-white/10 text-white/90 hover:bg-white/20'
                    : 'border-border-subtle bg-card text-txt-muted shadow-xs hover:border-border-strong hover:text-txt'
                }`}
              >
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden truncate sm:inline">检索</span>
              </button>

              {isStudySurface && settings.enabledModules.includes('focus') && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveModule('focus');
                    setIsImmersive(true);
                  }}
                  aria-label="进入全屏沉浸自习室"
                  className="touch-min inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition hover:bg-white/15"
                >
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  void updateSettings({ theme: effectiveTheme === 'dark' ? 'light' : 'dark' })
                }
                aria-label={effectiveTheme === 'dark' ? '切换浅色主题' : '切换深色主题'}
                className={`touch-min inline-flex h-9 w-9 items-center justify-center rounded-full border transition ${
                  isStudySurface
                    ? 'border-white/15 bg-white/10 text-white/90 hover:bg-white/20'
                    : 'border-border-subtle bg-card text-txt-secondary hover:bg-hover hover:text-txt'
                }`}
              >
                {effectiveTheme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {activeModule === 'dashboard' && (
                <button
                  type="button"
                  onClick={() => setDashboardEditMode(!dashboardEditMode)}
                  aria-label={dashboardEditMode ? '完成首页布局' : '自定义首页布局'}
                  className={`touch-min inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                    dashboardEditMode
                      ? 'border-accent bg-accent text-white hover:bg-accent-hover'
                      : 'border-border-subtle bg-card text-txt hover:bg-hover'
                  }`}
                >
                  {dashboardEditMode ? (
                    <>
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">完成布局</span>
                    </>
                  ) : (
                    <>
                      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">自定义首页</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </header>
        )}

        <main
          className={`app-scroll-region wb-scroller min-h-0 flex-1 overflow-y-auto overflow-x-hidden ${
            isImmersive ? '' : 'px-4 py-4 pb-24 md:px-5 md:py-4 md:pb-8 lg:px-6'
          }`}
        >
          <div className={isImmersive ? 'h-full w-full' : 'mx-auto w-full max-w-[1440px] wb-fade-in'}>
            {children}
          </div>
        </main>

        {/* 手机底部导航栏（沉浸态隐藏） */}
        {!isImmersive && (
          <nav
            aria-label="底部导航"
            className={`fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t px-1 pt-1.5 backdrop-blur-xl md:hidden ${
              isStudySurface
                ? 'border-white/15 bg-slate-950/65 text-white'
                : isGlassSurface
                  ? 'wb-glass-chrome border-border-subtle bg-sidebar text-txt'
                  : 'border-border-subtle bg-sidebar/92 text-txt'
            }`}
            style={{
              paddingBottom: 'max(0.5rem, var(--safe-bottom))',
              paddingLeft: 'max(0.25rem, var(--safe-left))',
              paddingRight: 'max(0.25rem, var(--safe-right))',
            }}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveModule(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-medium transition ${
                    active
                      ? isStudySurface
                        ? 'text-sky-300'
                        : 'text-accent'
                      : isStudySurface
                        ? 'text-white/70'
                        : 'text-txt-muted'
                  }`}
                >
                  <span className="relative">
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                    {item.id === 'settings' && hasUpdateBadge && (
                      <span
                        aria-label="发现新版本"
                        className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500"
                      />
                    )}
                  </span>
                  <span className="truncate">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
