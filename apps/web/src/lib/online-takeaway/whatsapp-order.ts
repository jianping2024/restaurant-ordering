import type { UILanguage } from '@/lib/i18n';
import type {
  OnlineTakeawayOrderRow,
  OnlineTakeawaySettings,
} from '@/lib/online-takeaway/online-takeaway-rules';

/**
 * Strip formatting characters so the phone number works cleanly with `https://wa.me/<digits>`.
 * Returns `null` when the input does not contain 8..15 digits.
 */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/** Prefer the store's dedicated takeaway WhatsApp number; fall back to the main store phone. */
export function resolveStoreWhatsAppPhone(
  settings: Pick<OnlineTakeawaySettings, 'whatsappPhone'>,
  storePhone: string | null | undefined,
): string | null {
  return normalizeWhatsAppPhone(settings.whatsappPhone) ?? normalizeWhatsAppPhone(storePhone);
}

type OrderMessageLabels = {
  heading: string;
  pickup: string;
  delivery: string;
  asap: string;
  scheduledAt: string;
  address: string;
  items: string;
  subtotal: string;
  packaging: string;
  total: string;
  customer: string;
  phone: string;
  nif: string;
  note: string;
  paymentPending: string;
  trackLink: string;
};

function labelsForLocale(locale: UILanguage): OrderMessageLabels {
  if (locale === 'en') {
    return {
      heading: 'New takeaway order',
      pickup: 'Pickup',
      delivery: 'Delivery',
      asap: 'ASAP',
      scheduledAt: 'Time',
      address: 'Address',
      items: 'Items',
      subtotal: 'Subtotal',
      packaging: 'Packaging',
      total: 'Total',
      customer: 'Name',
      phone: 'Phone',
      nif: 'NIF',
      note: 'Note',
      paymentPending: 'Payment pending confirmation on WhatsApp.',
      trackLink: 'Track order',
    };
  }
  if (locale === 'pt') {
    return {
      heading: 'Novo pedido de takeaway',
      pickup: 'Recolha na loja',
      delivery: 'Entrega',
      asap: 'O mais rápido possível',
      scheduledAt: 'Hora',
      address: 'Morada',
      items: 'Artigos',
      subtotal: 'Subtotal',
      packaging: 'Embalagem',
      total: 'Total',
      customer: 'Nome',
      phone: 'Telemóvel',
      nif: 'NIF',
      note: 'Nota',
      paymentPending: 'Pagamento pendente de confirmação no WhatsApp.',
      trackLink: 'Acompanhar pedido',
    };
  }
  return {
    heading: '新外卖订单',
    pickup: '到店自取',
    delivery: '外卖配送',
    asap: '尽快制作',
    scheduledAt: '预约时间',
    address: '配送地址',
    items: '菜品',
    subtotal: '小计',
    packaging: '打包费',
    total: '合计',
    customer: '姓名',
    phone: '电话',
    nif: 'NIF',
    note: '备注',
    paymentPending: '待通过 WhatsApp 确认并付款。',
    trackLink: '查看订单进度',
  };
}

/**
 * Format an order snapshot into clean plain text in the guest's chosen language
 * for sending via WhatsApp or copying to the clipboard.
 */
export function formatWhatsAppTakeawayMessage(
  order: Pick<
    OnlineTakeawayOrderRow,
    | 'order_code'
    | 'fulfillment_type'
    | 'pickup_time_mode'
    | 'pickup_slot_time'
    | 'guest_locale'
    | 'guest_note'
    | 'items_snapshot'
    | 'subtotal_eur'
    | 'packaging_fee_eur'
    | 'total_eur'
  > &
    Partial<
      Pick<
        OnlineTakeawayOrderRow,
        'guest_name' | 'guest_phone' | 'guest_nif' | 'delivery_address'
      >
    >,
  opts: { storeName: string; locale?: UILanguage; trackingUrl?: string | null },
): string {
  const locale = opts.locale ?? order.guest_locale ?? 'pt';
  const l = labelsForLocale(locale);
  const lines: string[] = [];

  lines.push(`*${l.heading} #${order.order_code}*`);
  lines.push(opts.storeName);
  lines.push('');

  if (order.fulfillment_type === 'pickup') {
    const timing =
      order.pickup_time_mode === 'scheduled' && order.pickup_slot_time
        ? `${l.scheduledAt}: ${order.pickup_slot_time}`
        : l.asap;
    lines.push(`${l.pickup} (${timing})`);
  } else {
    lines.push(l.delivery);
    if (order.delivery_address?.formatted) {
      const addrParts = [
        order.delivery_address.formatted,
        order.delivery_address.postalCode,
        order.delivery_address.instructions,
      ].filter(Boolean);
      lines.push(`${l.address}: ${addrParts.join(', ')}`);
    }
  }

  lines.push('');
  lines.push(`${l.items}:`);
  for (const item of order.items_snapshot) {
    const name =
      locale === 'zh'
        ? item.nameZh || item.namePt || item.nameEn || item.name
        : locale === 'en'
          ? item.nameEn || item.namePt || item.nameZh || item.name
          : item.namePt || item.nameEn || item.nameZh || item.name;
    lines.push(`- ${item.qty}× ${name} (€${Number(item.lineTotalEur).toFixed(2)})`);
  }

  lines.push('');
  lines.push(`${l.subtotal}: €${Number(order.subtotal_eur).toFixed(2)}`);
  if (Number(order.packaging_fee_eur) > 0) {
    lines.push(`${l.packaging}: €${Number(order.packaging_fee_eur).toFixed(2)}`);
  }
  lines.push(`*${l.total}: €${Number(order.total_eur).toFixed(2)}*`);

  if (order.guest_name || order.guest_phone || order.guest_nif || order.guest_note) {
    lines.push('');
    if (order.guest_name) lines.push(`${l.customer}: ${order.guest_name}`);
    if (order.guest_phone) lines.push(`${l.phone}: ${order.guest_phone}`);
    if (order.guest_nif) lines.push(`${l.nif}: ${order.guest_nif}`);
    if (order.guest_note) lines.push(`${l.note}: ${order.guest_note}`);
  }

  lines.push('');
  lines.push(l.paymentPending);
  if (opts.trackingUrl) {
    lines.push(`${l.trackLink}: ${opts.trackingUrl}`);
  }

  return lines.join('\n');
}

/** Build a `wa.me` deep link with the pre-filled order message, or `null` if no valid phone exists. */
export function buildWhatsAppOrderUrl(
  rawPhone: string | null | undefined,
  message: string,
): string | null {
  const digits = normalizeWhatsAppPhone(rawPhone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
