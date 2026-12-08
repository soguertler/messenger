import { useState, useEffect } from "react";
import type { RoomSettings } from "@messenger/bindings/client";
import { failure, type MatrixClient } from "@/lib/matrix";

const roomCaches = new WeakMap<MatrixClient, Map<string, RoomSettings>>();

function cacheSettings(client: MatrixClient, roomId: string, settings: RoomSettings) {
  const cache = roomCaches.get(client) ?? new Map<string, RoomSettings>();
  cache.set(roomId, settings);
  roomCaches.set(client, cache);
}

export function useRoomSettings(client: MatrixClient, roomId: string) {
  const [snapshot, setSnapshot] = useState(() => ({
    client,
    roomId,
    settings: roomCaches.get(client)?.get(roomId),
    error: "",
  }));
  const current =
    snapshot.client === client && snapshot.roomId === roomId
      ? snapshot
      : { settings: roomCaches.get(client)?.get(roomId), error: "" };
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const previous = roomCaches.get(client)?.get(roomId);
    client
      .roomSettings(roomId)
      .then((value) => {
        if (!active) return;
        const latest = roomCaches.get(client)?.get(roomId);
        const settings = latest === previous ? value : (latest ?? value);
        cacheSettings(client, roomId, settings);
        setSnapshot({ client, roomId, settings, error: "" });
      })
      .catch((e) => {
        if (active)
          setSnapshot({
            client,
            roomId,
            settings: roomCaches.get(client)?.get(roomId),
            error: failure(e),
          });
      });
    return () => {
      active = false;
    };
  }, [client, roomId, attempt]);

  return {
    settings: current.settings,
    error: current.error,
    retry: () => setAttempt((n) => n + 1),
    updateSettings: (changes: Partial<RoomSettings>) => {
      const cached = roomCaches.get(client)?.get(roomId);
      if (!cached) return;
      const settings = { ...cached, ...changes };
      cacheSettings(client, roomId, settings);
      setSnapshot({ client, roomId, settings, error: current.error });
    },
  };
}
