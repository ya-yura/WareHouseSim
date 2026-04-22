import { useEffect, useState } from "react";
import { api, ApiError, OperationInput } from "../lib/api";
import { enqueueOperation, loadQueue, PendingOperation, saveQueue } from "../lib/offlineQueue";

export function useOfflineQueue(onSynced?: () => Promise<void> | void) {
  const [queue, setQueue] = useState<PendingOperation[]>(() => loadQueue());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncQueue = async () => {
    const currentQueue = loadQueue();

    if (currentQueue.length === 0) {
      setQueue([]);
      setSyncError(null);
      return;
    }

    setIsSyncing(true);
    setSyncError(null);

    const remaining: PendingOperation[] = [];

    for (const item of currentQueue) {
      try {
        await api.postOperation(item.payload);
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
          setSyncError(`${error.message}. Операция удалена из очереди, потому что это бизнес-конфликт, а не проблема связи.`);
          continue;
        }

        remaining.push(item);
        setSyncError(error instanceof Error ? error.message : "Не удалось синхронизировать очередь");
      }
    }

    saveQueue(remaining);
    setQueue(remaining);
    setIsSyncing(false);

    if (remaining.length !== currentQueue.length) {
      await onSynced?.();
    }
  };

  const addToQueue = (payload: OperationInput) => {
    enqueueOperation(payload);
    setQueue(loadQueue());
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
    addToQueue,
    syncQueue
  };
}
