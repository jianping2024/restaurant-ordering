/** Browser calls to the customer APIs (staff pages and the guest membership page): one JSON request shape for all of them. */
export type CustomerApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

export async function customerApi<T>(
  url: string,
  init?: { method?: 'POST' | 'PATCH'; body?: unknown; signal?: AbortSignal },
): Promise<CustomerApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: init?.signal,
      ...(init?.method
        ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body ?? {}) }
        : {}),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) return { ok: false, error: data.error || 'request_failed' };
    return { ok: true, data };
  } catch {
    return { ok: false, error: init?.signal?.aborted ? 'aborted' : 'network_error' };
  }
}
