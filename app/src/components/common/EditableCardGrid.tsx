import { useCallback, useId, useMemo, useRef, type ReactNode } from 'react';
import { EyeOff } from 'lucide-react';
import {
  EDIT_CANVAS_EXTRA_ROWS,
  GRID_GAP_PX,
  ROW_UNIT_PX,
  computeCanvasHeightPx,
  computeGridMetrics,
  mergeSubsetLayout,
  rectToPixels,
  restoreCardVisible,
} from '../../core/cardGridEngine';
import {
  getPageConstraints,
  getResolvedPageRects,
} from '../../core/pageLayouts';
import { useThemeSettings, useUiNav } from '../../context/WorkbenchContext';
import { useCardGridInteraction } from '../../hooks/useCardGridInteraction';
import { useGridBreakpoint } from '../../hooks/useGridBreakpoint';
import type { CardGridRect, EditablePageId } from '../../types/models';
import { EditableCardToolbar } from './EditableCardToolbar';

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
 * 全应用通用二维自由网格渲染器：
 * - 正常态与编辑态共享同一套绝对定位像素坐标（所见即所得，保留自由留白）；
 * - 严格按 viewport >= 768px 区分 wide(12列) 与 compact(4列) 独立布局；
 * - 容器未测量（SSR/测试）时优雅回退为 CSS Grid。
 */
export function EditableCardGrid({
  pageId,
  items,
  allowHide = false,
  emptyState,
}: EditableCardGridProps) {
  const { settings, updatePageLayout, resetPageLayout } = useThemeSettings();
  const { editingLayoutPage, setEditingLayoutPage } = useUiNav();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const patternId = useId();

  const { breakpoint, cols, containerWidth } = useGridBreakpoint(canvasRef);
  const isEditing = editingLayoutPage === pageId;

  const constraints = useMemo(
    () => getPageConstraints(pageId, breakpoint),
    [breakpoint, pageId],
  );
  const metrics = useMemo(
    () => computeGridMetrics(containerWidth, cols, ROW_UNIT_PX, GRID_GAP_PX),
    [cols, containerWidth],
  );

  const allRects = useMemo(
    () => getResolvedPageRects(settings.pageLayouts, pageId, breakpoint, settings.dashboard),
    [breakpoint, pageId, settings.dashboard, settings.pageLayouts],
  );

  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const titleMap = useMemo(() => new Map(items.map((item) => [item.id, item.title])), [items]);

  const activeRects = useMemo(
    () => allRects.filter((rect) => itemById.has(rect.id)),
    [allRects, itemById],
  );

  const handleCommitLayout = useCallback(
    (updatedSubset: CardGridRect[]) => {
      const merged = mergeSubsetLayout(allRects, updatedSubset);
      void updatePageLayout(pageId, breakpoint, merged);
    },
    [allRects, breakpoint, pageId, updatePageLayout],
  );

  const handleEnterEditMode = useCallback(() => {
    setEditingLayoutPage(pageId);
  }, [pageId, setEditingLayoutPage]);

  const handleExitEditMode = useCallback(() => {
    setEditingLayoutPage(null);
  }, [setEditingLayoutPage]);

  const interaction = useCardGridInteraction({
    layout: activeRects,
    cols,
    metrics,
    constraints,
    titleMap,
    isEditing,
    vibrateEnabled: settings.vibrateEnabled,
    onEnterEditMode: handleEnterEditMode,
    onExitEditMode: handleExitEditMode,
    onCommitLayout: handleCommitLayout,
  });

  const visibleRects = useMemo(
    () => interaction.displayLayout.filter((rect) => (allowHide ? rect.visible !== false : true)),
    [allowHide, interaction.displayLayout],
  );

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
    handleCommitLayout(next);
    if (interaction.selectedCardId === cardId) interaction.setSelectedCardId(null);
  };

  const handleRestoreCard = (cardId: string) => {
    const next = restoreCardVisible(activeRects, cardId, cols, constraints);
    handleCommitLayout(next);
    interaction.setSelectedCardId(cardId);
  };

  const canvasHeightPx = useMemo(
    () =>
      computeCanvasHeightPx(
        interaction.displayLayout,
        isEditing ? EDIT_CANVAS_EXTRA_ROWS : 0,
        ROW_UNIT_PX,
        GRID_GAP_PX,
      ),
    [interaction.displayLayout, isEditing],
  );

  const useAbsoluteCanvas = metrics.containerWidth > 0 && metrics.colWidth > 0;
  const ghostPx = interaction.ghostRect ? rectToPixels(interaction.ghostRect, metrics) : null;
  const cellPitchX = metrics.colWidth + metrics.gap;
  const cellPitchY = metrics.rowUnit + metrics.gap;

  return (
    <div className="relative w-full" onClickCapture={interaction.handleClickCapture}>
      <div className="sr-only" aria-live="polite">
        {interaction.liveAnnouncement}
      </div>

      {isEditing && (
        <EditableCardToolbar
          allowHide={allowHide}
          hiddenCards={hiddenCards}
          onRestoreCard={handleRestoreCard}
          onResetDefault={() => {
            void resetPageLayout(pageId, breakpoint);
            interaction.setSelectedCardId(null);
          }}
          onFinish={handleExitEditMode}
        />
      )}

      {!isEditing && visibleRects.length === 0 && emptyState ? (
        emptyState
      ) : (
        <div
          ref={canvasRef}
          data-grid-page={pageId}
          data-grid-breakpoint={breakpoint}
          onClick={(e) => {
            if (isEditing && e.target === e.currentTarget) {
              handleExitEditMode();
            }
          }}
          className={`relative w-full ${isEditing ? 'pb-4' : ''}`}
          style={
            useAbsoluteCanvas
              ? { minHeight: `${canvasHeightPx}px` }
              : {
                  display: 'grid',
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  gap: `${GRID_GAP_PX}px`,
                }
          }
        >
          {/* 编辑态底层淡网格辅助线（单个 SVG pattern，零额外 DOM 负担） */}
          {isEditing && useAbsoluteCanvas && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <defs>
                <pattern
                  id={patternId}
                  width={cellPitchX}
                  height={cellPitchY}
                  patternUnits="userSpaceOnUse"
                >
                  <rect
                    x={0.5}
                    y={0.5}
                    width={Math.max(0, metrics.colWidth - 1)}
                    height={Math.max(0, metrics.rowUnit - 1)}
                    rx={12}
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity={0.14}
                    strokeDasharray="4 4"
                  />
                </pattern>
              </defs>
              <rect
                width="100%"
                height="100%"
                fill={`url(#${patternId})`}
                className="text-txt"
              />
            </svg>
          )}

          {/* 拖放 / 缩放实时吸附虚线预览框 */}
          {isEditing && useAbsoluteCanvas && ghostPx && interaction.ghostRect && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 z-10 rounded-[1.25rem] border-2 border-dashed border-accent bg-accent/12 transition-[transform,width,height] duration-100 ease-out"
              style={{
                width: `${ghostPx.width}px`,
                height: `${ghostPx.height}px`,
                transform: `translate3d(${ghostPx.left}px, ${ghostPx.top}px, 0)`,
              }}
            >
              <span className="absolute right-2 top-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-white tabular-nums shadow-sm">
                {interaction.ghostRect.w} × {interaction.ghostRect.h}
              </span>
            </div>
          )}

          {visibleRects.map((rect) => {
            const item = itemById.get(rect.id);
            if (!item) return null;

            const isSelected = isEditing && interaction.selectedCardId === rect.id;
            const isDraggingThis =
              isEditing && interaction.activeCardId === rect.id && interaction.activeMode === 'drag';
            const isResizingThis =
              isEditing && interaction.activeCardId === rect.id && interaction.activeMode === 'resize';

            const px = useAbsoluteCanvas ? rectToPixels(rect, metrics) : null;
            const tx = px ? px.left + (isDraggingThis ? interaction.dragOffset.x : 0) : 0;
            const ty = px ? px.top + (isDraggingThis ? interaction.dragOffset.y : 0) : 0;

            return (
              <div
                key={rect.id}
                data-card-slot={rect.id}
                data-card-x={rect.x}
                data-card-y={rect.y}
                data-card-w={rect.w}
                data-card-h={rect.h}
                onPointerDown={(e) => interaction.handleCardPointerDown(e, rect.id)}
                className={`${
                  useAbsoluteCanvas ? 'absolute left-0 top-0' : 'relative'
                } ${
                  isDraggingThis
                    ? 'z-30 cursor-grabbing opacity-95'
                    : isResizingThis
                      ? 'z-30'
                      : isSelected
                        ? 'z-20'
                        : 'z-10'
                } ${
                  isEditing
                    ? `wb-no-callout touch-none ${!isDraggingThis ? 'cursor-grab transition-[transform,width,height] duration-150 ease-out' : ''}`
                    : ''
                }`}
                style={
                  px
                    ? {
                        width: `${px.width}px`,
                        height: `${px.height}px`,
                        transform: `translate3d(${tx}px, ${ty}px, 0)${isDraggingThis ? ' scale(1.01)' : ''}`,
                      }
                    : {
                        gridColumn: `span ${rect.w} / span ${rect.w}`,
                        minHeight: `${rect.h * ROW_UNIT_PX + Math.max(0, rect.h - 1) * GRID_GAP_PX}px`,
                      }
                }
              >
                <div
                  className={`bento-card-container h-full w-full overflow-hidden rounded-[1.25rem] flex flex-col ${
                    isSelected
                      ? 'ring-2 ring-accent ring-offset-2 ring-offset-transparent shadow-lg'
                      : isEditing
                        ? 'ring-1 ring-border-strong/70'
                        : ''
                  } ${isDraggingThis ? 'shadow-2xl' : ''}`}
                >
                  <div
                    className={`h-full w-full flex flex-col min-h-0 ${
                      isEditing ? 'wb-card-editing-content' : ''
                    }`}
                  >
                    {item.render()}
                  </div>
                </div>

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
                    className="absolute -right-2 -top-2 z-40 flex h-8 w-8 items-center justify-center rounded-full border border-border-subtle bg-card text-txt-secondary shadow-md transition hover:bg-rose-500 hover:text-white"
                  >
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}

                {/* 3 个高触控容错缩放手柄（置于 overflow-hidden 外层防裁切） */}
                {isSelected && (
                  <>
                    <button
                      type="button"
                      data-card-control="resize"
                      data-resize-handle="e"
                      aria-label={`调整${item.title}宽度`}
                      onPointerDown={(e) => interaction.handleResizePointerDown(e, rect.id, 'e')}
                      className="touch-none absolute -right-3.5 top-1/2 z-40 flex h-12 w-7 -translate-y-1/2 cursor-ew-resize items-center justify-center"
                    >
                      <span className="h-7 w-1.5 rounded-full bg-accent shadow-sm ring-2 ring-card" />
                    </button>

                    <button
                      type="button"
                      data-card-control="resize"
                      data-resize-handle="s"
                      aria-label={`调整${item.title}高度`}
                      onPointerDown={(e) => interaction.handleResizePointerDown(e, rect.id, 's')}
                      className="touch-none absolute -bottom-3.5 left-1/2 z-40 flex h-7 w-12 -translate-x-1/2 cursor-ns-resize items-center justify-center"
                    >
                      <span className="h-1.5 w-7 rounded-full bg-accent shadow-sm ring-2 ring-card" />
                    </button>

                    <button
                      type="button"
                      data-card-control="resize"
                      data-resize-handle="se"
                      aria-label={`调整${item.title}宽高`}
                      onPointerDown={(e) => interaction.handleResizePointerDown(e, rect.id, 'se')}
                      className="touch-none absolute -bottom-2.5 -right-2.5 z-40 flex h-9 w-9 cursor-nwse-resize items-center justify-center"
                    >
                      <span className="h-4 w-4 rounded-br-lg border-b-[3.5px] border-r-[3.5px] border-accent bg-transparent drop-shadow-xs" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
