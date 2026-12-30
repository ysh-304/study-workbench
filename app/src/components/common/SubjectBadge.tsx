import {
  BookOpen,
  Brain,
  Calculator,
  Code2,
  FileText,
  FlaskConical,
  GraduationCap,
  Languages,
  Layers,
  PenTool,
  Sunrise,
  Target,
  type LucideIcon,
} from 'lucide-react';
import type { Subject } from '../../types/models';

const ICON_MAP: Record<string, LucideIcon> = {
  Calculator,
  BookOpen,
  GraduationCap,
  FileText,
  Code2,
  Languages,
  FlaskConical,
  Brain,
  PenTool,
  Target,
  Sunrise,
  Layers,
};

export function SubjectIcon({ name, className = 'h-3.5 w-3.5' }: { name: string; className?: string }) {
  const Icon = ICON_MAP[name] ?? Layers;
  return <Icon className={className} aria-hidden="true" />;
}

export function SubjectBadge({ subject }: { subject?: Subject }) {
  if (!subject) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{
        backgroundColor: `${subject.color}1a`,
        color: subject.color,
      }}
    >
      <SubjectIcon name={subject.icon} className="h-3 w-3" />
      <span>{subject.name}</span>
    </span>
  );
}
