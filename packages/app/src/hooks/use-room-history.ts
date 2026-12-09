import { useSearchTimeline } from "@/hooks/use-search-timeline";
import { applyMessageEdits } from "@/lib/message-edits";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { MatrixClient } from "@/lib/matrix";
import { initialTimelineHistory, useHistoryPagination } from "@/hooks/use-history-pagination";
import { useMessageReactions } from "@/hooks/use-message-reactions";
import { useOutgoingMessages } from "@/hooks/use-outgoing-messages";
import { mergeEvents } from "@/lib/merge-events";
import { failure } from "@/lib/matrix";
import type { TimelineEvent } from "@/lib/types";

function useTimelineEvents(events: TimelineEvent[], start: number) {
  "use memo";
  return {
    visible: applyMessageEdits(events, start),
    raw: events.slice(start),
    encrypted: events.filter((event) => event.type === "m.room.encrypted"),
  };
}

export function useRoomHistory(client: MatrixClient, roomId: string, targetEvent?: string) {
  const [history, setHistory] = useState(() => initialTimelineHistory({ events: [], older: null }));
  const reactionControls = useMessageReactions(client, roomId, history.events, setHistory);
  const targetIndex = targetEvent
    ? history.events.findIndex((event) => event.event_id === targetEvent)
    : -1;
  const visibleStart =
    targetIndex >= 0
      ? Math.min(history.visibleStart, Math.max(0, targetIndex - 8))
      : history.visibleStart;
  const timeline = useTimelineEvents(history.events, visibleStart);
  const pagination = useHistoryPagination(client, roomId, { ...history, visibleStart }, setHistory);
  const { localEvents, outgoing, eventKeys, store } = useOutgoingMessages(
    client,
    roomId,
    history.events,
  );
  const newest = useRef(history.events.at(-1)?.event_id);
  useEffect(() => {
    newest.current = history.events.at(-1)?.event_id;
  }, [history.events]);

  const [live, setLive] = useState(false);
  const [receiptRevision, setReceiptRevision] = useState(0);
  const [readReceipts, setReadReceipts] = useState<Record<string, string>>({});
  const latestEventId = history.events.at(-1)?.event_id;
  const fetchReceipts = useEffectEvent(() =>
    client.readReceipts(
      roomId,
      history.events.slice(-40).map(({ event_id }) => event_id),
    ),
  );
  useEffect(() => {
    if (!latestEventId) return;
    let active = true;
    const timer = setTimeout(() => {
      void fetchReceipts()
        .then((receipts) => {
          if (active) setReadReceipts(receipts);
        })
        .catch(() => {});
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [latestEventId, receiptRevision]);

  const [readError, setReadError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let retry: ReturnType<typeof setTimeout>;

    async function follow() {
      try {
        for await (const batch of client.timelineUpdates(roomId, signal, () => {
          if (!signal.aborted) setReceiptRevision((revision) => revision + 1);
        })) {
          if (batch) {
            setHistory((current) => {
              const events = mergeEvents(current.events, batch);
              return { ...current, events };
            });
            continue;
          }

          if (!newest.current) {
            const cached = await client.cachedHistory(roomId).catch(() => undefined);
            if (signal.aborted) return;
            if (cached) {
              newest.current = cached.events.at(-1)?.event_id;
              setHistory((current) =>
                current.events.length ? current : initialTimelineHistory(cached),
              );
            }
          }
          const anchor = newest.current;
          let page = await client.historyPage(roomId);
          const seen = new Set<string>();
          while (
            !signal.aborted &&
            anchor &&
            page.older &&
            !seen.has(page.older) &&
            !page.events.some((event) => event.event_id === anchor)
          ) {
            seen.add(page.older);
            const previous = await client.historyPage(roomId, page.older);
            page = { events: mergeEvents(previous.events, page.events), older: previous.older };
          }
          if (signal.aborted) return;
          newest.current = page.events.at(-1)?.event_id ?? anchor;
          setHistory((current) => ({
            ...current,
            events: mergeEvents(current.events, page.events),
            older: anchor ? current.older : page.older,
          }));
          setLive(true);
          setReceiptRevision((revision) => revision + 1);
          setReadError("");
        }
      } catch (error) {
        if (signal.aborted) return;
        setReadError(failure(error));
        retry = setTimeout(follow, 3000);
      }
    }
    void follow();
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, [client, roomId]);

  useEffect(() => {
    if (targetIndex < 0 || visibleStart === history.visibleStart) return;
    setHistory((current) => ({
      ...current,
      visibleStart: Math.min(current.visibleStart, visibleStart),
    }));
  }, [history.visibleStart, targetIndex, visibleStart]);

  const targetContext = useSearchTimeline(
    client,
    roomId,
    targetIndex < 0 ? targetEvent : undefined,
    history.events,
  );

  const { encrypted } = timeline;
  const retryDecryption = useEffectEvent(() => client.retryDecryption(roomId, encrypted));
  const needsKeys = encrypted.length > 0;
  useEffect(() => {
    if (!needsKeys) return;
    let active = true;
    let delay = 3000;
    let timer = setTimeout(attempt, delay);
    async function attempt() {
      const events = await retryDecryption().catch(() => []);
      if (!active) return;
      if (events.length) {
        setHistory((current) => ({ ...current, events: mergeEvents(current.events, events) }));
      }
      delay = Math.min(delay * 2, 30000);
      timer = setTimeout(attempt, delay);
    }
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, roomId, needsKeys]);

  return {
    events: localEvents.length ? [...timeline.visible, ...localEvents] : timeline.visible,
    rawEvents: localEvents.length ? [...timeline.raw, ...localEvents] : timeline.raw,
    outgoing,
    eventKeys,
    readReceipts,
    targetContext,
    targetLoading: !!targetEvent && targetIndex < 0 && !targetContext,
    readEventId: live && (!targetEvent || targetIndex >= 0) ? latestEventId : undefined,
    sendMessage: (body: string, format: () => Promise<string | undefined>) =>
      store.send(body, format),
    ...reactionControls,
    ...pagination,
    error: readError,
  };
}
