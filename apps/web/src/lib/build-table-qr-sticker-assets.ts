import { composeTableQrPng } from '@/lib/compose-table-qr-png';
import { ensureTableQrCodes } from '@/lib/table-menu-qr';
import type { RestaurantTableQrRow } from '@/lib/restaurant-tables';

export type BuildTableQrStickerAssetsInput = {
  webOrigin: string;
  restaurantName: string;
  rows: RestaurantTableQrRow[];
  resolveDisplayName?: (row: RestaurantTableQrRow) => string;
};

export async function buildTableQrStickerAssets(
  input: BuildTableQrStickerAssetsInput,
): Promise<Record<string, string>> {
  const { webOrigin, restaurantName, rows, resolveDisplayName } = input;
  if (rows.length === 0) return {};

  const qrCodes = await ensureTableQrCodes(rows, webOrigin);

  const entries = await Promise.all(
    rows.map(async (row) => {
      const qrDataUrl = qrCodes[row.id];
      if (!qrDataUrl) return null;
      const displayName = resolveDisplayName?.(row) ?? row.display_name;
      const stickerDataUrl = await composeTableQrPng({
        displayName,
        restaurantName,
        qrDataUrl,
      });
      return [row.id, stickerDataUrl] as const;
    }),
  );

  return Object.fromEntries(entries.filter((entry): entry is [string, string] => entry !== null));
}
