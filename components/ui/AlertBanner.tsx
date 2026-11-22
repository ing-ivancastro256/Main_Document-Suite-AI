import * as React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

export type AlertTone = 'info' | 'success' | 'warning' | 'error';

const toneStyles: Record<AlertTone, string> = {
  info: 'bg-[var(--info-bg)] text-[var(--info-text)]',
  success: 'bg-[var(--success-bg)] text-[var(--success-text)]',
  warning: 'bg-[var(--warning-bg)] text-[var(--warning-text)]',
  error: 'bg-[var(--error-bg)] text-[var(--error-text)]',
};

const toneIcons: Record<AlertTone, React.ComponentType<{ className?: string }>> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export function AlertBanner({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: AlertTone;
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const Icon = toneIcons[tone];
  return (
    <div
      role="status"
      className={cn(
        'rounded-[6px] px-4 py-3 text-sm flex items-start justify-between gap-3 border border-black/5 dark:border-white/10',
        toneStyles[tone],
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="w-4 h-4 mt-0.5 shrink-0" />
        <div className="min-w-0">
          {title && <p className="font-medium leading-snug">{title}</p>}
          <div className="text-sm leading-relaxed opacity-95">{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
