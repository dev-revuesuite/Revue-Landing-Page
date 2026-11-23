import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

const VARIANTS = {
  error: 'border-destructive/30 bg-destructive/10 text-destructive',
  success: 'border-positive/30 bg-positive/10 text-positive',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
  info: 'border-brand/30 bg-brand/10 text-brand',
} as const;

/** Inline message banner. Pass onDismiss to show a close button. */
export function Alert({
  variant = 'error',
  onDismiss,
  className,
  children,
}: {
  variant?: keyof typeof VARIANTS;
  onDismiss?: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-sm',
        VARIANTS[variant],
        className,
      )}
    >
      <div className="min-w-0">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
