import { useCallback, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { MatrixClient } from "@/lib/matrix";
import type { HistoryPage, TimelineEvent } from "@/lib/types";
import { indexReactions } from "@/lib/reactions";
import { mergeEvents } from "@/lib/merge-events";
export function useMessageReactions<T extends HistoryPage>(
  client: MatrixClient,
  roomId: string,
  events: TimelineEvent[],
  setHistory: Dispatch<SetStateAction<T>>,
) {
  const reactions = indexReactions(events, client.userId);
  const currentReactions = useRef(reactions);
  useLayoutEffect(() => {
    currentReactions.current = reactions;
  }, [reactions]);
  const pendingReactions = useRef(new Set<string>());
  const toggleReaction = useCallback(
    (target: string, key: string) => {
      const operation = JSON.stringify([target, key]);
      const pending = pendingReactions.current;
      if (pending.has(operation)) return Promise.resolve();
      pending.add(operation);
      const own = currentReactions.current
        .get(target)
        ?.find((reaction) => reaction.key === key)?.ownEventIds;
      return updateReaction(client, roomId, target, key, own, setHistory).finally(() =>
        pending.delete(operation),
      );
    },
    [client, roomId, setHistory],
  );
  return { reactions, toggleReaction };
}

async function updateReaction<T extends HistoryPage>(
  client: MatrixClient,
  roomId: string,
  target: string,
  key: string,
  own: readonly string[] | undefined,
  setHistory: Dispatch<SetStateAction<T>>,
) {
  function record(eventId: string, type: string, content: TimelineEvent["content"]) {
    const event = {
      event_id: eventId,
      type,
      content,
      sender: client.userId,
      origin_server_ts: Date.now(),
    };
    setHistory((current) => ({ ...current, events: mergeEvents(current.events, [event]) }));
  }
  if (own?.length) {
    for (const id of own) {
      await client.removeReaction(roomId, id);
      setHistory((current) => ({
        ...current,
        events: current.events.filter((event) => event.event_id !== id),
      }));
    }
  } else {
    record(await client.sendReaction(roomId, target, key), "m.reaction", {
      "m.relates_to": { rel_type: "m.annotation", event_id: target, key },
    });
  }
}
