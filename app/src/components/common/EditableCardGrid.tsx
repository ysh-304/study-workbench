import { useCallback, useMemo, useRef, type ReactNode } from 'react';
import { EyeOff } from 'lucide-react';
import {
  EDIT_CANVAS_EXTRA_PX,
  computeCanvasHeightPx,
  mergeSubsetLayout,
  normalizeLayoutSnapOptions,
  projectLayoutToWidth,
  restoreCardVisible,
} from '../../core/freeLayoutEngine';
import {
  getPageConstraints,
  getResolvedPageLayout,
} from '../../core/pageLayouts';
import { useThemeSettings, useUiNav } from '../../context/WorkbenchContext';
import { useCardGridInteraction } from '../../hooks/useCardGridInteraction';
import { useGridBreakpoint } from '../../hooks/useGridBreakpoint';
import type { CardGridRect, EditablePageId } from '../../types/models';
import { CardResizeHandles } from './CardResizeHandles';
import { EditableCardToolbar } from './EditableCardToolbar';
import { FreeLayoutGuides } from './FreeLayoutGuides';

export interface EditableCardItem {
  id: string;
  title: string;
  render: () => ReactNode;
}

interface EditableCardGridProps {
  pageId: EditablePageId;
  items: EditableCardItem[];
  allowHide?: boolean;
  emptyState?: ReactNode;
}

/**
 * 全应用通用连续像素自由布局容器（复刻 PecoFence 核心交互）：
 * - 拖动/缩放 1:1 实时跟手，磁吸齐平与激光参考线；
 * - 邻居卡片静止不动，冲突时白框预告最近空位；
 * - 仅在渲染态按比例投影到当前容器宽，不破坏原始保存参考坐标。
 */
export function EditableCardGrid({
  pageId,
  items,
  allowHide = false,
  emptyState,
}: EditableCardGridProps) {
  const { settings, updatePageLayout, resetPageLayout, updateLayoutSnap } = useThemeSettings();
  const { editingLayoutPage, setEditingLayoutPage } = useUiNav();
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const { breakpoint, containerWidth } = useGridBreakpoint(canvasRef);
  const isEditing = editingLayoutPage === pageId;
  const snapOptions = useMemo(
    () => normalizeLayoutSnapOptions(settings.layoutSnap),
    [settings.layoutSnap],
  );

  const constraints = useMemo(
    () => getPageConstraints(pageId, breakpoint),
    [breakpoint, pageId],
  );

  const resolved = useMemo(
    () =>
      getResolvedPageLayout(
        settings.pageLayouts,
        pageId,
        breakpoint,
        settings.dashboard,
        snapOptions,
      ),
    [breakpoint, pageId, settings.dashboard, settings.pageLayouts, snapOptions],
  );

  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const titleMap = useMemo(() => new Map(items.map((item) => [item.id, item.title])), [items]);

  // 仅渲染态投影（不回写 settings），确保宽窄视口切换不永久破坏用户布局
  const projectedAll = useMemo(
    () =>
      containerWidth > 0
        ? projectLayoutToWidth(
            resolved.rects,
            resolved.refWidth,
            containerWidth,
            constraints,
            snapOptions.gapPx,
            snapOptions.allowOverlap,
          )
        : resolved.rects,
    [containerWidth, constraints, resolved.rects, resolved.refWidth, snapOptions.allowOverlap, snapOptions.gapPx],
  );

  const activeRects = useMemo(
    () => projectedAll.filter((rect) => itemById.has(rect.id)),
    [itemById, projectedAll],
  );

  const commitProjectedSubset = useCallback(
    (updatedSubset: CardGridRect[]) => {
      const merged = mergeSubsetLayout(projectedAll, updatedSubset);
      const nextRef = containerWidth >= 200 ? containerWidth : resolved.refWidth;
      void updatePageLayout(pageId, breakpoint, merged, nextRef);
    },
    [breakpoint, containerWidth, pageId, projectedAll, resolved.refWidth, updatePageLayout],
  );

  const handleEnterEditMode = useCallback(() => {
    setEditingLayoutPage(pageId);
  }, [pageId, setEditingLayoutPage]);

  const handleExitEditMode = useCallback(() => {
    setEditingLayoutPage(null);
  }, [setEditingLayoutPage]);

  const canvasWidth = containerWidth > 0 ? containerWidth : resolved.refWidth;

  const interaction = useCardGridInteraction({
    layout: activeRects,
    canvasWidth,
    constraints,
    titleMap,
    snapOptions,
    isEditing,
    vibrateEnabled: settings.vibrateEnabled,
    onEnterEditMode: handleEnterEditMode,
    onExitEditMode: handleExitEditMode,
    onCommitLayout: commitProjectedSubset,
  });

  const displayRects = useMemo(() => {
    const base = activeRects.map((rect) =>
      interaction.activeCardId === rect.id && interaction.liveRect
        ? interaction.liveRect
        : rect,
    );
    return base
      .filter((rect) => (allowHide ? rect.visible !== false : true))
      .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  }, [activeRects, allowHide, interaction.activeCardId, interaction.liveRect]);

  const hiddenCards = useMemo(
    () =>
      allowHide
        ? activeRects
            .filter((rect) => rect.visible === false)
            .map((rect) => ({ id: rect.id, title: itemById.get(rect.id)?.title ?? rect.id }))
        : [],
    [activeRects, allowHide, itemById],
  );

  const handleHideCard = (cardId: string) => {
    const next = activeRects.map((rect) =>
      rect.id === cardId ? { ...rect, visible: false } : { ...rect },
    );
    commitProjectedSubset(next);
    if (interaction.selectedCardId === cardId) interaction.setSelectedCardId(null);
  };

  const handleRestoreCard = (cardId: string) => {
    const next = restoreCardVisible(
      activeRects,
      cardId,
      canvasWidth,
      snapOptions.gapPx,
      snapOptions.allowOverlap,
    );
    commitProjectedSubset(next);
    interaction.setSelectedCardId(cardId);
  };

  const canvasHeightPx = useMemo(
    () => computeCanvasHeightPx(displayRects, isEditing ? EDIT_CANVAS_EXTRA_PX : 0),
    [displayRects, isEditing],
  );

  const useAbsoluteCanvas = containerWidth > 0;

  return (
    <div className="relative w-full" onClickCapture={interaction.handleClickCapture}>
      <div className="sr-only" aria-live="polite">
        {interaction.liveAnnouncement}
      </div>

      {isEditing && (
        <EditableCardToolbar
          allowHide={allowHide}
          hiddenCards={hiddenCards}
          snapOptions={snapOptions}
          onToggleSnap={() => void updateLayoutSnap({ snapEnabled: !snapOptions.snapEnabled })}
          onToggleAllowOverlap={() =>
            void updateLayoutSnap({ allowOverlap: !snapOptions.allowOverlap })
          }
          onRestoreCard={handleRestoreCard}
          onResetDefault={() => {
            void resetPageLayout(pageId, breakpoint);
            interaction.setSelectedCardId(null);
          }}
          onFinish={handleExitEditMode}
        />
      )}

      {!isEditing && displayRects.length === 0 && emptyState ? (
        emptyState
      ) : (
        <div
          ref={canvasRef}
          data-grid-page={pageId}
          data-grid-breakpoint={breakpoint}
          data-layout-mode="free"
          onClick={(e) => {
            if (isEditing && e.target === e.currentTarget) {
              handleExitEditMode();
            }
          }}
          className={`relative w-full ${isEditing ? 'pb-4' : ''}`}
          style={
            useAbsoluteCanvas
              ? { minHeight: `${canvasHeightPx}px` }
              : { display: 'flex', flexDirection: 'column', gap: `${snapOptions.gapPx}px` }
          }
        >
          {displayRects.map((rect, stackIdx) => {
            const item = itemById.get(rect.id);
            if (!item) return null;

            const isSelected = isEditing && interaction.selectedCardId === rect.id;
            const isManipulating = isEditing && interaction.activeCardId === rect.id;
            const isDragging = isManipulating && interaction.activeMode === 'drag';
            const isResizing = isManipulating && interaction.activeMode === 'resize';

            const zIndex = isManipulating ? 45 : isSelected ? 35 : Math.min(30, 1 + stackIdx);

            return (
              <div
                key={rect.id}
                data-card-slot={rect.id}
                data-card-x={rect.x}
                data-card-y={rect.y}
                data-card-w={rect.w}
                data-card-h={rect.h}
                onPointerDown={(e) => interaction.handleCardPointerDown(e, rect.id)}
                className={`${useAbsoluteCanvas ? 'absolute left-0 top-0' : 'relative'} ${
                  isDragging
                    ? 'wb-no-callout touch-none cursor-grabbing opacity-95'
                    : isResizing
                      ? 'wb-no-callout touch-none'
                      : isEditing
                        ? 'wb-no-callout touch-none cursor-grab transition-[transform,width,height] duration-150 ease-out'
                        : ''
                }`}
                style={
                  useAbsoluteCanvas
                    ? {
                        width: `${rect.w}px`,
                        height: `${rect.h}px`,
                        transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
                        zIndex,
                      }
                    : { minHeight: `${rect.h}px`, zIndex }
                }
              >
                <div
                  className={`bento-card-container flex h-full w-full flex-col overflow-hidden rounded-[1.25rem] ${
                    isSelected
                      ? 'ring-2 ring-accent/90 shadow-lg'
                      : isEditing
                        ? 'ring-1 ring-border-strong/65'
                        : ''
                  } ${isDragging ? 'shadow-2xl' : ''}`}
                >
                  <div
                    className={`flex h-full min-h-0 w-full flex-col ${
                      isEditing ? 'wb-card-editing-content' : ''
                    }`}
                  >
                    {item.render()}
                  </div>
                </div>

                {/* 拖动或缩放实时尺寸角标 */}
                {(isDragging || isResizing) && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2.5 top-2.5 z-50 rounded-full bg-slate-900/78 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums backdrop-blur-sm"
                  >
                    {rect.w} × {rect.h}
                  </span>
                )}

                {/* 仅首页选中卡片右上角允许隐藏 */}
                {isSelected && allowHide && (
                  <button
                    type="button"
                    data-card-control="hide"
                    aria-label={`隐藏${item.title}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleHideCard(rect.id);
                    }}
                    className="absolute -right-2 -top-2 z-50 flex h-8 w-8 items-center justify-center rounded-full border border-border-subtle bg-card text-txt-secondary shadow-md transition hover:bg-rose-500 hover:text-white"
                  >
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}

                {/* 编辑态下所有卡片均支持 8 向边缘抓取缩放 */}
                {isEditing && (
                  <CardResizeHandles
                    cardId={rect.id}
                    title={item.title}
                    isSelected={isSelected}
                    onResizePointerDown={interaction.handleResizePointerDown}
                  />
                )}
              </div>
            );
          })}

          {isEditing && useAbsoluteCanvas && (
            <FreeLayoutGuides
              guides={interaction.guides}
              landingOutline={interaction.landingOutline}
            />
          )}
        </div>
      )}
    </div>
  );
}
