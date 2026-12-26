import 'server-only';
import { NextResponse } from 'next/server';
import { loadActiveChainOwner, loadChainOwnerStores } from '@/lib/chain/chain-data';
import {
  parseChainDateRange,
  resolveChainDateRange,
  type ChainDateRange,
  type ChainDateWindow,
} from '@/lib/chain/chain-date-range';
import { rejectUnlessChainPartner } from '@/lib/chain/chain-partner-auth';
import {
  decodeChainCursor,
  encodeChainCursor,
  type ChainCursor,
} from '@/lib/chain/chain-partner-ledger';
import type { ChainStore } from '@/lib/chain/chain-summary';
import { isUuid } from '@/lib/print-agent-auth';
import { createAdminClient } from '@/lib/supabase/admin';

const MAX_RANGE_DAYS = 92;
const PAGE_SIZE = 20;

const ERROR_STATUS = {
  link_not_found: 404,
  owner_disabled: 403,
  range_invalid: 400,
  cursor_invalid: 400,
  filter_invalid: 400,
  item_not_found: 404,
} as const;

/** An answer the partner understands; everything else is logged and becomes 500. */
class ChainPartnerError extends Error {
  constructor(readonly code: keyof typeof ERROR_STATUS) {
    super(code);
  }
}

class ChainPartnerRead {
  constructor(
    readonly admin: ReturnType<typeof createAdminClient>,
    readonly ownerName: string,
    readonly stores: ChainStore[],
    readonly search: URLSearchParams,
    readonly now: Date,
  ) {}

  range(): ChainDateRange {
    const range = parseChainDateRange(this.search, this.now, { maxDays: MAX_RANGE_DAYS });
    if (!range) throw new ChainPartnerError('range_invalid');
    return range;
  }

  /** Each store's own dates. `storeId` limits it to one store, which must belong to the owner. */
  windows(storeId: string | null = this.search.get('storeId')): Map<string, ChainDateWindow> {
    const range = this.range();
    const stores = storeId ? [this.store(storeId)] : this.stores;
    return new Map(stores.map((s) => [s.id, resolveChainDateRange(range, s.timezone, this.now)]));
  }

  store(id: string): ChainStore {
    const store = this.stores.find((s) => s.id === id);
    if (!store) throw new ChainPartnerError('item_not_found');
    return store;
  }

  /** One row by its id, or 404; a malformed id is just an unknown one. */
  async row<T>(id: string, load: (id: string) => Promise<T | null>): Promise<T> {
    const row = isUuid(id) ? await load(id) : null;
    if (!row) throw new ChainPartnerError('item_not_found');
    return row;
  }

  choice<T extends string>(name: string, allowed: readonly T[]): T | null {
    const raw = this.search.get(name);
    if (!raw) return null;
    const value = allowed.find((v) => v === raw);
    if (!value) throw new ChainPartnerError('filter_invalid');
    return value;
  }

  /** One page of a newest-first list; reads one extra row to know whether more follow. */
  async page<T>(
    load: (page: { cursor: ChainCursor | null; limit: number }) => Promise<T[]>,
    cursorOf: (row: T) => ChainCursor,
  ): Promise<{ rows: T[]; nextCursor: string | null }> {
    const raw = this.search.get('cursor');
    const cursor = raw ? decodeChainCursor(raw) : null;
    if (raw && !cursor) throw new ChainPartnerError('cursor_invalid');
    const rows = await load({ cursor, limit: PAGE_SIZE + 1 });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      rows: page,
      nextCursor: rows.length > PAGE_SIZE ? encodeChainCursor(cursorOf(page[PAGE_SIZE - 1])) : null,
    };
  }
}

/** Sole entry of `GET /api/partner/chain-links/[id]/*`: secret → link → owner → stores → answer. */
export function chainPartnerGet<P extends { id: string }>(
  handler: (read: ChainPartnerRead, params: P) => Promise<unknown>,
) {
  return async (req: Request, { params }: { params: P }): Promise<NextResponse> => {
    const rejected = rejectUnlessChainPartner(req);
    if (rejected) return rejected;
    try {
      const body = await handler(await open(req, params.id), params);
      return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (err) {
      if (err instanceof ChainPartnerError) {
        return NextResponse.json({ error: err.code }, { status: ERROR_STATUS[err.code] });
      }
      console.error('[partner/chain-read]', err instanceof Error ? err.message : err);
      return NextResponse.json({ error: 'query_failed' }, { status: 500 });
    }
  };
}

async function open(req: Request, linkId: string): Promise<ChainPartnerRead> {
  if (!isUuid(linkId)) throw new ChainPartnerError('link_not_found');
  const admin = createAdminClient();
  const now = new Date();
  const { data: link, error } = await admin
    .from('chain_owner_links')
    .update({ last_used_at: now.toISOString() })
    .eq('id', linkId)
    .is('revoked_at', null)
    .select('owner_user_id')
    .maybeSingle();
  if (error) throw new Error(`chain link lookup failed: ${error.message}`);
  if (!link) throw new ChainPartnerError('link_not_found');
  const owner = await loadActiveChainOwner(admin, link.owner_user_id);
  if (!owner) throw new ChainPartnerError('owner_disabled');
  const stores = await loadChainOwnerStores(admin, owner.userId);
  return new ChainPartnerRead(admin, owner.displayName, stores, new URL(req.url).searchParams, now);
}
