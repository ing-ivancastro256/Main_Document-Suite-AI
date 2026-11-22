import * as React from 'react';
import { cn } from '@/lib/utils';

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'border border-dashed border-[var(--border)] rounded-[8px] px-6 py-12 text-center flex flex-col items-center justify-center',
        className
      )}
    >
      <div className="w-11 h-11 rounded-[8px] bg-[var(--surface-secondary)] flex items-center justify-center text-[var(--text-muted)] mb-3">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="text-base font-medium text-[var(--text)]">{title}</h3>
      <p className="mt-1.5 text-sm text-[var(--text-muted)] max-w-md leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
