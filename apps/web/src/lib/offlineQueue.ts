import { OperationInput, WorkerBootstrap } from "./api";

const QUEUE_KEY = "sklad-start-worker-queue";
const SNAPSHOT_KEY = "sklad-start-worker-snapshot";

export interface PendingOperation {
  clientId: string;
  createdAt: string;
  payload: OperationInput;
}

export function loadQueue(): PendingOperation[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as PendingOperation[]) : [];
  } catch {
    return [];
  }
}

export function saveQueue(queue: PendingOperation[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export function enqueueOperation(payload: OperationInput) {
  const queue = loadQueue();
  const clientId = crypto.randomUUID();
  const item = {
    clientId,
    createdAt: new Date().toISOString(),
    payload: {
      ...payload,
      clientOperationId: payload.clientOperationId ?? clientId
    }
  };
  queue.push(item);
  saveQueue(queue);
  return item;
}

export function saveWorkerSnapshot(snapshot: WorkerBootstrap) {
  localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
}

export function loadWorkerSnapshot(): WorkerBootstrap | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as WorkerBootstrap) : null;
  } catch {
    return null;
  }
}
