import { cn } from '@/lib/cn';
import { CmsPage, Panel } from '@/components/cms/page';

/** Grey pulsing placeholder block. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-mist', className)} aria-hidden />;
}

/** Placeholder for list-style CMS screens: header, toolbar and rows. */
export function PageSkeleton() {
  return (
    <CmsPage>
      <div role="status" aria-label="Loading">
        <div className="mb-7">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="mt-2.5 h-8 w-52" />
        </div>
        <Panel className="overflow-hidden">
          <div className="border-b border-mist px-[18px] py-3">
            <Skeleton className="h-8 w-full max-w-sm" />
          </div>
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-4 border-b border-warm px-[18px] py-3.5 last:border-0"
            >
              <div className="min-w-0 flex-1">
                <Skeleton className="h-3.5 w-3/5" />
                <Skeleton className="mt-2 h-2.5 w-2/5" />
              </div>
              <Skeleton className="h-5 w-20 max-md:hidden" />
              <Skeleton className="h-3.5 w-24 max-md:hidden" />
            </div>
          ))}
        </Panel>
      </div>
    </CmsPage>
  );
}

/** Placeholder for the post editor: sticky header, writing area and side panels. */
export function EditorSkeleton() {
  return (
    <div role="status" aria-label="Loading editor">
      <div className="flex min-h-14 items-center justify-between gap-4 border-b border-mist bg-paper px-4 py-2 md:px-8">
        <Skeleton className="h-5 w-44" />
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-8 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-10 w-4/5" />
          <Skeleton className="h-5 w-3/5" />
          <div className="space-y-3 pt-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} className={cn('h-4', i % 3 === 2 ? 'w-2/3' : 'w-full')} />
            ))}
          </div>
        </div>
        <div className="space-y-5">
          <Skeleton className="h-72 w-full rounded-[10px]" />
          <Skeleton className="h-32 w-full rounded-[10px]" />
          <Skeleton className="h-28 w-full rounded-[10px]" />
        </div>
      </div>
    </div>
  );
}
