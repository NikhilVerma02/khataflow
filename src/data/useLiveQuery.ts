import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';

/**
 * Minimal React hook wrapping Dexie's liveQuery (zero extra dependencies).
 */
export function useLiveQuery<T>(querier: () => Promise<T>, deps: readonly unknown[]): {
  data: T | undefined;
  loading: boolean;
  error: unknown;
} {
  const [state, setState] = useState<{
    data: T | undefined;
    loading: boolean;
    error: unknown;
  }>({ data: undefined, loading: true, error: undefined });

  useEffect(() => {
    let active = true;
    const subscription = liveQuery(querier).subscribe({
      next: (value) => {
        if (active) {
          setState({ data: value, loading: false, error: undefined });
        }
      },
      error: (err) => {
        if (active) {
          setState((prev) => ({ data: prev.data, loading: false, error: err }));
        }
      },
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, deps);

  return state;
}
