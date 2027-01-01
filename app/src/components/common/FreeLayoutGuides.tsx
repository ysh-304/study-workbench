import type { GuideLine } from '../../core/freeLayoutEngine';
import type { CardGridRect } from '../../types/models';

const OVERHANG_PX = 12;

interface FreeLayoutGuidesProps {
  guides: GuideLine[];
  landingOutline: CardGridRect | null;
}

/**
 * 复刻 PecoFence `drag_guides.rs` 与 `drop_preview`：
 * 1. 拖动或缩放齐平时显示两端渐隐细参考线；
 * 2. 压到其他卡片且关闭「允许重叠」时显示圆角落点白框。
 */
export function FreeLayoutGuides({ guides, landingOutline }: FreeLayoutGuidesProps) {
  return (
    <>
      {landingOutline && (
        <div
          aria-hidden="true"
          data-drop-outline="true"
          className="wb-drop-outline pointer-events-none absolute left-0 top-0 z-10 transition-[transform,width,height] duration-100 ease-out"
          style={{
            width: `${landingOutline.w}px`,
            height: `${landingOutline.h}px`,
            transform: `translate3d(${landingOutline.x}px, ${landingOutline.y}px, 0)`,
          }}
        />
      )}

      {guides.map((line, idx) => {
        const key = `${line.vertical ? 'v' : 'h'}-${line.kind}-${line.at}-${idx}`;
        const centerCls = line.kind === 'center' ? 'wb-guide-line-center' : '';
        if (line.vertical) {
          const top = Math.max(0, line.from - OVERHANG_PX);
          const height = Math.max(24, line.to - line.from + OVERHANG_PX * 2);
          return (
            <div
              key={key}
              aria-hidden="true"
              data-guide-line="vertical"
              className={`wb-guide-line-v ${centerCls} pointer-events-none absolute left-0 top-0 z-50`}
              style={{
                height: `${height}px`,
                transform: `translate3d(${line.at - 1.5}px, ${top}px, 0)`,
              }}
            />
          );
        }
        const left = Math.max(0, line.from - OVERHANG_PX);
        const width = Math.max(24, line.to - line.from + OVERHANG_PX * 2);
        return (
          <div
            key={key}
            aria-hidden="true"
            data-guide-line="horizontal"
            className={`wb-guide-line-h ${centerCls} pointer-events-none absolute left-0 top-0 z-50`}
            style={{
              width: `${width}px`,
              transform: `translate3d(${left}px, ${line.at - 1.5}px, 0)`,
            }}
          />
        );
      })}
    </>
  );
}
