'use client';

import { useLinkStatus } from 'next/link';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Small spinner that appears while the surrounding <Link> is navigating.
 * Must be rendered inside a next/link. Use it on links that stay on the same screen
 * (tabs, pagination), where no loading skeleton is shown.
 */
export function LinkPending({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <Loader2 className={cn('h-3.5 w-3.5 animate-spin', className)} aria-label="Loading" />;
}
