/**
 * Pluggable online payment adapter for `online_takeaway`.
 * Default uses `MockOnlinePaymentProvider` until Ifthenpay credentials are configured.
 */

export type OnlinePaymentMethod = 'mbway' | 'card' | 'mock';

export type PaymentInitRequest = {
  orderId: string;
  orderCode: string;
  amountEur: number;
  method: OnlinePaymentMethod;
  guestPhone: string;
  guestEmail?: string | null;
  returnUrl: string;
};

export type PaymentInitResult = {
  provider: 'ifthenpay' | 'mock';
  externalId: string;
  status: 'paid' | 'pending';
  redirectUrl?: string | null;
  message?: string;
};

export type PaymentRefundResult = {
  ok: boolean;
  refunded: boolean;
  message?: string;
};

export interface OnlinePaymentProvider {
  readonly id: 'ifthenpay' | 'mock';
  initiatePayment(req: PaymentInitRequest): Promise<PaymentInitResult>;
  refundPayment(externalId: string, amountEur: number): Promise<PaymentRefundResult>;
}

/** Built-in sandbox/test payment provider used before Ifthenpay keys are provisioned. */
export const MockOnlinePaymentProvider: OnlinePaymentProvider = {
  id: 'mock',
  async initiatePayment(req) {
    return {
      provider: 'mock',
      externalId: `mock_pay_${req.orderId.slice(0, 8)}`,
      status: 'paid',
      redirectUrl: null,
      message: 'Mock payment succeeded (Ifthenpay pending credentials)',
    };
  },
  async refundPayment() {
    return { ok: true, refunded: true, message: 'Mock refund processed' };
  },
};

/**
 * Ifthenpay adapter placeholder — ready to wire MB WAY / Credit Card / Apple Pay
 * once merchant Backoffice Key & Gateway Key are issued.
 */
export const IfthenpayProvider: OnlinePaymentProvider = {
  id: 'ifthenpay',
  async initiatePayment() {
    throw new Error('Ifthenpay credentials not configured yet');
  },
  async refundPayment() {
    throw new Error('Ifthenpay credentials not configured yet');
  },
};

export function resolveOnlinePaymentProvider(): OnlinePaymentProvider {
  const hasIfthenpay = Boolean(
    process.env.IFTHENPAY_BACKOFFICE_KEY && process.env.IFTHENPAY_GATEWAY_KEY,
  );
  return hasIfthenpay ? IfthenpayProvider : MockOnlinePaymentProvider;
}
