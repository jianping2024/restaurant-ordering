/**
 * Pure helpers for horizontal dish-detail browsing (`CustomerMenuItemDetailSheet`).
 */

/** Mount active slide plus this many neighbors on each side (5 slides max) for fast-swipe readiness. */
export const DETAIL_CAROUSEL_MOUNT_RADIUS = 2;

export function resolveDetailBrowseItems<T extends { id: string }>(args: {
  detailItemId: string | null;
  currentItems: readonly T[];
  recommendedItems: readonly T[];
  servedItems: readonly T[];
}): readonly T[] {
  const { detailItemId, currentItems, recommendedItems, servedItems } = args;
  if (!detailItemId) return [];
  if (currentItems.some((item) => item.id === detailItemId)) return currentItems;
  if (recommendedItems.some((item) => item.id === detailItemId)) return recommendedItems;
  if (servedItems.some((item) => item.id === detailItemId)) return servedItems;
  return [];
}

export function shouldMountDetailSlide(
  index: number,
  activeIndex: number,
  radius: number = DETAIL_CAROUSEL_MOUNT_RADIUS,
): boolean {
  return Math.abs(index - activeIndex) <= radius;
}
