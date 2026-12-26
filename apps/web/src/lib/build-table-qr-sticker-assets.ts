import { composeTableQrSvg, tableQrSvgToDataUrl } from '@/lib/compose-table-qr-svg';
import { buildTableMenuQrUrl } from '@/lib/table-menu-qr';
import { loadTableQrOutlineFonts } from '@/lib/table-qr-text-outline';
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

  const labelled = rows.map((row) => ({
    row,
    displayName: resolveDisplayName?.(row) ?? row.display_name,
  }));
  const fonts = await loadTableQrOutlineFonts([
    restaurantName,
    ...labelled.map(({ displayName }) => displayName),
  ]);

  const entries = await Promise.all(
    labelled.map(async ({ row, displayName }) => {
      const svg = await composeTableQrSvg(
        {
          displayName,
          restaurantName,
          qrUrl: buildTableMenuQrUrl(row.short_code, webOrigin),
        },
        fonts,
      );
      return [row.id, { svg, dataUrl: tableQrSvgToDataUrl(svg) }] as const;
    }),
  );

  return Object.fromEntries(entries);
}
