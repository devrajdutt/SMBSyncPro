export interface PaginatedResult<T> {
  visibleItems: T[];
  totalCount: number;
  shownCount: number;
  remainingCount: number;
  hasMore: boolean;
  nextBatchCount: number;
}

export const DEFAULT_PAGE_SIZE = 60;

export function paginateItems<T>(
  items: T[],
  visibleLimit: number,
  batchSize = DEFAULT_PAGE_SIZE
): PaginatedResult<T> {
  const safeLimit = Math.max(1, Math.floor(visibleLimit) || batchSize);
  const totalCount = items.length;
  const shownCount = Math.min(totalCount, safeLimit);
  const visibleItems = shownCount === totalCount ? items : items.slice(0, shownCount);
  const remainingCount = Math.max(0, totalCount - shownCount);
  const hasMore = remainingCount > 0;
  const nextBatchCount = Math.min(batchSize, remainingCount);

  return {
    visibleItems,
    totalCount,
    shownCount,
    remainingCount,
    hasMore,
    nextBatchCount,
  };
}

let cachedShortDateFormatter: Intl.DateTimeFormat | null = null;
let cachedShortTimeFormatter: Intl.DateTimeFormat | null = null;

function getShortDateFormatter(): Intl.DateTimeFormat {
  if (!cachedShortDateFormatter) {
    cachedShortDateFormatter = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  return cachedShortDateFormatter;
}

function getShortTimeFormatter(): Intl.DateTimeFormat {
  if (!cachedShortTimeFormatter) {
    cachedShortTimeFormatter = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  return cachedShortTimeFormatter;
}

export function formatShortDate(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '—';
  try {
    return getShortDateFormatter().format(timestampMs);
  } catch {
    return new Date(timestampMs).toLocaleDateString();
  }
}

export function formatShortTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '—';
  try {
    return getShortTimeFormatter().format(timestampMs);
  } catch {
    return new Date(timestampMs).toLocaleTimeString();
  }
}
