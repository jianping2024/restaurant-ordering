'use client';

import { useCallback, useEffect, useState } from 'react';
import { customerApi } from '@/lib/customers/client-api';

/** Read one customer API on mount (`null` = nothing to read yet); `reload` after a change. Old data stays while reloading. */
export function useCustomerData<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!url) return;
      const result = await customerApi<T>(url, { signal });
      if (signal?.aborted) return;
      setFailed(!result.ok);
      if (result.ok) setData(result.data);
    },
    [url],
  );
  useEffect(() => {
    const ac = new AbortController();
    void load(ac.signal);
    return () => ac.abort();
  }, [load]);
  const reload = useCallback(() => load(), [load]);
  return { data, setData, failed, reload };
}
