// ============================================================================
// HEALTHTECH — CONTRATOS COMPARTILHADOS FRONTEND / BACKEND (PACOTE 015)
// ============================================================================

export type PersistenceMode = 'demo_local' | 'backend_dev' | 'production';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNEXPECTED_FIELDS'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'DUPLICATE_CPF'
  | 'VERSION_CONFLICT'
  | 'DUPLICATE_OPERATION'
  | 'FORBIDDEN'
  | 'UNAUTHORIZED'
  | 'DATA_API_DISABLED_WITHOUT_AUTH'
  | 'INTEGRITY_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiMeta {
  requestId: string;
  timestamp: string;
  apiVersion: 'v1';
  persistenceMode: PersistenceMode;
}

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiErrorDetail {
  code: ApiErrorCode;
  message: string;
  fieldErrors?: Record<string, string>;
  retryable?: boolean;
}

export interface ApiErrorResponse {
  ok: false;
  error: ApiErrorDetail;
  meta: ApiMeta;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface ApiPaginationParams {
  page: number;
  pageSize: number;
}

export interface ApiPaginatedData<T> {
  items: T[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface VersionedRecordMeta {
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
  createdByUserId?: string;
  updatedByUserId?: string;
}

export interface BackendHealthStatus {
  status: 'ok' | 'degraded';
  appVersion: string;
  apiVersion: 'v1';
  environment: 'development' | 'test' | 'production';
  persistenceMode: PersistenceMode;
  dataApiEnabled: boolean;
  authMode: 'unauthenticated_dev_guard' | 'pending_package_016';
  timestamp: string;
}

export interface BackendReadinessStatus {
  ready: boolean;
  database: {
    configured: boolean;
    connected: boolean;
    engine: 'postgresql' | 'in_memory_test_only' | 'unconfigured';
  };
  timestamp: string;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export function normalizePagination(
  rawPage?: unknown,
  rawPageSize?: unknown
): ApiPaginationParams {
  const parsedPage = Number(rawPage);
  const parsedPageSize = Number(rawPageSize);
  const page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const pageSize =
    Number.isInteger(parsedPageSize) && parsedPageSize >= 1
      ? Math.min(parsedPageSize, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  return { page, pageSize };
}
