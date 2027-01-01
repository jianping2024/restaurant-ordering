import { NextResponse } from 'next/server';
import {
  dashboardApiError,
  loadWritableOperationalContext,
  readJsonBody,
} from '@/lib/dashboard-api-shared';
import type { MenuMutationError } from '@/lib/dashboard-menu-server';

export function menuApiError(result: MenuMutationError) {
  if (result.couponUsage) {
    return NextResponse.json(
      { error: result.error, coupon_usage: result.couponUsage },
      { status: result.status },
    );
  }
  return dashboardApiError(result);
}

export { readJsonBody, loadWritableOperationalContext };
