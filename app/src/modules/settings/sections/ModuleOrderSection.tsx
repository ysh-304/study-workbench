import { ArrowDown, ArrowUp, Puzzle } from 'lucide-react';
import {
  TOGGLEABLE_MODULE_IDS,
  getModuleById,
  moveModuleOrder,
  toggleModuleEnabled,
} from '../../../core/moduleRegistry';
import type { BuiltinToggleableModuleId } from '../../../types/models';

interface ModuleOrderSectionProps {
  enabledModules: BuiltinToggleableModuleId[];
  onChange: (nextModules: BuiltinToggleableModuleId[]) => void;
}

/** 可插拔模块开关与排序区块 */
export function ModuleOrderSection({ enabledModules, onChange }: ModuleOrderSectionProps) {
  return (
    <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
      <div className="flex shrink-0 items-center gap-2 text-sm font-bold text-txt">
        <Puzzle className="h-4 w-4 text-accent" aria-hidden="true" />
        <span>模块开关与排序</span>
      </div>

      <div className="wb-scroller min-h-0 flex-1 space-y-2 overflow-y-auto pt-3">
        {enabledModules.map((id, idx) => {
          const meta = getModuleById(id);
          return (
            <div
              key={id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-elevated/60 px-3.5 py-2.5"
            >
              <span className="text-sm font-semibold text-txt">{meta.label}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onChange(moveModuleOrder(enabledModules, id, 'up'))}
                  aria-label={`上移${meta.label}`}
                  className="wb-btn wb-btn-ghost h-8 w-8 p-0"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={idx === enabledModules.length - 1}
                  onClick={() => onChange(moveModuleOrder(enabledModules, id, 'down'))}
                  aria-label={`下移${meta.label}`}
                  className="wb-btn wb-btn-ghost h-8 w-8 p-0"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(toggleModuleEnabled(enabledModules, id))}
                  className="wb-btn wb-btn-outline h-8 px-3 text-xs text-rose-600 dark:text-rose-400"
                >
                  隐藏
                </button>
              </div>
            </div>
          );
        })}

        {TOGGLEABLE_MODULE_IDS.filter((id) => !enabledModules.includes(id)).map((id) => {
          const meta = getModuleById(id);
          return (
            <div
              key={id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-border-strong px-3.5 py-2.5"
            >
              <span className="text-sm font-medium text-txt-muted">{meta.label}</span>
              <button
                type="button"
                onClick={() => onChange(toggleModuleEnabled(enabledModules, id))}
                className="wb-btn wb-btn-primary h-8 px-3 text-xs"
              >
                启用
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
