'use client';

import { CustomerMenuBottomSheet } from '@/components/menu/CustomerMenuBottomSheet';
import { CUSTOMER_MENU_TYPE } from '@/lib/customer-menu-type';
import { formatGuestOrderStopNotice } from '@/lib/guest-order-stop';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  bodyTemplate: string;
  hoursLabel: string;
  stopAt: string;
  dismissLabel: string;
};

/** Sole guest notice when open-table append is blocked by order-stop schedule. */
export function GuestOrderStopNoticeSheet({
  open,
  onClose,
  title,
  bodyTemplate,
  hoursLabel,
  stopAt,
  dismissLabel,
}: Props) {
  const body = formatGuestOrderStopNotice({
    hoursLabel,
    stopAt,
    template: bodyTemplate,
  });

  return (
    <CustomerMenuBottomSheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-2xl bg-brand-gold px-4 py-3.5 text-[15px] font-semibold text-brand-ink shadow-sm transition active:scale-[0.99]"
        >
          {dismissLabel}
        </button>
      }
    >
      <p className={`${CUSTOMER_MENU_TYPE.itemDesc} text-brand-text`}>{body}</p>
    </CustomerMenuBottomSheet>
  );
}
