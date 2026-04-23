export type Role = "owner" | "admin" | "worker";
export const skuUnits = ["шт", "уп", "кор", "пал", "кг", "л", "м"] as const;

export interface SessionUser {
  id: string;
  warehouseId: string;
  warehouseName: string;
  fullName: string;
  email: string;
  role: Role;
}

export interface SetupState {
  status: "not_started" | "in_progress" | "completed";
  completedAt: string | null;
  needsSetup: boolean;
  missing: string[];
  counts: {
    locations: number;
    users: number;
    skus: number;
  };
}

export interface AuthResponse {
  token: string;
  user: SessionUser;
  setup: SetupState;
}

export interface ProfileResponse {
  user: SessionUser;
  setup: SetupState;
}

export interface DashboardData {
  generatedAt: string;
  stats: {
    openTasks: number;
    unassignedOpenTasks: number;
    highPriorityOpenTasks: number;
    inProgressTasks: number;
    completedTasks: number;
    stalledOperations: number;
    skuCount: number;
    locationCount: number;
    totalUnits: number;
    discrepancyLines: number;
    negativeBalances: number;
    problemSkuCount: number;
  };
  nextActions: Array<{
    id: string;
    title: string;
    description: string;
    href: string;
    label: string;
    tone: "neutral" | "warning" | "danger" | "success";
  }>;
  problemSkus: Array<{
    id: string;
    skuCode: string;
    name: string;
    totalQuantity: number;
    reorderPoint: number;
  }>;
  discrepancies: Array<{
    id: string;
    skuCode: string;
    skuName: string;
    locationCode: string;
    deltaQuantity: number;
    countedAt: string;
  }>;
  pendingOperations: Array<{
    id: string;
    type: string;
    status: string;
    priority: string;
    title: string;
    updatedAt: string;
    assigneeName: string | null;
    ageHours: number;
  }>;
  recentMovements: Array<{
    id: string;
    type: string;
    quantity: number;
    createdAt: string;
    skuName: string;
    performedByName: string;
  }>;
}

export interface AnalyticsOverview {
  generatedAt: string;
  filters: {
    applied: AnalyticsFilters;
    options: {
      roles: Role[];
      categories: string[];
      taskTypes: Array<"receive" | "putaway" | "pick" | "count" | "transfer">;
      operationTypes: Array<"receive" | "putaway" | "pick" | "count" | "transfer">;
      sources: Array<"web" | "mobile" | "api" | "system">;
      routes: string[];
      users: Array<{
        id: string;
        fullName: string;
        role: Role;
      }>;
    };
  };
  summary: {
    totalEvents: number;
    activeUsers: number;
    apiRequests: number;
    apiErrors: number;
    apiSuccessRate: number;
    avgRequestMs: number;
    operationsExecuted: number;
    taskEvents: number;
    syncEvents: number;
    syncFailures: number;
    syncSuccessRate: number;
    integrationEvents: number;
    integrationFailures: number;
    integrationSuccessRate: number;
    pageViews: number;
  };
  liveSnapshot: {
    openTasks: number;
    inProgressTasks: number;
    completedToday: number;
    discrepancyLines: number;
    negativeBalances: number;
    failedSyncBatches: number;
    processedSyncBatches: number;
    deadLetterJobs: number;
    failedIntegrationJobs: number;
    generatedLabels: number;
    activeDevices: number;
  };
  alerts: Array<{
    id: string;
    tone: "neutral" | "warning" | "danger";
    title: string;
    description: string;
  }>;
  timeline: Array<{
    bucket: string;
    totalEvents: number;
    activeUsers: number;
    requests: number;
    errors: number;
    operations: number;
    pageViews: number;
  }>;
  routePerformance: Array<{
    route: string;
    method: string;
    requestCount: number;
    avgDurationMs: number;
    maxDurationMs: number;
    errorRate: number;
  }>;
  categoryBreakdown: Array<{
    category: string;
    eventName: string;
    eventsCount: number;
    uniqueUsers: number;
  }>;
  pageUsage: Array<{
    pageKey: string;
    views: number;
    uniqueViewers: number;
  }>;
  teamActivity: Array<{
    userId: string | null;
    fullName: string;
    role: Role | "system";
    totalEvents: number;
    operationsExecuted: number;
    taskUpdates: number;
    pageViews: number;
    lastSeenAt: string | null;
  }>;
  heatmap: Array<{
    weekday: number;
    hour: number;
    eventsCount: number;
  }>;
}

export interface AnalyticsFilters {
  dateFrom?: string;
  dateTo?: string;
  actorRole?: Role;
  actorUserId?: string;
  category?: string;
  source?: "web" | "mobile" | "api" | "system";
  taskType?: "receive" | "putaway" | "pick" | "count" | "transfer";
  operationType?: "receive" | "putaway" | "pick" | "count" | "transfer";
  route?: string;
  status?: string;
}

export interface AnalyticsClientEventPayload {
  category: "ux" | "custom" | "catalog" | "report";
  eventName: string;
  status?: string;
  route?: string;
  pageKey?: string;
  taskType?: "receive" | "putaway" | "pick" | "count" | "transfer";
  operationType?: "receive" | "putaway" | "pick" | "count" | "transfer";
  value?: number;
  metadata?: Record<string, unknown>;
}

export interface BarcodeItem {
  code: string;
  kind: "ean13" | "ean8" | "code128" | "custom";
  isPrimary: boolean;
}

export interface SkuItem {
  id: string;
  skuCode: string;
  barcode: string;
  barcodes: BarcodeItem[];
  name: string;
  unit: string;
  reorderPoint: number;
  active: boolean;
  markable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LocationItem {
  id: string;
  code: string;
  name: string;
  kind: "receiving" | "storage" | "picking" | "staging";
  zone: string;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface UserItem {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  status: "active" | "inactive";
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseSettings {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  timezone: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BulkLocationResult {
  summary: {
    generated: number;
    created: number;
    rejected: number;
  };
  rows: Array<{
    id?: string;
    code: string;
    name: string;
    status: "created" | "rejected";
    reason?: string;
  }>;
}

export interface SkuImportDraftRow {
  lineNumber: number;
  skuCode: string;
  barcode: string;
  barcodes: string[];
  name: string;
  unit: string;
  reorderPoint: number;
}

export interface ImportIssue {
  code: string;
  field: string;
  message: string;
}

export interface SkuImportRow {
  lineNumber: number;
  status: "ready" | "accepted" | "rejected";
  mode: "create" | "update";
  skuId: string | null;
  skuCode: string;
  barcode: string;
  barcodes: string[];
  name: string;
  unit: string;
  reorderPoint: number;
  errors: ImportIssue[];
}

export interface SkuImportReport {
  summary: {
    total: number;
    ready: number;
    accepted: number;
    rejected: number;
    create: number;
    update: number;
  };
  rows: SkuImportRow[];
  errorReportCsv: string;
}

export interface StockItem {
  id: string;
  quantity: number;
  updatedAt: string;
  sku: SkuItem;
  location: LocationItem;
}

export type InventoryScopeKind = "all" | "locations" | "skus" | "tasks";

export interface InventorySessionSummary {
  id: string;
  title: string;
  note: string;
  sessionType: "full" | "cycle";
  status: "draft" | "in_progress" | "paused" | "completed" | "cancelled";
  scopeKind: InventoryScopeKind;
  scope: {
    locationIds?: string[];
    skuIds?: string[];
    taskIds?: string[];
  };
  scopeLabel: string;
  startedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdByName: string | null;
  closedByName: string | null;
  summary: {
    plannedLines: number;
    countedLines: number;
    discrepancyLines: number;
    adjustedLines: number;
  };
}

export interface InventorySessionLine {
  id: string;
  systemQuantity: number;
  countedQuantity: number;
  deltaQuantity: number;
  isCounted: boolean;
  countedAt: string | null;
  note: string;
  adjustmentMovementId: string | null;
  countedByName: string | null;
  sku: Pick<SkuItem, "id" | "skuCode" | "barcode" | "name" | "unit">;
  location: Pick<LocationItem, "id" | "code" | "name">;
}

export interface InventorySessionDetail extends InventorySessionSummary {
  lines: InventorySessionLine[];
}

export interface InventoryDiscrepancyItem {
  id: string;
  sessionId: string;
  sessionTitle: string;
  sessionType: "full" | "cycle";
  systemQuantity: number;
  countedQuantity: number;
  deltaQuantity: number;
  countedAt: string | null;
  countedByName: string | null;
  note: string;
  adjustmentMovementId: string | null;
  sku: Pick<SkuItem, "id" | "skuCode" | "barcode" | "name" | "unit">;
  location: Pick<LocationItem, "id" | "code" | "name">;
}

export interface TaskItem {
  id: string;
  type: "receive" | "putaway" | "pick" | "count" | "transfer";
  status: "open" | "in_progress" | "completed" | "cancelled";
  priority: "low" | "normal" | "high";
  title: string;
  note: string;
  plannedQuantity: number;
  completedQuantity: number;
  remainingQuantity: number;
  sku: Pick<SkuItem, "id" | "skuCode" | "barcode" | "name"> | null;
  sourceLocation: Pick<LocationItem, "id" | "code"> | null;
  targetLocation: Pick<LocationItem, "id" | "code"> | null;
  assignee?: Pick<UserItem, "id" | "fullName"> | null;
  metadata?: {
    receiptMode?: "document" | "ad_hoc";
    documentNumber?: string;
    documentDate?: string;
    counterparty?: string;
    sourceLabel?: string;
  };
}

export interface AuditItem {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
  actorName: string | null;
  actorUserId: string | null;
  skuCode: string | null;
  skuName: string | null;
  documentNumber: string | null;
}

export interface ArtifactItem {
  id: string;
  kind: "label_pdf";
  title: string;
  filename: string;
  mimeType: string;
  status: "ready" | "failed";
  byteSize: number;
  metadata: Record<string, unknown>;
  createdByName: string | null;
  createdAt: string;
  downloadedAt: string | null;
}

export interface ReportsOverview {
  generatedAt: string;
  summary: {
    discrepancies: number;
    pendingTasks: number;
    negativeBalances: number;
  };
  discrepancies: Array<{
    id: string;
    sessionId: string;
    sessionTitle: string;
    sessionType: "full" | "cycle";
    skuCode: string;
    skuName: string;
    unit: string;
    locationCode: string;
    systemQuantity: number;
    countedQuantity: number;
    deltaQuantity: number;
    countedAt: string | null;
  }>;
  pendingTasks: Array<{
    id: string;
    type: TaskItem["type"];
    status: TaskItem["status"];
    priority: TaskItem["priority"];
    title: string;
    skuCode: string | null;
    skuName: string | null;
    assigneeName: string | null;
    sourceLocationCode: string | null;
    targetLocationCode: string | null;
    plannedQuantity: number;
    completedQuantity: number;
    remainingQuantity: number;
    updatedAt: string;
    ageHours: number;
  }>;
  negativeBalances: Array<{
    id: string;
    skuCode: string;
    skuName: string;
    locationCode: string;
    quantity: number;
    updatedAt: string;
  }>;
}

export interface AuditFilters {
  limit?: number;
  dateFrom?: string;
  dateTo?: string;
  actorUserId?: string;
  action?: string;
  skuQuery?: string;
  documentNumber?: string;
}

export interface SyncDevicePayload {
  id: string;
  name: string;
  platform: "web" | "android";
  appVersion: string;
}

export interface WorkerBootstrap {
  generatedAt: string;
  tasks: TaskItem[];
  locations: LocationItem[];
  skus: Array<SkuItem & { totalQuantity: number }>;
}

export interface OperationInput {
  type: "receive" | "putaway" | "pick" | "count" | "transfer";
  clientOperationId?: string | null;
  taskId?: string | null;
  skuId?: string | null;
  barcode?: string | null;
  skuCode?: string | null;
  quantity?: number;
  countedQuantity?: number;
  sourceLocationId?: string | null;
  targetLocationId?: string | null;
  note?: string;
  documentNumber?: string | null;
  documentDate?: string | null;
  counterparty?: string | null;
  sourceLabel?: string | null;
}

export interface OperationResponse {
  ok: boolean;
  movementId: string;
  createdAt: string;
  replayed: boolean;
  taskState: {
    id: string;
    status: "open" | "in_progress" | "completed" | "cancelled";
    completedQuantity: number;
    plannedQuantity: number;
  } | null;
  sku?: {
    id: string;
    skuCode: string;
    barcode: string;
    name: string;
  };
}

export type SyncEventPayload =
  | {
      clientEventId: string;
      sequence: number;
      kind: "operation.execute";
      payload: OperationInput;
    }
  | {
      clientEventId: string;
      sequence: number;
      kind: "task.status.update";
      payload: {
        taskId: string;
        status: TaskItem["status"];
      };
    };

export interface SyncBatchRequest {
  batchId: string;
  checkpoint: number;
  device: SyncDevicePayload;
  events: SyncEventPayload[];
}

export interface SyncBatchEventResult {
  clientEventId: string;
  sequence: number;
  kind: SyncEventPayload["kind"];
  status: "acked" | "replayed" | "conflict" | "retryable";
  replayed: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  movementId: string | null;
  taskState: {
    id: string;
    status: TaskItem["status"];
    completedQuantity: number;
    plannedQuantity: number;
  } | null;
  createdAt: string | null;
}

export interface SyncBatchResult {
  batchId: string;
  status: "processed" | "failed";
  acknowledgedAt: string;
  processedAt: string | null;
  checkpoint: {
    sent: number;
    acknowledged: number;
  };
  summary: {
    received: number;
    acked: number;
    replayed: number;
    conflicts: number;
    retryable: number;
  };
  events: SyncBatchEventResult[];
  device: {
    id: string;
    name: string;
    appVersion: string;
    lastSeenAt: string;
  };
}

export interface SyncBatchHistoryItem {
  id: string;
  status: "received" | "processing" | "processed" | "failed";
  deviceName: string;
  devicePlatform: "web" | "android";
  appVersion: string;
  checkpoint: number;
  ackCheckpoint: number;
  eventsCount: number;
  summary: {
    acked: number;
    replayed: number;
    conflicts: number;
    retryable: number;
  };
  errorMessage: string | null;
  errorCode: string | null;
  receivedAt: string;
  acknowledgedAt: string | null;
  processedAt: string | null;
  lastIssue: {
    kind: string | null;
    status: "conflict" | "retryable" | null;
    message: string | null;
    at: string | null;
  } | null;
}

export interface OnecEndpointItem {
  id: string;
  name: string;
  status: "active" | "inactive";
  baseUrl: string | null;
  settings: {
    transport: "mock" | "http_service" | "odata";
    autoRetryLimit: number;
    paths: {
      factsExport: string;
      catalogImport: string;
      documentImport: string;
    };
    fieldAliases: {
      catalog: Record<string, string[]>;
      document: Record<string, string[]>;
    };
  };
  updatedAt: string;
}

export interface IntegrationJobItem {
  id: string;
  direction: "pull" | "push";
  entityType: string;
  status: "pending" | "processing" | "completed" | "failed" | "manual_retry";
  attempts: number;
  deadLetter: boolean;
  lastError: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
  endpoint: {
    id: string | null;
    name: string | null;
    status: "active" | "inactive" | null;
  };
  requestPayload: Record<string, unknown>;
  responsePayload: Record<string, unknown>;
  canRetry: boolean;
}

export interface SetupCompletionPayload {
  warehouseName: string;
  ownerFullName: string;
  locations: Array<{
    code: string;
    name: string;
    kind: LocationItem["kind"];
  }>;
  firstUser: {
    fullName: string;
    email: string;
    password: string;
    role: Exclude<Role, "owner">;
  };
  sku: {
    skuCode: string;
    barcode: string;
    name: string;
    unit: string;
    reorderPoint: number;
  };
}

export class ApiError extends Error {
  status: number;
  details: unknown;

  constructor(message: string, status: number, details: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api";
let authToken: string | null = null;

function emitApiEvent(
  type: "success" | "error",
  detail: { path: string; message?: string; status?: number; at: string }
) {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent("sklad:api", {
      detail: {
        type,
        ...detail
      }
    })
  );
}

export function setApiToken(token: string | null) {
  authToken = token;
}

function buildQuery(
  params?: { [key: string]: string | number | undefined | null }
) {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== "") {
      query.set(key, String(value));
    }
  }

  const serialized = query.toString();
  return serialized ? `?${serialized}` : "";
}

async function request<T>(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);

  if (authToken) {
    headers.set("Authorization", `Bearer ${authToken}`);
  }

  const isJsonBody = init.body && !(init.body instanceof FormData);
  if (isJsonBody) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
    headers
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json") ? await response.json() : await response.blob();

  if (!response.ok) {
    const message =
      payload instanceof Blob
        ? "Ошибка запроса"
        : typeof payload?.error === "string"
          ? payload.error
          : "Ошибка запроса";
    const details = payload instanceof Blob ? null : payload?.details ?? null;
    emitApiEvent("error", {
      path,
      message,
      status: response.status,
      at: new Date().toISOString()
    });
    throw new ApiError(message, response.status, details);
  }

  emitApiEvent("success", {
    path,
    status: response.status,
    at: new Date().toISOString()
  });

  return payload as T;
}

export const api = {
  login: (payload: { email: string; password: string }) =>
    request<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  me: () => request<ProfileResponse>("/auth/me"),
  refresh: () =>
    request<AuthResponse>("/auth/refresh", {
      method: "POST"
    }),
  logout: () =>
    request<void>("/auth/logout", {
      method: "POST"
    }),
  getSetupState: () => request<SetupState>("/setup/state"),
  completeSetup: (payload: SetupCompletionPayload) =>
    request<AuthResponse>("/setup/complete", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  dashboard: () => request<DashboardData>("/dashboard"),
  getAnalyticsOverview: (filters?: AnalyticsFilters) =>
    request<AnalyticsOverview>(`/analytics${buildQuery(filters ? { ...filters } : undefined)}`),
  downloadAnalyticsCsv: (filters?: AnalyticsFilters) =>
    request<Blob>(`/analytics/export${buildQuery(filters ? { ...filters } : undefined)}`),
  trackAnalyticsEvent: (payload: AnalyticsClientEventPayload) =>
    request<{ ok: true }>("/analytics/events", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getWarehouse: () => request<WarehouseSettings>("/warehouse"),
  updateWarehouse: (payload: { name?: string; code?: string; timezone?: string }) =>
    request<WarehouseSettings>("/warehouse", {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  getSkus: (search = "") => request<SkuItem[]>(`/skus${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  createSku: (payload: {
    skuCode: string;
    barcode: string;
    barcodes?: string[];
    name: string;
    unit: string;
    reorderPoint: number;
    active?: boolean;
    markable?: boolean;
  }) =>
    request<SkuItem>("/skus", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateSku: (
    id: string,
    payload: {
      skuCode?: string;
      barcode?: string;
      barcodes?: string[];
      name?: string;
      unit?: string;
      reorderPoint?: number;
      active?: boolean;
      markable?: boolean;
    }
  ) =>
    request<SkuItem>(`/skus/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  previewSkuImport: (rows: SkuImportDraftRow[]) =>
    request<SkuImportReport>("/skus/import/preview", {
      method: "POST",
      body: JSON.stringify({ rows })
    }),
  importSkus: (rows: SkuImportDraftRow[]) =>
    request<SkuImportReport>("/skus/import", {
      method: "POST",
      body: JSON.stringify({ rows })
    }),
  lookupSku: (barcodeOrCode: string) =>
    request<Pick<SkuItem, "id" | "skuCode" | "barcode" | "name">>(`/skus/lookup/${encodeURIComponent(barcodeOrCode)}`),
  getLocations: () => request<LocationItem[]>("/locations"),
  createLocation: (payload: { code: string; name: string; kind: LocationItem["kind"]; zone?: string; active?: boolean }) =>
    request<LocationItem>("/locations", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateLocation: (
    id: string,
    payload: { code?: string; name?: string; kind?: LocationItem["kind"]; zone?: string; active?: boolean }
  ) =>
    request<LocationItem>(`/locations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  bulkGenerateLocations: (payload: {
    zone: string;
    kind: LocationItem["kind"];
    rowFrom: number;
    rowTo: number;
    shelfFrom: number;
    shelfTo: number;
    binFrom: number;
    binTo: number;
    rowPad?: number;
    shelfPad?: number;
    binPad?: number;
    separator?: string;
    namePrefix?: string;
  }) =>
    request<BulkLocationResult>("/locations/bulk-generate", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getUsers: () => request<UserItem[]>("/users"),
  createUser: (payload: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    role: Exclude<Role, "owner">;
  }) =>
    request<UserItem>("/users", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateUser: (
    id: string,
    payload: {
      fullName?: string;
      email?: string;
      phone?: string | null;
      password?: string;
      role?: Role;
      status?: UserItem["status"];
    }
  ) =>
    request<UserItem>(`/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  getStock: (params?: { search?: string; locationId?: string }) =>
    request<StockItem[]>(`/stock${buildQuery(params)}`),
  downloadStockCsv: () => request<Blob>("/stock/export"),
  getInventorySessions: () => request<InventorySessionSummary[]>("/inventory/sessions"),
  getInventorySession: (id: string) => request<InventorySessionDetail>(`/inventory/sessions/${id}`),
  createInventorySession: (payload: {
    title: string;
    note?: string;
    sessionType: InventorySessionSummary["sessionType"];
    scopeKind: InventoryScopeKind;
    locationIds?: string[];
    skuIds?: string[];
    taskIds?: string[];
  }) =>
    request<{ id: string }>("/inventory/sessions", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  startInventorySession: (id: string) =>
    request<{ ok: true }>(`/inventory/sessions/${id}/start`, {
      method: "POST"
    }),
  pauseInventorySession: (id: string) =>
    request<{ ok: true }>(`/inventory/sessions/${id}/pause`, {
      method: "POST"
    }),
  resumeInventorySession: (id: string) =>
    request<{ ok: true }>(`/inventory/sessions/${id}/resume`, {
      method: "POST"
    }),
  closeInventorySession: (id: string) =>
    request<{ ok: true }>(`/inventory/sessions/${id}/close`, {
      method: "POST"
    }),
  countInventoryLine: (sessionId: string, lineId: string, payload: { countedQuantity: number; note?: string }) =>
    request<{ ok: true }>(`/inventory/sessions/${sessionId}/lines/${lineId}/count`, {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getInventoryDiscrepancies: () => request<InventoryDiscrepancyItem[]>("/inventory/discrepancies"),
  getTasks: (params?: { status?: string; type?: string }) =>
    request<TaskItem[]>(`/tasks${buildQuery(params)}`),
  createTask: (payload: {
    type: TaskItem["type"];
    title: string;
    note: string;
    priority: TaskItem["priority"];
    skuId?: string | null;
    sourceLocationId?: string | null;
    targetLocationId?: string | null;
    plannedQuantity: number;
    assignedTo?: string | null;
    documentNumber?: string | null;
    documentDate?: string | null;
    counterparty?: string | null;
    sourceLabel?: string | null;
  }) =>
    request<{ id: string }>("/tasks", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateTaskStatus: (id: string, status: TaskItem["status"]) =>
    request<{ ok: true }>(`/tasks/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    }),
  generateLabels: (payload: {
    format: "A4" | "A6";
    skuIds: string[];
    copies: number;
    title?: string;
  }) =>
    request<ArtifactItem>("/labels", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getArtifacts: (params?: { kind?: ArtifactItem["kind"]; limit?: number }) =>
    request<ArtifactItem[]>(`/artifacts${buildQuery(params)}`),
  downloadArtifact: (id: string) => request<Blob>(`/artifacts/${id}/download`),
  getAudit: (filters?: AuditFilters) =>
    request<AuditItem[]>(`/audit${buildQuery(filters ? { ...filters } : undefined)}`),
  downloadAuditCsv: (filters?: AuditFilters) =>
    request<Blob>(`/audit/export${buildQuery(filters ? { ...filters } : undefined)}`),
  getReportsOverview: () => request<ReportsOverview>("/reports/overview"),
  downloadReportCsv: (kind: "discrepancies" | "pending_tasks" | "negative_balances") =>
    request<Blob>(`/reports/${kind}/export`),
  getOnecEndpoint: () => request<OnecEndpointItem>("/integrations/onec/endpoint"),
  updateOnecEndpoint: (payload: {
    name?: string;
    status?: "active" | "inactive";
    baseUrl?: string | null;
    settings?: Partial<OnecEndpointItem["settings"]>;
  }) =>
    request<OnecEndpointItem>("/integrations/onec/endpoint", {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  importOnecCatalog: (payload: { items: Array<Record<string, unknown>> }) =>
    request<IntegrationJobItem>("/integrations/onec/catalog", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  importOnecDocuments: (payload: { items: Array<Record<string, unknown>> }) =>
    request<IntegrationJobItem>("/integrations/onec/documents", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  exportOnecFacts: (payload: { since?: string; limit?: number; includeInventoryAdjustments?: boolean }) =>
    request<IntegrationJobItem>("/integrations/onec/facts/export", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getIntegrationJobs: (params?: { limit?: number; status?: IntegrationJobItem["status"] }) =>
    request<IntegrationJobItem[]>(`/integrations/jobs${buildQuery(params)}`),
  retryIntegrationJob: (id: string) =>
    request<IntegrationJobItem>(`/integrations/jobs/${id}/retry`, {
      method: "POST"
    }),
  postSyncBatch: (payload: SyncBatchRequest) =>
    request<SyncBatchResult>("/sync/batches", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getSyncBatches: (params?: { limit?: number; status?: SyncBatchHistoryItem["status"] }) =>
    request<SyncBatchHistoryItem[]>(`/sync/batches${buildQuery(params)}`),
  getWorkerBootstrap: () => request<WorkerBootstrap>("/worker/bootstrap"),
  postOperation: (payload: OperationInput) =>
    request<OperationResponse>("/operations", {
      method: "POST",
      body: JSON.stringify(payload)
    })
};
