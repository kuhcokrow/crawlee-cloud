'use client';

import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-sm bg-secondary/80', className)} />;
}

/**
 * Table-shaped skeleton matching the console's `.panel` tables.
 * Prevents vertical layout shift while list endpoints resolve.
 */
export function TableSkeleton({
  rows = 6,
  cols = 5,
  className,
}: {
  rows?: number;
  cols?: number;
  className?: string;
}) {
  return (
    <div className={cn('overflow-hidden', className)} aria-busy="true" aria-label="Loading">
      <div className="flex items-center gap-4 px-5 py-2.5 border-b border-border bg-secondary/30">
        {Array.from({ length: cols }).map((_, c) => (
          <Skeleton
            key={c}
            className={cn('h-2.5', c === 0 ? 'w-24' : c === cols - 1 ? 'w-16 ml-auto' : 'w-20')}
          />
        ))}
      </div>
      <div className="divide-y divide-border/60">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-4 px-5 py-3.5">
            {Array.from({ length: cols }).map((_, c) => (
              <Skeleton
                key={c}
                className={cn(
                  'h-3.5',
                  c === 0 ? 'w-28' : c === 1 ? 'w-36' : c === cols - 1 ? 'w-16 ml-auto' : 'w-20'
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Card-grid skeleton matching the Actors / Tasks card layouts.
 */
export function CardGridSkeleton({
  count = 6,
  columns = 3,
}: {
  count?: number;
  columns?: 1 | 2 | 3;
}) {
  return (
    <div
      className={cn(
        'grid gap-3',
        columns === 1
          ? 'grid-cols-1'
          : columns === 2
            ? 'grid-cols-1 md:grid-cols-2'
            : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
      )}
      aria-busy="true"
      aria-label="Loading"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="panel p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <Skeleton className="h-8 w-8" />
            <Skeleton className="h-4 w-20" />
          </div>
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-full" />
          <div className="flex items-center gap-2 pt-2">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}
