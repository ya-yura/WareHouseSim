import { useEffect, useState } from "react";
import { api, OperationInput, SyncBatchResult, TaskItem } from "../lib/api";
import {
  buildPendingBatch,
  enqueueOperation,
  enqueueTaskStatus,
  loadQueue,
  loadSyncState,
  PendingSyncEvent,
  saveQueue,
  saveSyncState
} from "../lib/offlineQueue";

export function useOfflineQueue(onSynced?: () => Promise<void> | void) {
  const [queue, setQueue] = useState<PendingSyncEvent[]>(() => loadQueue());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastBatch, setLastBatch] = useState<SyncBatchResult | null>(() => loadSyncState().lastBatch);

  const syncQueue = async () => {
    const currentQueue = loadQueue();
    const state = loadSyncState();

    if (currentQueue.length === 0 && !state.pendingBatch) {
      setQueue([]);
      setSyncError(null);
      return;
    }

    const batch = state.pendingBatch ?? buildPendingBatch(currentQueue, state);
    if (!batch) {
      saveSyncState({
        ...state,
        pendingBatch: null
      });
      setQueue(currentQueue);
      return;
    }

    setIsSyncing(true);
    setSyncError(null);

    saveSyncState({
      ...state,
      pendingBatch: batch
    });

    try {
      const result = await api.postSyncBatch(batch);
      const resultMap = new Map(result.events.map((event) => [event.clientEventId, event]));
      const batchEventIds = new Set(batch.events.map((event) => event.clientEventId));
      const remaining = currentQueue.flatMap((item) => {
        if (!batchEventIds.has(item.clientEventId)) {
          return [item];
        }

        const resolved = resultMap.get(item.clientEventId);
        if (!resolved) {
          return [item];
        }

        if (resolved.status === "retryable") {
          return [
            {
              ...item,
              attempts: item.attempts + 1,
              lastError: resolved.errorMessage ?? "Нужна повторная отправка"
            }
          ];
        }

        return [];
      });

      saveQueue(remaining);
      saveSyncState({
        ...loadSyncState(),
        checkpoint: Math.max(state.checkpoint, result.checkpoint.acknowledged),
        lastSyncedAt: result.acknowledgedAt,
        pendingBatch: null,
        lastBatch: result
      });

      setQueue(remaining);
      setLastBatch(result);

      if (result.summary.retryable > 0) {
        setSyncError(`Не все действия ушли: ${result.summary.retryable} требуют повторной отправки.`);
      } else if (result.summary.conflicts > 0) {
        setSyncError(
          `Есть конфликты синхронизации: ${result.summary.conflicts}. Эти действия сняты из очереди и требуют ручного разбора.`
        );
      } else {
        setSyncError(null);
      }

      if (remaining.length !== currentQueue.length) {
        await onSynced?.();
      }
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Не удалось синхронизировать очередь");
    } finally {
      setIsSyncing(false);
    }
  };

  const addToQueue = (payload: OperationInput) => {
    const item = enqueueOperation(payload);
    setQueue(loadQueue());
    return item;
  };

  const addTaskStatusToQueue = (taskId: string, status: TaskItem["status"]) => {
    const item = enqueueTaskStatus(taskId, status);
    setQueue(loadQueue());
    return item;
  };

  useEffect(() => {
    const onOnline = () => {
      void syncQueue();
    };

    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  return {
    queue,
    isSyncing,
    syncError,
    lastBatch,
    addToQueue,
    addTaskStatusToQueue,
    syncQueue
  };
}
