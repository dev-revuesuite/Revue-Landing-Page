import * as React from 'react';
import { cn } from '@/lib/cn';

const WIDTHS = {
  full: '',
  medium: 'max-w-5xl',
  narrow: 'max-w-3xl',
} as const;

/** Standard padding and width for every CMS screen. */
export function CmsPage({
  width = 'full',
  className,
  children,
}: {
  width?: keyof typeof WIDTHS;
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={cn('px-4 py-6 md:px-8', WIDTHS[width], className)}>{children}</div>;
}

/** Breadcrumb line, serif title, optional description and right-aligned actions. */
export function PageHeader({
  section = 'Workspace',
  title,
  heading,
  description,
  actions,
}: {
  section?: string;
  /** Short name used in the breadcrumb. */
  title: string;
  /** Overrides the big heading when it should differ from the breadcrumb name. */
  heading?: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="text-xs text-stone">
          {section} · {title}
        </p>
        <h1 className="headline-serif mt-1 text-[28px] leading-tight">{heading ?? title}</h1>
        {description && <p className="mt-1 text-[13px] text-stone">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Bordered white panel used for tables and grouped content. */
export function Panel({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('rounded-[10px] border border-mist bg-paper', className)}>{children}</div>
  );
}
