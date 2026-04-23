import {
  OperationInput,
  SyncBatchRequest,
  SyncBatchResult,
  SyncEventPayload,
  TaskItem,
  WorkerBootstrap
} from "./api";

const QUEUE_KEY = "sklad-start-sync-queue";
const SNAPSHOT_KEY = "sklad-start-worker-snapshot";
const SYNC_STATE_KEY = "sklad-start-sync-state";

export type PendingSyncEvent =
  | ({
      createdAt: string;
      attempts: number;
      lastError: string | null;
    } & Extract<SyncEventPayload, { kind: "operation.execute" }>)
  | ({
      createdAt: string;
      attempts: number;
      lastError: string | null;
    } & Extract<SyncEventPayload, { kind: "task.status.update" }>);

export type SyncState = {
  deviceId: string;
  checkpoint: number;
  nextSequence: number;
  lastSyncedAt: string | null;
  pendingBatch: SyncBatchRequest | null;
  lastBatch: SyncBatchResult | null;
};

function defaultSyncState(): SyncState {
  return {
    deviceId: crypto.randomUUID(),
    checkpoint: 0,
    nextSequence: 1,
    lastSyncedAt: null,
    pendingBatch: null,
    lastBatch: null
  };
}

function cloneTask(task: WorkerBootstrap["tasks"][number]): WorkerBootstrap["tasks"][number] {
  return {
    ...task,
    sku: task.sku ? { ...task.sku } : null,
    sourceLocation: task.sourceLocation ? { ...task.sourceLocation } : null,
    targetLocation: task.targetLocation ? { ...task.targetLocation } : null,
    assignee: task.assignee ?? null,
    metadata: task.metadata ? { ...task.metadata } : undefined
  };
}

function cloneSnapshot(snapshot: WorkerBootstrap) {
  return {
    generatedAt: snapshot.generatedAt,
    tasks: snapshot.tasks.map(cloneTask),
    locations: snapshot.locations.map((location) => ({ ...location })),
    skus: snapshot.skus.map((sku) => ({ ...sku }))
  } satisfies WorkerBootstrap;
}

function updateTaskStatus(task: WorkerBootstrap["tasks"][number], status: TaskItem["status"]): WorkerBootstrap["tasks"][number] {
  const base = cloneTask(task);

  if (status === "completed") {
    return {
      ...base,
      status,
      completedQuantity: base.plannedQuantity,
      remainingQuantity: 0
    };
  }

  return {
    ...base,
    status
  };
}

function applyTaskProgress(
  task: WorkerBootstrap["tasks"][number],
  payload: OperationInput
): WorkerBootstrap["tasks"][number] {
  const base = cloneTask(task);

  if (payload.type === "count") {
    return {
      ...base,
      status: "completed" as const,
      completedQuantity: base.plannedQuantity,
      remainingQuantity: 0
    };
  }

  const nextCompleted = Math.min(base.completedQuantity + (payload.quantity ?? 0), base.plannedQuantity);

  return {
    ...base,
    status: nextCompleted >= task.plannedQuantity ? ("completed" as const) : ("in_progress" as const),
    completedQuantity: nextCompleted,
    remainingQuantity: Math.max(base.plannedQuantity - nextCompleted, 0)
  };
}

function findSku(snapshot: WorkerBootstrap, payload: OperationInput) {
  if (payload.skuId) {
    return snapshot.skus.find((sku) => sku.id === payload.skuId) ?? null;
  }

  return (
    snapshot.skus.find((sku) => sku.barcode === payload.barcode || sku.skuCode === payload.barcode) ?? null
  );
}

function applyEventToSnapshot(snapshot: WorkerBootstrap, event: PendingSyncEvent) {
  const next = cloneSnapshot(snapshot);

  if (event.kind === "task.status.update") {
    next.tasks = next.tasks.map((task) =>
      task.id === event.payload.taskId ? updateTaskStatus(task, event.payload.status) : task
    );
    return next;
  }

  next.tasks = next.tasks.map((task) =>
    task.id === event.payload.taskId ? applyTaskProgress(task, event.payload) : task
  );

  const sku = findSku(next, event.payload);
  if (!sku) {
    return next;
  }

  if (event.payload.type === "receive") {
    sku.totalQuantity += event.payload.quantity ?? 0;
  }

  if (event.payload.type === "pick" && !event.payload.targetLocationId) {
    sku.totalQuantity = Math.max(0, sku.totalQuantity - (event.payload.quantity ?? 0));
  }

  return next;
}

export function loadQueue(): PendingSyncEvent[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as PendingSyncEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveQueue(queue: PendingSyncEvent[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export function loadSyncState(): SyncState {
  try {
    const raw = localStorage.getItem(SYNC_STATE_KEY);
    if (!raw) {
      return defaultSyncState();
    }

    const parsed = JSON.parse(raw) as Partial<SyncState>;
    return {
      ...defaultSyncState(),
      ...parsed,
      pendingBatch: parsed.pendingBatch ?? null,
      lastBatch: parsed.lastBatch ?? null
    };
  } catch {
    return defaultSyncState();
  }
}

export function saveSyncState(state: SyncState) {
  localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
}

export function buildSyncDevice(state = loadSyncState()) {
  return {
    id: state.deviceId,
    name: `PWA Worker ${state.deviceId.slice(0, 8)}`,
    platform: "web" as const,
    appVersion: "0.3.0"
  };
}

export function enqueueOperation(payload: OperationInput) {
  const queue = loadQueue();
  const state = loadSyncState();
  const clientEventId = crypto.randomUUID();
  const item: PendingSyncEvent = {
    kind: "operation.execute",
    clientEventId,
    sequence: state.nextSequence,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    payload: {
      ...payload,
      clientOperationId: payload.clientOperationId ?? clientEventId
    }
  };

  queue.push(item);
  saveQueue(queue);
  saveSyncState({
    ...state,
    nextSequence: state.nextSequence + 1
  });

  return item;
}

export function enqueueTaskStatus(taskId: string, status: TaskItem["status"]) {
  const queue = loadQueue();
  const state = loadSyncState();
  const item: PendingSyncEvent = {
    kind: "task.status.update",
    clientEventId: crypto.randomUUID(),
    sequence: state.nextSequence,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    payload: {
      taskId,
      status
    }
  };

  queue.push(item);
  saveQueue(queue);
  saveSyncState({
    ...state,
    nextSequence: state.nextSequence + 1
  });

  return item;
}

export function buildPendingBatch(queue = loadQueue(), state = loadSyncState()) {
  if (queue.length === 0) {
    return null;
  }

  return {
    batchId: crypto.randomUUID(),
    checkpoint: state.checkpoint,
    device: buildSyncDevice(state),
    events: [...queue]
      .sort((left, right) => left.sequence - right.sequence)
      .map(({ attempts: _attempts, lastError: _lastError, createdAt: _createdAt, ...event }) => event)
  } satisfies SyncBatchRequest;
}

export function saveWorkerSnapshot(snapshot: WorkerBootstrap) {
  localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
}

export function loadWorkerSnapshot(): WorkerBootstrap | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) {
      return null;
    }

    const base = JSON.parse(raw) as WorkerBootstrap;
    const queue = loadQueue().sort((left, right) => left.sequence - right.sequence);

    return queue.reduce((snapshot, event) => applyEventToSnapshot(snapshot, event), base);
  } catch {
    return null;
  }
}
