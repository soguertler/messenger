import { WidgetApiImpl } from "@matrix-widget-toolkit/api";
import {
  EventDirection,
  MatrixCapabilities,
  WidgetApi,
  WidgetApiToWidgetAction,
  WidgetEventCapability,
  type ISendEventToWidgetActionRequest,
} from "matrix-widget-api";
import {
  latestSnapshot,
  playbackEvent,
  readSnapshot,
  type Playback,
  type Snapshot,
} from "./playback";
import {
  buildQueue,
  heartbeatInterval,
  presenceEvent,
  presenceLifetime,
  queueEvent,
  readActivity,
  type Activity,
  type QueueItem,
  type QueueUpdate,
  type Viewer,
} from "./room-activity";

export interface RoomState {
  playback?: Snapshot;
  queue: QueueItem[];
  viewers: Viewer[];
}

export function connectRoom() {
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.split("?").at(-1)?.replace(/^#\/?/u, ""));
  const param = (key: string) => query.get(key) ?? fragment.get(key);
  const widgetId = param("widgetId");
  const roomId = param("matrix_room_id") ?? param("roomId");
  if (window.parent === window || !widgetId || !roomId?.startsWith("!")) return;

  const parentUrl = param("parentUrl");
  const transport = new WidgetApi(widgetId, parentUrl ? new URL(parentUrl).origin : "*");
  const capabilities = [playbackEvent, queueEvent, presenceEvent].flatMap((type) => [
    WidgetEventCapability.forRoomEvent(EventDirection.Send, type),
    WidgetEventCapability.forRoomEvent(EventDirection.Receive, type),
  ]);
  const delayedLeaveCapabilities = [
    MatrixCapabilities.MSC4157SendDelayedEvent,
    MatrixCapabilities.MSC4157UpdateDelayedEvent,
  ];
  const memberEvent = "m.room.member";
  const avatarCapabilities = [
    WidgetEventCapability.forStateEvent(EventDirection.Receive, memberEvent),
    MatrixCapabilities.MSC4039DownloadFile,
  ];
  const client = new WidgetApiImpl(
    transport,
    widgetId,
    { roomId, isOpenedByClient: true },
    { capabilities: [...capabilities, ...avatarCapabilities, ...delayedLeaveCapabilities] },
  );
  const scope = { widgetId, roomId };
  const sender = param("matrix_user_id") ?? param("userId");
  const queueCacheKey = sender?.startsWith("@")
    ? JSON.stringify(["poryzwatch.queue.v1", location.origin, parentUrl, roomId, widgetId, sender])
    : undefined;
  const playbackCacheKey = queueCacheKey && `${queueCacheKey}.playback`;
  const name = param("matrix_display_name") ?? param("displayName") ?? "";
  let session = crypto.randomUUID();
  let current: RoomState = { queue: [], viewers: [] };
  const queueEvents = new Map<string, Extract<Activity, { kind: "queue" }>>();
  const sessions = new Map<string, Extract<Activity, { kind: "presence" }>>();
  const listeners = new Set<(state: RoomState) => void>();

  function publish(state: RoomState) {
    current = state;
    for (const listener of listeners) listener(state);
  }

  function updateViewers() {
    const cutoff = Date.now() - presenceLifetime;
    const viewers = new Map<string, Viewer>();
    for (const [key, entry] of sessions) {
      if (entry.time <= cutoff) sessions.delete(key);
      else if (entry.open) viewers.set(entry.viewer.userId, entry.viewer);
    }
    const next = [...viewers.values()].sort(
      (a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId),
    );
    publish({ ...current, viewers: next });
  }

  function readQueueCache() {
    if (!queueCacheKey) return [];
    try {
      const events: unknown = JSON.parse(localStorage.getItem(queueCacheKey) ?? "[]");
      return Array.isArray(events) ? events.slice(-250) : [];
    } catch {
      return [];
    }
  }

  function rememberQueue() {
    if (!queueCacheKey || queueEvents.size === 0) return;
    try {
      const merged = new Map<string, Extract<Activity, { kind: "queue" }>>();
      for (const event of readQueueCache()) {
        const activity = readActivity(event, scope.roomId, scope.widgetId);
        if (activity?.kind === "queue") merged.set(activity.id, activity);
      }
      for (const [id, activity] of queueEvents) merged.set(id, activity);
      const events = [...merged.values()]
        .sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1))
        .slice(-250)
        .map(({ id, time, viewer, update }) => ({
          type: queueEvent,
          event_id: id,
          origin_server_ts: time,
          sender: viewer.userId,
          content: { version: 1, widgetId, name: viewer.name, ...update },
        }));
      localStorage.setItem(queueCacheKey, JSON.stringify(events));
    } catch {
      // The widget can still use Matrix history if browser storage is blocked.
    }
  }

  function readPlaybackCache() {
    if (!playbackCacheKey) return;
    try {
      return readSnapshot(
        JSON.parse(localStorage.getItem(playbackCacheKey) ?? "null"),
        scope.widgetId,
        scope.roomId,
      );
    } catch {
      return undefined;
    }
  }

  function rememberPlayback(snapshot: Snapshot) {
    if (!playbackCacheKey) return;
    try {
      if (latestSnapshot(readPlaybackCache(), snapshot) !== snapshot) return;
      const { eventId, ...content } = snapshot;
      localStorage.setItem(
        playbackCacheKey,
        JSON.stringify({
          type: playbackEvent,
          event_id: eventId,
          content,
        }),
      );
    } catch {
      // The widget can still use Matrix history if browser storage is blocked.
    }
  }

  function receive(event: unknown, fromHistory = false) {
    const incoming = readSnapshot(event, scope.widgetId, scope.roomId);
    if (incoming) {
      const playback = latestSnapshot(current.playback, incoming);
      if (playback !== current.playback) {
        rememberPlayback(playback);
        publish({ ...current, playback });
      }
      return;
    }
    const activity = readActivity(event, scope.roomId, scope.widgetId);
    if (activity?.kind === "queue") {
      queueEvents.set(activity.id, activity);
      if (!fromHistory) {
        rememberQueue();
        publish({ ...current, queue: buildQueue(queueEvents.values()) });
      }
    } else if (activity?.kind === "presence" && activity.time > Date.now() - presenceLifetime) {
      const key = JSON.stringify([activity.viewer.userId, activity.session]);
      const previous = sessions.get(key);
      if (
        !previous ||
        activity.time > previous.time ||
        (activity.time === previous.time && !activity.open)
      ) {
        sessions.set(key, activity);
        if (!fromHistory) updateViewers();
      }
    }
  }

  const eventAction = `action:${WidgetApiToWidgetAction.SendEvent}`;
  function onEvent(event: CustomEvent<ISendEventToWidgetActionRequest>) {
    event.preventDefault();
    transport.transport.reply(event.detail, {});
    if (event.detail.data?.room_id === scope.roomId) receive(event.detail.data);
  }
  transport.on(eventAction, onEvent);

  async function sendEvent(type: string, content: object) {
    const { event_id } = await transport.sendRoomEvent(type, content);
    if (!event_id) throw new Error("The Matrix client did not confirm the event.");
    // Some hosts deliver the sender's live echo before the acknowledgement.
    if (!closed && !queueEvents.has(event_id)) {
      receive({ type, event_id, sender, origin_server_ts: Date.now(), content });
    }
    return event_id;
  }

  let sentPresence = false;
  let closed = false;
  let heartbeat: number | undefined;
  let expiry: number | undefined;
  let delayedLeave = false;
  let delayId: string | undefined;
  let refreshing = false;

  async function refreshPresence() {
    if (closed || refreshing) return;
    refreshing = true;
    try {
      if (delayedLeave) {
        try {
          if (delayId) await transport.restartScheduledDelayedEvent(delayId);
          else {
            const result = await client.sendDelayedRoomEvent(
              presenceEvent,
              { version: 1, widgetId, session, open: false },
              60_000,
            );
            delayId = result.delay_id;
          }
        } catch {
          delayedLeave = false;
          delayId = undefined;
          // An unconfirmed scheduled leave can still arrive for the old session.
          session = crypto.randomUUID();
        }
      }
      if (!closed) {
        sentPresence = true;
        await sendEvent(presenceEvent, { version: 1, widgetId, name, session, open: true });
      }
    } catch {
      // The next refresh can announce presence again after a temporary failure.
    } finally {
      refreshing = false;
    }
  }

  // Starting the live subscription before reading history closes the gap between the two.
  const ready = client.initialize().then(() => {
    if (!client.hasCapabilities(capabilities)) {
      throw new Error("Allow read and send access to room events, then reopen the widget.");
    }
  });
  const loaded = ready.then(async () => {
    if (closed) return;
    for (const event of readQueueCache()) {
      const activity = readActivity(event, scope.roomId, scope.widgetId);
      if (activity?.kind === "queue" && !queueEvents.has(activity.id))
        queueEvents.set(activity.id, activity);
    }
    const cachedPlayback = readPlaybackCache();
    const playback = cachedPlayback
      ? latestSnapshot(current.playback, cachedPlayback)
      : current.playback;
    publish({ ...current, ...(playback && { playback }), queue: buildQueue(queueEvents.values()) });
    delayedLeave = client.hasCapabilities(delayedLeaveCapabilities);
    void refreshPresence();
    heartbeat = window.setInterval(() => void refreshPresence(), heartbeatInterval);
    expiry = window.setInterval(updateViewers, 5_000);
    const history = await Promise.allSettled([
      transport.readRoomEvents(playbackEvent, 50),
      transport.readRoomEvents(queueEvent, 250),
      transport.readRoomEvents(presenceEvent, 100),
    ]);
    if (closed) return;
    for (const result of history) {
      if (result.status === "fulfilled") for (const event of result.value) receive(event, true);
    }
    rememberQueue();
    publish({ ...current, queue: buildQueue(queueEvents.values()) });
    updateViewers();
  });
  void transport.sendContentLoaded().catch(() => undefined);

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) void refreshPresence();
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    closed = true;
    window.clearInterval(heartbeat);
    window.clearInterval(expiry);
    if (delayId) {
      void transport.sendScheduledDelayedEvent(delayId).catch(() => undefined);
    } else if (sentPresence) {
      void transport
        .sendRoomEvent(presenceEvent, { version: 1, widgetId, name, session, open: false })
        .catch(() => undefined);
    }
    transport.off(eventAction, onEvent);
    transport.transport.stop();
  });

  const avatars = new Map<string, Promise<Blob | undefined>>();
  async function loadAvatar(userId: string) {
    await ready;
    if (!client.hasCapabilities(avatarCapabilities)) return undefined;
    const members = await transport.readStateEvents(memberEvent, 1, userId);
    const content: unknown = members.find((event) => event.state_key === userId)?.content;
    const uri =
      content && typeof content === "object" && "avatar_url" in content
        ? content.avatar_url
        : undefined;
    if (typeof uri !== "string" || !uri.startsWith("mxc://")) return undefined;
    const { file } = await client.downloadFile(uri);
    if (file instanceof Blob && file.size <= 2 * 1024 * 1024) return file;
    return undefined;
  }

  return {
    loaded,
    memberAvatar(this: void, userId: string) {
      let avatar = avatars.get(userId);
      if (!avatar) {
        avatar = loadAvatar(userId).catch(() => undefined);
        avatars.set(userId, avatar);
      }
      return avatar;
    },
    subscribe(listener: (state: RoomState) => void) {
      listeners.add(listener);
      listener(current);
      return () => {
        listeners.delete(listener);
      };
    },
    async send(
      update: Pick<Playback, "source" | "playing" | "position" | "itemId">,
      idleAt?: string | null,
    ) {
      if (idleAt !== undefined && current.playback?.playing && current.playback.eventId !== idleAt)
        return false;
      const content: Playback = {
        ...update,
        version: 2,
        widgetId: scope.widgetId,
        sentAt: Math.max(Date.now(), (current.playback?.sentAt ?? 0) + 1),
      };
      await sendEvent(playbackEvent, content);
      return true;
    },
    async updateQueue(update: QueueUpdate) {
      return sendEvent(queueEvent, { version: 1, widgetId, name, ...update });
    },
  };
}

export type RoomConnection = NonNullable<ReturnType<typeof connectRoom>>;
