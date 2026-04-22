export type Role = "owner" | "admin" | "worker";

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

export interface SkuItem {
  id: string;
  skuCode: string;
  barcode: string;
  name: string;
  unit: string;
  reorderPoint: number;
}

export interface LocationItem {
  id: string;
  code: string;
  name: string;
  kind: "receiving" | "storage" | "picking" | "staging";
}

export interface UserItem {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  status: "active" | "inactive";
}

export interface StockItem {
  id: string;
  quantity: number;
  updatedAt: string;
  sku: SkuItem;
  location: LocationItem;
}

export interface TaskItem {
  id: string;
  type: "receive" | "putaway" | "pick" | "count" | "transfer";
  status: "open" | "in_progress" | "completed";
  priority: "low" | "normal" | "high";
  title: string;
  note: string;
  plannedQuantity: number;
  completedQuantity: number;
  sku: Pick<SkuItem, "id" | "skuCode" | "barcode" | "name"> | null;
  sourceLocation: Pick<LocationItem, "id" | "code"> | null;
  targetLocation: Pick<LocationItem, "id" | "code"> | null;
  assignee?: Pick<UserItem, "id" | "fullName"> | null;
}

export interface AuditItem {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
  actorName: string | null;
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
  getSkus: (search = "") => request<SkuItem[]>(`/skus${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  createSku: (payload: {
    skuCode: string;
    barcode: string;
    name: string;
    unit: string;
    reorderPoint: number;
  }) =>
    request<{ id: string }>("/skus", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  importSkus: (rows: Array<{ skuCode: string; barcode: string; name: string; unit: string; reorderPoint: number }>) =>
    request<{ imported: number }>("/skus/import", {
      method: "POST",
      body: JSON.stringify({ rows })
    }),
  lookupSku: (barcodeOrCode: string) =>
    request<Pick<SkuItem, "id" | "skuCode" | "barcode" | "name">>(`/skus/lookup/${encodeURIComponent(barcodeOrCode)}`),
  getLocations: () => request<LocationItem[]>("/locations"),
  createLocation: (payload: { code: string; name: string; kind: LocationItem["kind"] }) =>
    request<{ id: string }>("/locations", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getUsers: () => request<UserItem[]>("/users"),
  createUser: (payload: { fullName: string; email: string; password: string; role: Exclude<Role, "owner"> }) =>
    request<{ id: string }>("/users", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getStock: (params?: { search?: string; locationId?: string }) => {
    const query = new URLSearchParams();
    if (params?.search) {
      query.set("search", params.search);
    }
    if (params?.locationId) {
      query.set("locationId", params.locationId);
    }
    return request<StockItem[]>(`/stock${query.toString() ? `?${query.toString()}` : ""}`);
  },
  downloadStockCsv: () => request<Blob>("/stock/export"),
  getTasks: (params?: { status?: string; type?: string }) => {
    const query = new URLSearchParams();
    if (params?.status) {
      query.set("status", params.status);
    }
    if (params?.type) {
      query.set("type", params.type);
    }
    return request<TaskItem[]>(`/tasks${query.toString() ? `?${query.toString()}` : ""}`);
  },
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
  getAudit: () => request<AuditItem[]>("/audit"),
  getWorkerBootstrap: () => request<WorkerBootstrap>("/worker/bootstrap"),
  postOperation: (payload: OperationInput) =>
    request<{ ok: boolean; movementId: string }>("/operations", {
      method: "POST",
      body: JSON.stringify(payload)
    })
};
