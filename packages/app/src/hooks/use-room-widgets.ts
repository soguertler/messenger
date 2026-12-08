import { useEffect, useRef, useState } from "react";
import type { RoomWidget } from "@messenger/bindings/client";
import { useMessengerSession } from "@/session-context";
import { failure } from "@/lib/matrix";
import { widgetUrl } from "@/lib/call/widget";

export function useRoomWidgets(roomId: string, enabled: boolean) {
  const { client } = useMessengerSession();
  const [widgets, setWidgets] = useState<RoomWidget[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const changes = useRef(new Map<string, { widget: RoomWidget | null; expires: number }>());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const snapshot = await client.roomWidgets(roomId);
        if (!active) return;
        const rows = new Map(snapshot.widgets.map((entry) => [entry.id, entry]));
        for (const [id, { widget, expires }] of changes.current) {
          if (rows.has(id) === !!widget || Date.now() >= expires) changes.current.delete(id);
          else if (widget) rows.set(id, widget);
          else rows.delete(id);
        }
        setWidgets([...rows.values()]);
        setCanEdit(snapshot.canEdit);
      } catch (cause) {
        if (active) console.error("Could not load room widgets", cause);
      } finally {
        if (active) timer = setTimeout(() => void refresh(), 2500);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, roomId, enabled]);

  async function edit(action: () => Promise<void>) {
    if (!enabled || !canEdit || running.current) return false;
    running.current = true;
    setPending(true);
    setError("");
    try {
      await action();
      return true;
    } catch (cause) {
      setError(failure(cause));
      return false;
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  return {
    widgets: enabled ? widgets : [],
    canEdit: enabled && canEdit,
    pending,
    error,
    add(name: string, url: string, avatarUrl?: string) {
      return edit(async () => {
        widgetUrl(url);
        const widget = await client.addRoomWidget(
          roomId,
          name,
          url,
          avatarUrl?.trim() || undefined,
        );
        changes.current.set(widget.id, { widget, expires: Date.now() + 30_000 });
        setWidgets((current) => [...current.filter(({ id }) => id !== widget.id), widget]);
      });
    },
    remove(id: string) {
      return edit(async () => {
        await client.removeRoomWidget(roomId, id);
        changes.current.set(id, { widget: null, expires: Date.now() + 30_000 });
        setWidgets((current) => current.filter((entry) => entry.id !== id));
      });
    },
  };
}

export type RoomWidgets = ReturnType<typeof useRoomWidgets>;
