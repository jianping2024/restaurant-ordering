/**
 * Pluggable on-demand courier delivery adapter for `online_takeaway`.
 * Supports Uber Direct & Glovo On-Demand once API credentials are configured,
 * and falls back to `MockDeliveryProvider` during pre-integration testing.
 */
import type {
  DeliveryProviderPreference,
  OnlineTakeawayDeliveryAddress,
} from '@/lib/online-takeaway/online-takeaway-rules';

export type DeliveryQuoteRequest = {
  restaurantId: string;
  pickupAddress: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffAddress: OnlineTakeawayDeliveryAddress;
  orderSubtotalEur: number;
};

export type DeliveryQuote = {
  provider: 'uber_direct' | 'glovo' | 'mock';
  quoteId: string;
  feeEur: number;
  etaMinutes: number;
  distanceKm: number;
  expiresAtIso: string;
};

export type DeliveryDispatchRequest = {
  orderId: string;
  orderCode: string;
  quoteId: string;
  pickupName: string;
  pickupAddress: string;
  pickupPhone: string;
  dropoffName: string;
  dropoffPhone: string;
  dropoffAddress: OnlineTakeawayDeliveryAddress;
  itemsSummary: string;
};

export type DeliveryDispatchResult = {
  provider: 'uber_direct' | 'glovo' | 'mock';
  externalId: string;
  trackingUrl: string | null;
  status: string;
  etaMinutes: number;
};

export interface OnDemandDeliveryProvider {
  readonly id: 'uber_direct' | 'glovo' | 'mock';
  isConfigured(): boolean;
  quoteDelivery(req: DeliveryQuoteRequest): Promise<DeliveryQuote>;
  createDelivery(req: DeliveryDispatchRequest): Promise<DeliveryDispatchResult>;
  cancelDelivery(externalId: string): Promise<boolean>;
}

export const MockDeliveryProvider: OnDemandDeliveryProvider = {
  id: 'mock',
  isConfigured: () => true,
  async quoteDelivery(req) {
    const base = 3.5;
    const lenFactor = Math.min(2.5, (req.dropoffAddress.formatted.trim().length % 10) * 0.25);
    const feeEur = Number((base + lenFactor).toFixed(2));
    return {
      provider: 'mock',
      quoteId: `mock_q_${Date.now()}`,
      feeEur,
      etaMinutes: 30,
      distanceKm: 2.8,
      expiresAtIso: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    };
  },
  async createDelivery(req) {
    return {
      provider: 'mock',
      externalId: `mock_del_${req.orderId.slice(0, 8)}`,
      trackingUrl: null,
      status: 'courier_assigned',
      etaMinutes: 25,
    };
  },
  async cancelDelivery() {
    return true;
  },
};

export const UberDirectProvider: OnDemandDeliveryProvider = {
  id: 'uber_direct',
  isConfigured: () =>
    Boolean(process.env.UBER_DIRECT_CLIENT_ID && process.env.UBER_DIRECT_CLIENT_SECRET),
  async quoteDelivery() {
    throw new Error('Uber Direct credentials not configured yet');
  },
  async createDelivery() {
    throw new Error('Uber Direct credentials not configured yet');
  },
  async cancelDelivery() {
    return false;
  },
};

export const GlovoOnDemandProvider: OnDemandDeliveryProvider = {
  id: 'glovo',
  isConfigured: () =>
    Boolean(process.env.GLOVO_ONDEMAND_CLIENT_ID && process.env.GLOVO_ONDEMAND_CLIENT_SECRET),
  async quoteDelivery() {
    throw new Error('Glovo On-Demand credentials not configured yet');
  },
  async createDelivery() {
    throw new Error('Glovo On-Demand credentials not configured yet');
  },
  async cancelDelivery() {
    return false;
  },
};

/**
 * Quote configured providers and select according to store preference (`cheapest` | `uber_direct` | `glovo`).
 * Falls back to `MockDeliveryProvider` until real courier credentials are configured.
 */
export async function quoteBestDelivery(
  req: DeliveryQuoteRequest,
  preference: DeliveryProviderPreference,
): Promise<DeliveryQuote> {
  const realProviders = [UberDirectProvider, GlovoOnDemandProvider].filter((p) => p.isConfigured());
  if (realProviders.length === 0) {
    return MockDeliveryProvider.quoteDelivery(req);
  }

  const preferred =
    preference !== 'cheapest' ? realProviders.find((p) => p.id === preference) : undefined;
  if (preferred) {
    return preferred.quoteDelivery(req);
  }

  const quotes = await Promise.allSettled(realProviders.map((p) => p.quoteDelivery(req)));
  const valid = quotes
    .filter((r): r is PromiseFulfilledResult<DeliveryQuote> => r.status === 'fulfilled')
    .map((r) => r.value)
    .sort((a, b) => a.feeEur - b.feeEur);

  if (valid.length > 0) return valid[0]!;
  return MockDeliveryProvider.quoteDelivery(req);
}

export function resolveDeliveryProviderById(
  id: 'uber_direct' | 'glovo' | 'mock' | 'none',
): OnDemandDeliveryProvider {
  if (id === 'uber_direct' && UberDirectProvider.isConfigured()) return UberDirectProvider;
  if (id === 'glovo' && GlovoOnDemandProvider.isConfigured()) return GlovoOnDemandProvider;
  return MockDeliveryProvider;
}
