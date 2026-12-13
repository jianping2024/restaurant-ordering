'use client';

import { PreferBrowserHttpLink } from '@/components/pwa/PreferBrowserHttpLink';
import { Modal } from '@/components/ui/Modal';
import { buildTableMenuQrUrl } from '@/lib/table-menu-qr';
import type { RestaurantTableQrRow } from '@/lib/restaurant-tables';

type PreviewTarget = {
  table: RestaurantTableQrRow;
  stickerSrc: string;
};

type Props = {
  open: boolean;
  target: PreviewTarget | null;
  webOrigin: string;
  labels: {
    title: string;
    table: string;
    openOrder: string;
  };
  onClose: () => void;
};

export function TableQrPreviewModal({
  open,
  target,
  webOrigin,
  labels: t,
  onClose,
}: Props) {
  if (!target) return null;

  return (
    <Modal open={open} onClose={onClose} title={t.title} size="sm">
      <div className="text-center space-y-4">
        <div className="mx-auto w-full max-w-[400px] rounded-lg bg-[#fbf5eb] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={target.stickerSrc}
            alt={`${t.table} ${target.table.display_name}`}
            className="mx-auto w-full rounded"
          />
        </div>
        <PreferBrowserHttpLink
          href={buildTableMenuQrUrl(target.table.short_code, webOrigin)}
          className="inline-block text-[13px] text-brand-gold hover:underline"
        >
          {t.openOrder}
        </PreferBrowserHttpLink>
      </div>
    </Modal>
  );
}
