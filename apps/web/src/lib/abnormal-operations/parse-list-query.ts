import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type {
  AbnormalOperationStatus,
  AbnormalOperationType,
  AbnormalRiskLevel,
} from '@/lib/abnormal-operations/types';
import type { AbnormalOperationsListFilters } from '@/lib/abnormal-operations/owner-query';
import { LIST_DEFAULT_PAGE_SIZE } from '../paginate-list';

const TYPES = new Set<AbnormalOperationType>([
  'DISCOUNT_APPLIED',
  'ITEM_DELETED',
  'UNPAID_TABLE_CLOSED',
  'GUEST_COUNT_REDUCED',
]);
const RISKS = new Set<AbnormalRiskLevel>(['LOW', 'MEDIUM', 'HIGH']);
const STATUSES = new Set<AbnormalOperationStatus>(['PENDING', 'CONFIRMED', 'IGNORED']);

export function parseAbnormalOperationsListQuery(
  searchParams: URLSearchParams,
  restaurantId: AuthorizedRestaurantId,
): AbnormalOperationsListFilters {
  const typeRaw = searchParams.get('type')?.trim();
  const riskRaw = searchParams.get('risk_level')?.trim();
  const statusRaw = searchParams.get('status')?.trim();
  const pageRaw = searchParams.get('page');
  const pageSizeRaw = searchParams.get('page_size');

  const page = pageRaw ? Number.parseInt(pageRaw, 10) : 1;
  const pageSize = pageSizeRaw
    ? Number.parseInt(pageSizeRaw, 10)
    : LIST_DEFAULT_PAGE_SIZE;

  return {
    restaurantId,
    startDate: searchParams.get('start_date')?.trim() || undefined,
    endDate: searchParams.get('end_date')?.trim() || undefined,
    type: typeRaw && TYPES.has(typeRaw as AbnormalOperationType)
      ? (typeRaw as AbnormalOperationType)
      : undefined,
    riskLevel: riskRaw && RISKS.has(riskRaw as AbnormalRiskLevel)
      ? (riskRaw as AbnormalRiskLevel)
      : undefined,
    operatorId: searchParams.get('operator_id')?.trim() || undefined,
    tableId: searchParams.get('table_id')?.trim() || undefined,
    status: statusRaw && STATUSES.has(statusRaw as AbnormalOperationStatus)
      ? (statusRaw as AbnormalOperationStatus)
      : undefined,
    page: Number.isFinite(page) ? page : 1,
    pageSize: Number.isFinite(pageSize) ? pageSize : LIST_DEFAULT_PAGE_SIZE,
  };
}
