import { composeTableQrSvg, tableQrSvgToDataUrl } from '@/lib/compose-table-qr-svg';
import { buildTableMenuQrUrl } from '@/lib/table-menu-qr';
import type { RestaurantTableQrRow } from '@/lib/restaurant-tables';

export type TableQrStickerAsset = {
  svg: string;
  dataUrl: string;
};

export type BuildTableQrStickerAssetsInput = {
  webOrigin: string;
  restaurantName: string;
  rows: RestaurantTableQrRow[];
  resolveDisplayName?: (row: RestaurantTableQrRow) => string;
};

export async function buildTableQrStickerAssets(
  input: BuildTableQrStickerAssetsInput,
): Promise<Record<string, TableQrStickerAsset>> {
  const { webOrigin, restaurantName, rows, resolveDisplayName } = input;
  if (rows.length === 0) return {};

  const entries = await Promise.all(
    rows.map(async (row) => {
      const displayName = resolveDisplayName?.(row) ?? row.display_name;
      const svg = await composeTableQrSvg({
        displayName,
        restaurantName,
        qrUrl: buildTableMenuQrUrl(row.short_code, webOrigin),
      });
      return [row.id, { svg, dataUrl: tableQrSvgToDataUrl(svg) }] as const;
    }),
  );

  return Object.fromEntries(entries);
}
