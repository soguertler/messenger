import { createRequestCache } from "@/lib/request-cache";
import { useState, useEffect, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import { failure, type MatrixClient } from "@/lib/matrix";
import type { HistoryPage } from "@/lib/types";
import { mergeEvents } from "@/lib/merge-events";
const historyBatchSize = 100;
const bufferedPageCount = 3;
const renderBatchSize = 24;

export type TimelineHistory = HistoryPage & { visibleStart: number };

export function initialTimelineHistory(page: HistoryPage): TimelineHistory {
  return { ...page, visibleStart: Math.max(0, page.events.length - historyBatchSize) };
}

export function useHistoryPagination(
  client: MatrixClient,
  roomId: string,
  { older: cursor, visibleStart }: TimelineHistory,
  setHistory: Dispatch<SetStateAction<TimelineHistory>>,
) {
  const [olderError, setOlderError] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const pending = useRef(false);

  const pages = useMemo(
    () => createRequestCache((cursor) => client.historyPage(roomId, cursor)),
    [client, roomId],
  );

  useEffect(() => {
    let active = true;
    async function prefetch() {
      let next = cursor;
      const seen = new Set<string>();
      while (active && next && !seen.has(next) && seen.size < bufferedPageCount) {
        seen.add(next);
        const page = await pages.load(next);
        next = page.older;
      }
    }
    if (visibleStart < historyBatchSize * bufferedPageCount) {
      // Foreground pagination retries a failed speculative request.
      void prefetch().catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [cursor, visibleStart, pages]);

  async function loadOlder() {
    if (visibleStart > 0) {
      setHistory((current) => ({
        ...current,
        visibleStart: Math.max(0, current.visibleStart - renderBatchSize),
      }));
      return;
    }
    if (!cursor || pending.current) return;
    pending.current = true;
    setLoadingOlder(true);
    setOlderError("");
    try {
      const result = await pages.load(cursor);
      pages.forget(cursor);
      setHistory((current) => {
        if (current.older !== cursor) return current;
        const existing = new Set(current.events.map((event) => event.event_id));
        const earlier = mergeEvents([], result.events).filter(
          (event) => !existing.has(event.event_id),
        );
        return {
          events: [...earlier, ...current.events],
          older: result.older === cursor ? null : result.older,
          visibleStart: Math.max(0, current.visibleStart + earlier.length - renderBatchSize),
        };
      });
    } catch (error) {
      setOlderError(failure(error));
    } finally {
      pending.current = false;
      setLoadingOlder(false);
    }
  }
  return {
    hasOlder: visibleStart > 0 || cursor !== null,
    loadOlder,
    loadingOlder,
    olderError,
  };
}
