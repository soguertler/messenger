import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { useMessageReactions } from "@/hooks/use-message-reactions";
import { failure, type MatrixClient } from "@/lib/matrix";
import type { TimelineEvent } from "@/lib/types";
import { mergeEvents } from "@/lib/merge-events";
import { applyMessageEdits } from "@/lib/message-edits";

type Direction = "older" | "newer";
type Window = {
  target: string;
  events: TimelineEvent[];
  older: string | null;
  newer: string | null;
  error?: string;
};

export function useSearchTimeline(
  client: MatrixClient,
  room: string,
  target: string | undefined,
  live: TimelineEvent[],
) {
  const [window, setWindow] = useState<Window>();
  const [loading, setLoading] = useState<Direction>();
  const [pageError, setPageError] = useState<{
    target: string;
    direction: Direction;
    message: string;
  }>();
  const currentRequest = useRef<object>(undefined);

  useEffect(() => {
    currentRequest.current = undefined;
    setLoading(undefined);
    setPageError(undefined);
    if (!target) return;
    let active = true;
    void client.messageContext(room, target).then(
      (page) => {
        if (!active) return;
        if (applyMessageEdits(page.events).some((event) => event.event_id === target))
          setWindow({ ...page, target });
        else
          setWindow({ target, events: [], older: null, newer: null, error: "Message unavailable" });
      },
      (error: unknown) => {
        if (active)
          setWindow({ target, events: [], older: null, newer: null, error: failure(error) });
      },
    );
    return () => {
      active = false;
      currentRequest.current = undefined;
    };
  }, [client, room, target]);

  const current = target && window?.target === target ? window : undefined;
  const livePositions = new Map(current ? live.map((event, index) => [event.event_id, index]) : []);
  const events = current?.events ?? [];
  const overlap = events.findIndex((event) => livePositions.has(event.event_id));
  const synced = overlap >= 0;
  const rawEvents = synced
    ? mergeEvents(events, live.slice(livePositions.get(events[overlap]!.event_id)))
    : events;

  const updateWindow = useCallback(
    (update: SetStateAction<Window>) => {
      setWindow((value) => {
        if (!value || value.target !== target) return value;
        return typeof update === "function" ? update(value) : update;
      });
    },
    [target],
  );
  const reactions = useMessageReactions(client, room, rawEvents, updateWindow);
  if (!current) return;

  async function load(direction: Direction) {
    const cursor = window?.[direction];
    if (!cursor || currentRequest.current) return;
    const request = {};
    currentRequest.current = request;
    setLoading(direction);
    setPageError(undefined);
    try {
      const page =
        direction === "older"
          ? await client.historyPage(room, cursor)
          : await client.newerHistory(room, cursor);
      const next = "older" in page ? page.older : page.newer;
      if (currentRequest.current !== request) return;
      setWindow((value) => {
        if (!value || value.target !== target) return value;
        const events =
          direction === "older"
            ? mergeEvents(page.events, value.events)
            : mergeEvents(value.events, page.events);
        return { ...value, events, [direction]: next === cursor ? null : next };
      });
    } catch (error) {
      if (currentRequest.current === request && target)
        setPageError({ target, direction, message: failure(error) });
    } finally {
      if (currentRequest.current === request) {
        currentRequest.current = undefined;
        setLoading(undefined);
      }
    }
  }

  return {
    events: applyMessageEdits(rawEvents),
    rawEvents,
    ...reactions,
    hasOlder: !!current.older,
    hasNewer: !!current.newer && !synced,
    loadingOlder: loading === "older",
    loadingNewer: loading === "newer",
    olderError:
      pageError && pageError.target === target && pageError.direction === "older"
        ? pageError.message
        : undefined,
    newerError:
      pageError && pageError.target === target && pageError.direction === "newer"
        ? pageError.message
        : undefined,
    loadOlder: () => void load("older"),
    loadNewer: () => void load("newer"),
    error: current.error,
  };
}
