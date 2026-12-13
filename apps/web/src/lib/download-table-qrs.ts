import JSZip from 'jszip';
import type { TableQrStickerAsset } from '@/lib/build-table-qr-sticker-assets';
import { tableQrDownloadFilename } from '@/lib/table-menu-qr';
import type { RestaurantTableRow } from '@/lib/restaurant-tables';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function downloadTableQrsZip<T extends RestaurantTableRow>(
  rows: T[],
  stickers: Record<string, TableQrStickerAsset>,
  zipFilename: string,
  resolveDisplayName?: (row: T) => string,
): Promise<number> {
  const zip = new JSZip();
  let count = 0;
  for (const row of rows) {
    const asset = stickers[row.id];
    if (!asset?.svg) continue;
    const displayName = resolveDisplayName?.(row) ?? row.display_name;
    zip.file(tableQrDownloadFilename(displayName), asset.svg);
    count += 1;
  }
  if (count === 0) return 0;
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(blob, zipFilename);
  return count;
}
