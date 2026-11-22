import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

const toneClasses: Record<StatusTone, string> = {
  neutral:
    'bg-[var(--surface-secondary)] text-[var(--text-muted)] border-[var(--border)]',
  info: 'bg-[var(--info-bg)] text-[var(--info-text)] border-transparent',
  success: 'bg-[var(--success-bg)] text-[var(--success-text)] border-transparent',
  warning: 'bg-[var(--warning-bg)] text-[var(--warning-text)] border-transparent',
  error: 'bg-[var(--error-bg)] text-[var(--error-text)] border-transparent',
};

const toneIconMap: Record<StatusTone, React.ComponentType<{ className?: string }>> = {
  neutral: Clock,
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export function StatusBadge({
  tone = 'neutral',
  label,
  className,
}: {
  tone?: StatusTone;
  label: string;
  className?: string;
}) {
  const Icon = toneIconMap[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border text-xs font-medium whitespace-nowrap shrink-0',
        toneClasses[tone],
        className
      )}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
