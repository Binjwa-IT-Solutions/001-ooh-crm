import { useCallback, useEffect, useState } from 'react';

import { readPaymentsCache, writePaymentsCache } from '../components/PaymentsShell';

const DEFAULT_PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 300;

/** What is asked of the server. Search and filters apply to the whole list, not the page. */
export interface PagedQuery<F> {
  page: number;
  pageSize: number;
  search: string;
  filters: F;
}

/** The parts every Payments list response has. */
export interface PagedTotals {
  total: number;
  totalAmount: number;
  reconciledCount: number;
  totalPages: number;
}

const keyOf = (q: PagedQuery<unknown>) => JSON.stringify([q.page, q.pageSize, q.search, q.filters]);

/**
 * One page of a list that the server searches, filters and adds up; shared by the three
 * Payments tabs. `load` and `defaults` must be constants outside the component.
 * The first page with no search or filter is cached, so switching tabs doesn't flash.
 */
export function usePagedList<R extends PagedTotals, F extends Record<string, string>>(
  cacheKey: string,
  load: (query: PagedQuery<F>) => Promise<R>,
  defaults: F,
) {
  const defaultQuery: PagedQuery<F> = { page: 1, pageSize: DEFAULT_PAGE_SIZE, search: '', filters: defaults };
  const defaultKey = keyOf(defaultQuery);

  // A new object here is a new request, even with the same values (that is what refresh does).
  const [query, setQuery] = useState(defaultQuery);
  // What is typed; it reaches `query` once typing stops.
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState<{ key: string; result: R } | null>(() => {
    const cached = readPaymentsCache<R>(cacheKey);
    return cached ? { key: defaultKey, result: cached } : null;
  });
  // The last request that finished, and why it failed if it did.
  const [settled, setSettled] = useState<{ query: PagedQuery<F>; error: string | null } | null>(null);
  // Goes up when entries may have changed, so the tab counts reload (not on every search).
  const [version, setVersion] = useState(0);

  useEffect(() => {
    // A reply to an earlier request must not replace a newer one.
    let outdated = false;
    load(query)
      .then((result) => {
        if (outdated) return;
        // The page is gone, e.g. its last entry was deleted: go to the last one there is.
        if (query.page > result.totalPages) {
          setQuery((q) => ({ ...q, page: result.totalPages }));
          return;
        }
        const key = keyOf(query);
        if (key === defaultKey) writePaymentsCache(cacheKey, result);
        setShown({ key, result });
        setSettled({ query, error: null });
      })
      .catch((err: unknown) => {
        if (outdated) return;
        const message = err instanceof Error ? err.message : (err as { message?: string })?.message;
        setSettled({ query, error: message || 'Could not load the list' });
      });
    return () => {
      outdated = true;
    };
  }, [query, load, cacheKey, defaultKey]);

  useEffect(() => {
    const text = search.trim();
    const timer = setTimeout(() => {
      setQuery((q) => (q.search === text ? q : { ...q, search: text, page: 1 }));
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const refresh = useCallback(() => {
    setQuery((q) => ({ ...q }));
    setVersion((v) => v + 1);
  }, []);

  const loading = settled?.query !== query;

  return {
    /** The latest result, or null before the first load. */
    result: shown?.result ?? null,
    page: query.page,
    pageSize: query.pageSize,
    setPage: (page: number) => setQuery((q) => ({ ...q, page })),
    setPageSize: (pageSize: number) => setQuery((q) => ({ ...q, pageSize, page: 1 })),
    search,
    setSearch,
    filters: query.filters,
    setFilter: (name: keyof F, value: string) =>
      setQuery((q) => ({ ...q, page: 1, filters: { ...q.filters, [name]: value } })),
    /** A search or filter is on. */
    narrowed: query.search !== '' || JSON.stringify(query.filters) !== JSON.stringify(defaults),
    clear: () => {
      setSearch('');
      setQuery((q) => ({ ...q, page: 1, search: '', filters: defaults }));
    },
    loading,
    /** The rows on screen belong to an earlier page or search; the new ones are on their way. */
    stale: loading && !!shown && shown.key !== keyOf(query),
    error: loading ? null : settled.error,
    refresh,
    version,
  };
}
